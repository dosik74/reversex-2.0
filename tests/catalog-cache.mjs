// Run with Node 24: node tests/catalog-cache.mjs
import assert from "node:assert/strict";
import { catalogFetch } from "../src/utils/catalogFetch.ts";

const store = Object.create(null);
Object.defineProperties(store, {
  getItem: { value: key => store[key] },
  setItem: { value: (key,value) => { store[key] = value; } },
  removeItem: { value: key => { delete store[key]; } }
});
Object.defineProperty(globalThis, "sessionStorage", { value:store });
let calls = 0;
globalThis.fetch = async url => Response.json({calls:++calls}, {status:url.endsWith("bad") ? 503 : 200});
const base = "https://api.themoviedb.org/3/";
const url = base+"movie/popular?page=1";
const read = async target => (await (await catalogFetch(target)).json()).calls;
assert.deepEqual(await Promise.all([read(url),read(url)]),[1,1]);
assert.equal(await read(url),1);
const key = Object.keys(store)[0];
store[key] = "0000000000000"+store[key].slice(13);
assert.equal(await read(url),2);
for (const target of [base+"search/movie?query=test",url+"&api_key=private",base+"movie/bad"]) {
  assert.notEqual(await read(target),await read(target));
}
for(let n=0;n<40;n++) await read(base+"tv/"+n);
assert.equal(Object.keys(store).length,32);
console.log("OK: deduplication, expiry, exclusions, failures and storage bound");
