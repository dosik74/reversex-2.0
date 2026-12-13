import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import handler from '../api/wallpapers.js';

const cards = JSON.parse(await readFile(new URL('../public/wallpapers-4k.json', import.meta.url)));
assert.ok(cards.length >= 1000);
assert.equal(new Set(cards.map(card => card.id)).size, cards.length);
assert.equal(new Set(cards.map(card => card.slug)).size, cards.length);
assert.ok(cards.every(c => c.tags.length && c.title && /^\d+$/.test(c.id)));
const server = createServer(handler).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const request = globalThis.fetch;
const api = 'http://127.0.0.1:' + server.address().port + '/api/wallpapers?';
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://motionbgs.com/dl/4k/2978/');
    assert.equal(options.headers.Range, 'bytes=3900000-7799999');
    return new Response('abcd', {status:206, headers:{
      'content-range':'bytes 3900000-3900003/3900004', 'content-type':'video/mp4'
    }});
  };
  assert.equal((await request(api+'id=2978&part=-1')).status,400);
  assert.equal((await request(api+'id=../test')).status,400);
  const result = await request(api+'id=2978&part=1');
  assert.equal(result.headers.get('x-video-size'),'3900004');
  assert.equal(await result.text(),'abcd');
  globalThis.fetch = async () => new Response('not a video');
  assert.equal((await request(api+'id=2978')).status,502);
} finally {
  globalThis.fetch = request;
  server.close();
}
console.log(cards.length,'unique wallpapers and range checks passed');
