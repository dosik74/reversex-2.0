import assert from 'node:assert/strict';
import {webAddress, pastedAddress} from '../src/pages/PinkGlassPage/utils/search.ts';

const link = 'https://example.org/path?a=1&b=2#section';
assert.equal(webAddress('  '+link+'  '),link);
assert.equal(webAddress('HTTP://localhost:8080'),'http://localhost:8080/');
for (const text of ['search words','javascript:alert(1)','https://','http:///path','https://a.com text','data:text/plain,hi']) {
  assert.equal(webAddress(text),undefined);
}
assert.equal(pastedAddress({value:''},link),link);
assert.equal(pastedAddress({value:'abc',selectionStart:0,selectionEnd:3},link),link);
assert.equal(pastedAddress({value:'abc',selectionStart:1,selectionEnd:1},link),undefined);
console.log('URL and paste tests passed');
