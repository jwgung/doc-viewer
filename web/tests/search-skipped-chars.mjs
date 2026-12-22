// 찾을 글(normalize)과 그려진 글자(textIndex의 skipsChar)는 같은 글자를 건너뛰어야 한다. 다르면 쪽별 개수에는 잡혀
// '1/1'이 뜨는데 화면에서는 범위를 못 찾아 표시가 없었다(예: 좁은 공백 U+202F가 든 '10 000', 줄 나눔 U+2028).
import assert from 'node:assert/strict';
import { normalize, skipsChar } from '../src/search.js';

for (let code = 0; code <= 0xffff; code++) {
  if (code >= 0xd800 && code <= 0xdfff) continue;
  const ch = String.fromCharCode(code);
  assert.equal(normalize(ch) === '', skipsChar(code), `U+${code.toString(16).padStart(4, '0')}`);
}
assert.equal(normalize('10\u202f000'), normalize('10 000'));
assert.equal(normalize('line1\u2028line2'), 'line1line2');
assert.equal(normalize('a\u200bb'), 'ab');
assert.equal(normalize('산불 조심'), normalize('산불조심'));
console.log('search skipped chars: ok');
