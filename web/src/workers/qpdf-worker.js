// 암호 걸린 PDF를 원본 그대로 인쇄할 때, 문서를 열 때 받은 암호로 암호화를 푼 사본을 만든다(qpdf --decrypt).
// 사본은 워커 메모리(Emscripten 메모리 파일)에서만 만들고, 돌려준 뒤 워커째 버린다. 디스크에는 쓰지 않는다.
import createModule from '@neslinesli93/qpdf-wasm';
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';

// qpdf 종료 코드: 0 성공, 3 경고가 있지만 결과를 썼다. 2는 오류(암호가 틀림 등).
const SUCCEEDED = new Set([0, 3]);

self.onmessage = async ({ data }) => {
  try {
    const qpdf = await createModule({ locateFile: () => wasmUrl, noInitialRun: true, print: () => {}, printErr: () => {} });
    qpdf.FS.writeFile('/in.pdf', new Uint8Array(data.bytes));
    const code = qpdf.callMain([`--password=${data.password}`, '--decrypt', '/in.pdf', '/out.pdf']);
    if (!SUCCEEDED.has(code)) throw new Error(`PDF 암호를 풀지 못함(qpdf ${code})`);
    const out = qpdf.FS.readFile('/out.pdf');
    const exact = out.byteOffset === 0 && out.byteLength === out.buffer.byteLength ? out : out.slice();
    self.postMessage({ type: 'decrypted', bytes: exact.buffer }, [exact.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
