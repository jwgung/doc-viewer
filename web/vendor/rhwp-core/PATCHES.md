# @rhwp/core 성능 패치판 (doc-viewer A1)

npm `@rhwp/core` 0.8.7 대신 쓰는 같은 API의 빌드다. 조판·렌더 결과는 바꾸지 않고 큰 표가 있는 HWP의 계산 낭비만 없앴다.

- 업스트림: https://github.com/edwardkim/rhwp `v0.8.7` (커밋 `1a76570e833917d15817415a53c09ad61ab3203f`, MIT)
- 업스트림 대비 변경: 같은 디렉터리의 `rhwp.patch` (업스트림 v0.8.7 작업 트리 기준 `git diff`). 아래 절들의 변경을 모두 담는다.
- 소스 재현: 업스트림 v0.8.7을 받아 `git apply rhwp.patch` (아래 "빌드 방법").

## 원인

314쪽 통계 보고서(`hwp-rhwp-021`, 2017년 기준 시장구조조사)에는 2,195~2,196행짜리 표가 둘 있고 각각 68~69쪽에 걸친다. rhwp는 표를 쪽 단위 조각으로 나누며, 조각마다·행마다 "이 행의 셀"을 찾으려고 표의 **모든 셀**을 다시 훑었다. 행 R·셀 C인 표에서 조각 하나가 O(R×C), 표 하나가 O(쪽×R×C)가 되어 셀 1만 개대 표에서 수억 번 비교했다.

네이티브 프로파일(pprof) 기준 열기 시간(26~28초)의 내역:

| 위치 | 비중 | 내용 |
|---|---|---|
| `typeset/table/continuation/fragment/budget.rs` `stored_row_heights` | 76% | 조각마다 행×셀로 저장 행 높이를 다시 계산 |
| `typeset.rs` `rowbreak_table_has_internal_saved_vpos_reset` | 수정 1 뒤 60% | 스캔마다 행×셀로 "표 안 저장 vpos 되감김" 판정 |
| `layout/table_layout.rs` `native_saved_two_line_row_frame` 등 행별 술어 | 수정 2 뒤 30~40% | 행마다 전체 행 높이 계산·전체 셀 필터 |
| `model/raw_provenance.rs` 본문 봉인 | 수정 3 뒤 약 30% | 열 때 본문 전체를 JSON 직렬화·해시하는 일을 두 번 함 |

렌더(쪽 SVG)에서는 `layout/table_partial.rs`가 부분 표를 그릴 때 **셀마다** `leading_header_rows()`(표 전체 훑기)를 불러 큰 표 쪽 하나에 0.6초가 들었다.

## 바꾼 것

모두 결과가 같은 변환이다(순수 술어의 평가 순서 변경, 같은 값을 한 번만 계산, 같은 순서를 지키는 색인).

1. 저장 행 높이·저장 vpos 되감김·행 선언 높이(`height_measurer.rs`)·선언 폭 초과 행(`model/table.rs`)을 셀 한 번 훑기로 계산
2. `LayoutEngine`에 표 포인터 키 행→셀 색인(`TableRowCells`)을 두고 `cells_in_row()`로 행 셀을 원래 순서대로 돌려준다. 행별 술어(`native_saved_two_line_row_frame`, `row_cut_cell_order`, `whole_fragment_row_uses_measured_height`, `row_uses_reflow_physical_frame`, `row_stored_terminal_zero_origin_cut`, `row_has_declared_stored_frame`, 조판 스캔의 행 판정 등)가 이를 쓴다. 셀 구성만 담고 기존 포인터 키 캐시와 같은 경계(`clear_layout_caches`)에서 비운다
3. 걸친 셀(row_span > 1)이 없는 표는 병합 관련 계산(축소량, 걸침 수요, rowspan 행 표시)을 건너뜀
4. 표 조각 스캔의 "표 안 저장 vpos 되감김" 판정을 표 조판용 엔진에 표 단위로 메모(`memo_table_flag`)
5. 부분 표 렌더에서 제목행 수를 한 번만 구함
6. `DocumentCore::from_bytes` 경로에서 파서 단계의 본문 봉인을 건너뜀. 로드 픽스업 뒤 같은 봉인을 다시 계산해 덮어쓰던 것이라 최종 봉인 값은 같다(DocInfo 봉인은 그대로)

API·JS 글루는 바꾸지 않았다. `rhwp.js`, `rhwp.d.ts`는 0.8.7-docviewer.2까지 npm 0.8.7과 바이트 단위로 같았고, 0.8.7-docviewer.3부터 `renderPageSvgCompact` 선언 하나가 더해졌다(아래).

## 결과가 같은지 확인

`spike/renderer-eval/corpus`의 hwp·hwpx 171개(rhwp 표본 121, 정책브리핑 50)를 수정 전·후 네이티브 빌드로 열어 비교했다.

- 쪽 수, 쪽마다 `getPageInfo`, **모든 쪽의 SVG** SHA-256, 최종 봉인(raw provenance) 해시: 171/171 동일
- 하네스(`node scripts/run-eval.mjs --only hwp,hwpx --renderer rhwp --out out/a1-rhwp --corpus <corpus>`, wasm만 이 빌드로 바꿔 실행):
  열림 171/171(hwp 74/74, hwpx 97/97)로 같고, 기준 텍스트가 있는 59개의 본문 재현율이 문서마다 수정 전과 같다
  (재현율 p50 hwp 0.98·hwpx 0.99, ≥0.9 hwp 15/19·hwpx 37/40, 쪽 수 일치 hwp 22/22·hwpx 37/41 — 모두 수정 전과 동일)

## 수치

데스크톱 헤드리스 Chromium, `web/` 빌드의 `viewer.html?fmt=..&src=..`(워커에서 열기 → 첫 쪽 SVG), 전·후를 번갈아 6회씩 잰 중앙값(2026-10-07).

| 문서 | 수정 전 | 수정 후 |
|---|---|---|
| hwp-rhwp-021 (314쪽 통계 보고서) 첫 쪽 | 17.8초 | 2.65초 |
| hwp-rhwp-058 (178쪽 hwpspec) 첫 쪽 | 0.94초 | 0.80초 |
| hwp-korea-kr-001 (3쪽) 첫 쪽 | 0.28초 | 0.27초 (차이 없음) |
| hwpx-korea-kr-005 (4쪽) 첫 쪽 | 0.42초 | 0.41초 (차이 없음) |

하네스(앞 300쪽까지 전부 그림)에서 021은 첫 쪽 20.1초 → 3.8초, 전체 82초 → 9.1초.

네이티브(같은 머신, 열기 = 파싱+전체 조판):

| 문서 | 열기 전 | 열기 후 | 전체 쪽 SVG까지 전 | 후 |
|---|---|---|---|---|
| 021 | 26.3초 | 2.4초 | 99.4초 | 5.8초 |
| 058 | 0.87초 | 0.38초 | 3.0초 | 1.8초 |
| 171개 합계 | 33.1초 | 6.8초 | 130초 | 28초 |

- wasm 메모리: 첫 쪽 시점 021 133.6MB, 058 36.0MB, 021 300쪽을 다 그린 뒤 424MB로 전후 같다. 이번 수정은 계산량만 줄였다.
- wasm 크기: 11,841,530 바이트(npm 11,821,756), gzip -9 4,399,410 바이트(npm 4,392,924).

## 빌드 방법

```bash
git clone --filter=blob:none --depth 1 --branch v0.8.7 https://github.com/edwardkim/rhwp.git rhwp && cd rhwp
git apply <doc-viewer>/web/vendor/rhwp-core/rhwp.patch   # rust-toolchain.toml 이 1.93.1 을 고른다
wasm-pack build --target web --release --out-dir pkg -- --locked   # wasm-pack 0.15.0, wasm-bindgen-cli 0.2.127
cp pkg/rhwp.js pkg/rhwp_bg.wasm pkg/rhwp.d.ts pkg/rhwp_bg.wasm.d.ts pkg/LICENSE <doc-viewer>/web/vendor/rhwp-core/
```

업스트림 npm 배포와 같은 절차(`wasm-pack build --target web --release`, 기본 `wasm-opt -O`)다. `package.json`은 npm 패키지의 것을 따르되 버전만 `0.8.7-docviewer.N`으로 표시한다(지금 값은 `package.json`).

샘플(수 GB)을 빼고 받으려면: `git clone --filter=blob:none --depth 1 --branch v0.8.7 --no-checkout` 뒤 non-cone sparse-checkout으로 `src/ crates/ bindings/ tests/ vendor/ saved/ assets/logo/ ...`만 꺼낸다(빌드에 `saved/*.hwp`, `assets/logo/*.png`가 필요하다).

## 보기 전용으로 줄이기 (A5, 0.8.7-docviewer.2)

rhwp는 편집·내보내기·서명 API까지 `HwpDocument` 한 클래스로 내보내서(내보내기 497개) 링커가 안 쓰는 코드를
지우지 못한다. 위 패치판을 빌드한 뒤 `web/scripts/slim-rhwp.py`로 앱(`hwp-worker.js`)이 부르는 메서드 7개(0.8.7-docviewer.3부터 8개)와
wasm-bindgen 내부 내보내기만 남기고 `wasm-opt -all -Oz`로 닿지 않는 코드를 지웠다. `rhwp.js`·`rhwp.d.ts`는 그대로다.

| | 패치판 전체 | 보기 전용 |
|---|---|---|
| rhwp_bg.wasm | 11,841,530 바이트 | 7,864,921 바이트 |
| gzip -9 | 4,399,407 바이트 | 3,081,082 바이트 |

- 확인: 문서 묶음 hwp·hwpx 171개에서 쪽 수, 모든 쪽 정보, 쪽 SVG(처음·가운데·끝 등 5쪽), 글자 위치, 개요가
  전체판과 같고, 암호 문서 열기도 같다(노드, 같은 글자 폭 함수).
- 주의: 남긴 목록 밖의 메서드를 부르면 `wasm.xxx is not a function`으로 실패한다. 새 메서드를 쓰려면
  `slim-rhwp.py`의 `KEEP`에 더하고, 패치판 전체 wasm으로 다시 만든다.
- 다시 만들기: 패치를 적용한 소스에서 `wasm-pack build --target web --release --out-dir pkg -- --locked`로 전체판을 만든 뒤
  `python3 -I web/scripts/slim-rhwp.py pkg/rhwp_bg.wasm web/vendor/rhwp-core/rhwp_bg.wasm <wasm-opt 경로>`.

## 긴 문서 인쇄 (0.8.7-docviewer.3)

모바일에서 긴 hwp·hwpx를 인쇄할 때 앱이 쪽 SVG를 하나씩 받아 PDF로 그린다(`web/src/print.js` `exportPdf`). 1000쪽을 처음부터
끝까지 그리게 되어 드러난 메모리 누수와 쪽 SVG 만들기 시간을 줄였다. 화면 보기 출력(`renderPageSvg`)은 바꾸지 않는다.

1. **쪽 캐시 제한** (`document_core/queries/rendering.rs`): 쪽 렌더 트리 캐시(`page_tree_cache`)와 레이어 트리 캐시가 그린 쪽마다
   쌓이고 비워지지 않았다(쪽당 약 0.3MB). 1000쪽 문서를 다 그리면 wasm 메모리가 416MB까지 늘었고, 3GB 기기(SM-P200)의
   WebView에서는 700쪽 근처에서 `unreachable`로 죽었다. 캐시가 32쪽을 넘으면 지금 쪽에서 16쪽보다 먼 항목을 비운다.
   화면에서 긴 문서를 끝까지 넘길 때도 같다.
2. **KoPub 판정 기억** (`layout/text_measurement.rs` `kopub_kind`): 글자 폭을 잴 때마다 글꼴 이름을 소문자로 바꿔 부분
   문자열을 찾았다. 같은 글꼴이 이어지므로 마지막 이름의 결과를 기억한다.
3. **글꼴 후보 목록 기억** (`renderer/mod.rs` `render_font_family_chain_for_weight`): 글자마다 같은 목록을 다시 만들었다.
   (글꼴, 굵기)별 결과를 기억한다(512개를 넘으면 비운다).
4. **이스케이프 한 번** (`renderer/svg.rs` `draw_text_positioned`): 글꼴 목록 이스케이프를 클러스터마다 하던 것을 run마다 한 번.
5. **`renderPageSvgCompact`** (`wasm_api.rs`): `renderPageSvg`와 같되 글자의 `font-family`를 후보 목록 끝의 일반 이름
   (`serif`·`sans-serif`·`monospace`)만 쓴다. 인쇄용으로, 앱은 일반 이름으로만 글꼴을 고른다. 쪽 SVG가 약 229KB에서 69KB로
   준다(1000쪽 표본). `slim-rhwp.py`의 KEEP에 넣었다. `rhwp.js`·`rhwp.d.ts`에 이 메서드가 더해졌다(나머지는 그대로).
   이 메서드가 줄이지 않는 나머지 글자 경로의 `font-family`는 `hwp-worker.js`의 `printSvg`가 정규식으로 마저 줄인다.

### 결과가 같은지 확인

이전 판(0.8.7-docviewer.2)과 이 판의 보기 전용 wasm을 노드(같은 글자 폭 함수)에서 비교했다. 대상은 rhwp 저장소 표본 중 400KB
이하 hwp·hwpx 무작위 200개와 KoPub·굵은 글꼴 표본(열린 192개, 처음 60쪽씩 1106쪽. 손상 표본 10개는 두 판 모두 열지 못함),
앱 스토어 표본 2개와 그것을 반복한 긴 표본 3개(305쪽).

- 쪽 수, 쪽마다 `getPageInfo`, `renderPageSvg`: 모두 같다.
- `renderPageSvgCompact`는 `renderPageSvg`에서 `font-family="…, 일반 이름"`을 `font-family="일반 이름"`으로 바꾼 것과 모두 같다.

### 수치 (노드, 1000쪽 hwpx 표본, 모든 쪽을 차례로)

| | 이전 판 | 이 판 |
|---|---|---|
| `renderPageSvg` 쪽당 | 7.49ms | 5.10ms |
| `renderPageSvgCompact` 쪽당 | - | 4.55ms |
| wasm 메모리 (열기 → 다 그린 뒤) | 115MB → 416MB | 115MB → 115MB |

- SM-P200(RAM 3GB)에서 1001쪽 hwpx를 앱이 PDF로 만드는 데 걸린 시간은 이 판과 앱 쪽 수정을 합쳐 약 49초(쪽 SVG 기다림 약 28초)다.
- wasm 크기: 전체판 11,846,933 바이트, 보기 전용 7,870,162 바이트(gzip -9 3,085,043, 이전 3,081,082).
