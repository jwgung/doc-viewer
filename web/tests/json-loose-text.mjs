// JSON 보기는 다시 들여쓰지만 잘못된 JSON의 글은 그대로 보여야 한다: 낱말 사이 공백, 작은따옴표 글자, 낱말 속 따옴표.
// 공백을 건너뛰기만 하던 때는 'single quoted'가 'singlequoted'로, hello world가 helloworld로 붙었다.
import assert from 'node:assert/strict';
import { tokenizeJson } from '../src/renderers/code.js';

const show = (src) => tokenizeJson(src).filter(([type]) => type !== 'open' && type !== 'close').map(([, text]) => text).join('');

assert.equal(show(`{"s": 'single quoted'}`), `{\n  "s": 'single quoted'\n}`);
assert.equal(show('{"a": hello world, "b": 1}'), '{\n  "a": hello world,\n  "b": 1\n}');
assert.equal(show(`{"a": don't stop}`), `{\n  "a": don't stop\n}`);
assert.equal(show(`['x', 'y z']`), `[\n  'x',\n  'y z'\n]`);
// 올바른 JSON은 예전과 같다.
assert.equal(show('{"a":1,"b":[1,2,{}],"c":"x y"}'), '{\n  "a": 1,\n  "b": [\n    1,\n    2,\n    {}\n  ],\n  "c": "x y"\n}');
assert.equal(show('{"a": 1 , "b" : [ 1 , 2 ] }'), '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
assert.equal(show('{"a":1}\n{"a":2}\n'), '{\n  "a": 1\n}\n{\n  "a": 2\n}');
console.log('json-loose-text: ok');
