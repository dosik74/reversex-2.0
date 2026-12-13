import test from 'node:test';
import assert from 'node:assert/strict';
import { preferredPlayers } from './preferredPlayers.ts';
import handler from '../../api/russian-players.js';

const hd = { provider:'collaps', language:'ru', kind:'iframe', url:'https://example.org/1',
  verifiedByManifest:true, hlsMaxHeight:1080, videoBitrateMbps:6 };
const other = {...hd,provider:'alloha',url:'https://example.org/2'};

test('Collaps first, Alloha when Collaps is not confirmed in HD', () => {
  assert.equal(preferredPlayers([other,hd]).automatic,hd);
  for (const changes of [{hlsMaxHeight:720,maxHeight:1080},{videoBitrateMbps:3},{verifiedByManifest:false}]) {
    const result = preferredPlayers([{...hd,...changes},other]);
    assert.equal(result.automatic,other);
    assert.ok(result.choices.collaps);
  }
});

test('manual only for unknown quality and no original-only or insecure embeds', () => {
  const result = preferredPlayers([{...hd,language:'orig'}, {...hd,url:'http://example.org'},
    {...other,verifiedByManifest:false}]);
  assert.equal(result.automatic,undefined);
  assert.deepEqual(Object.keys(result.choices),['alloha']);
  assert.deepEqual(preferredPlayers([]).choices,{});
});

test('anime checks both services, preserving episode and season zero if Collaps fails',async t=>{
  const before = process.env.ALLOHA_TOKEN;
  process.env.ALLOHA_TOKEN = 'fixture';
  t.after(()=>{if(before===undefined)delete process.env.ALLOHA_TOKEN;else process.env.ALLOHA_TOKEN=before;});
  const requests = [];
  t.mock.method(globalThis,'fetch', async url=>{
    const u = new URL(url);
    requests.push(u);
    if(u.host === 'api.alloha.tv') return Response.json({data:{iframe:'https://example.org/watch'}});
    if(u.host === 'api.kinobox.tv') return Response.json([]);
    throw Error('Provider unavailable');
  });
  const output = await handler({url:'/api/russian-players?type=series&tmdbId=1&imdbId=tt123&preferred=1&isAnime=1&season=0&episode=4'},
    {setHeader(){},end:JSON.parse});
  assert.ok(requests.some(u=>u.pathname.includes('/embed/') && u.searchParams.get('season')==='0'));
  assert.equal(output.sources[0].provider,'alloha');
  assert.equal(output.sources[0].url,'https://example.org/watch?season=0&episode=4');
});
