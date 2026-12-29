import test from 'node:test';
import assert from 'node:assert/strict';
import { preferredPlayers } from './preferredPlayers.ts';
import { applyMergedSeason, findMergedSeasonByTitle, mergedMaxSeason, mergedSeasonLabel, mergedSeasonSource, seasonsWord } from '../utils/mergedSeasons.ts';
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

test('anime episode opens Kodik alone, preserves season and episode', async t => {
  const hosts = [];
  t.mock.method(globalThis,'fetch',async url => {
    const u = new URL(url);
    hosts.push(u.host);
    return Response.json({found:true,link:'//example.org/player'});
  });
  const result = await handler({url:'/api/russian-players?type=series&isAnime=1&provider=kodik&title=Frieren&season=2&episode=4'},
    {setHeader(){},end:JSON.parse});
  assert.deepEqual(hosts,['v1.kod-api.com']);
  assert.deepEqual(result.sources.map(s=>s.provider),['kodik']);
  const url = new URL(result.sources[0].url);
  assert.equal(url.searchParams.get('season'),'2');
  assert.equal(url.searchParams.get('episode'),'4');
  assert.equal(url.searchParams.get('translations'),'true');
});

test('Kodik miss does not trigger a player fallback', async t => {
  const hosts = new Set();
  t.mock.method(globalThis,'fetch',async url => {
    hosts.add(new URL(url).host);
    return Response.json({found:false});
  });
  const result = await handler({url:'/api/russian-players?type=series&isAnime=1&provider=kodik&title=Missing'},
    {setHeader(){},end:JSON.parse});
  assert.deepEqual(result.sources,[]);
  assert.deepEqual([...hosts].filter(host=>!['v1.kod-api.com','kodik-add.com','shikimori.one'].includes(host)),[]);
});

test('anime films keep their existing multi-provider path', async t => {
  const hosts = new Set();
  t.mock.method(globalThis,'fetch',async url => {
    hosts.add(new URL(url).host);
    return Response.json([]);
  });
  await handler({url:'/api/russian-players?type=movie&tmdbId=129&preferred=1&isAnime=1&provider=kodik&imdbId=tt0245429'},
    {setHeader(){},end:JSON.parse});
  assert.ok(hosts.has('api.kinobox.tv'));
  assert.ok(!hosts.has('v1.kod-api.com'));
});

test('merged season mapping applies only to Clannad season 2 (After Story)', () => {
  assert.deepEqual(
    applyMergedSeason({tmdbId:24835, title:'Кланнад', originalTitle:'CLANNAD', year:'2007', season:2, episode:3}),
    {tmdbId:24835, title:'Кланнад: Продолжение истории', originalTitle:'Clannad: After Story', year:'2008', season:2, episode:3},
  );
  assert.equal(mergedSeasonSource(24835, 2).shikimoriId, '4181');
  assert.equal(mergedSeasonSource(24835, 1), null);
  assert.equal(mergedSeasonSource(999, 2), null);
  const plain = {tmdbId:24835, title:'Кланнад', season:1};
  assert.equal(applyMergedSeason(plain), plain);
});

test('merged season UI helpers: label, max season, plural, search-by-sequel-title', () => {
  assert.equal(mergedSeasonLabel(24835, 2), 'After Story');
  assert.equal(mergedSeasonLabel(24835, 1), null);
  assert.equal(mergedSeasonLabel(999, 2), null);
  assert.equal(mergedMaxSeason(24835), 2);
  assert.equal(mergedMaxSeason(999), null);
  assert.equal(seasonsWord(1), '1 сезон');
  assert.equal(seasonsWord(2), '2 сезона');
  assert.equal(seasonsWord(5), '5 сезонов');
  assert.equal(seasonsWord(11), '11 сезонов');
  assert.equal(seasonsWord(21), '21 сезон');
  for (const q of ['Clannad: After Story', 'Кланнад: Продолжение истории', 'clannad after story', 'Кланнад After Story']) {
    const hit = findMergedSeasonByTitle(q);
    assert.equal(hit?.tmdbId, 24835, q);
    assert.equal(hit?.season, 2, q);
  }
  assert.equal(findMergedSeasonByTitle('Кланнад'), null);
  assert.equal(findMergedSeasonByTitle('Naruto'), null);
});

test('Clannad season 2 opens After Story in Kodik (Shikimori 4181, season 2)', async t => {
  const kodikRequests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    if (u.pathname === '/3/tv/24835/external_ids') {
      return Response.json({imdb_id: 'tt1118804'});
    }
    if (u.host === 'v1.kod-api.com') {
      kodikRequests.push(u);
      const found = u.searchParams.get('shikimoriID') === '4181' && u.searchParams.get('season') === '2';
      return Response.json(found ? {found, link:'//example.org/serial/3848'} : {found:false});
    }
    throw Error('unexpected host ' + u.host);
  });
  const query = new URLSearchParams({
    type:'series', tmdbId:'24835', provider:'kodik', isAnime:'1', title:'Кланнад',
    originalTitle:'CLANNAD', year:'2007', season:'2', episode:'1',
  });
  const result = await handler({url:'/api/russian-players?' + query}, {setHeader(){},end:JSON.parse});
  assert.equal(kodikRequests[0].searchParams.get('shikimoriID'), '4181');
  assert.equal(kodikRequests[0].searchParams.get('season'), '2');
  assert.equal(kodikRequests[0].searchParams.get('episode'), '1');
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].url, 'https://example.org/serial/3848?translations=true&season=2&episode=1');
});

for (const useImdb of [true, false]) {
  test('Kodik resolves Кланнад via ' + (useImdb ? 'IMDb ID' : 'original title without IMDb'), async t => {
    const requests = [];
    t.mock.method(globalThis, 'fetch', async url => {
      const u = new URL(url);
      requests.push(u);
      if (u.pathname === '/3/tv/24835/external_ids') {
        return Response.json({imdb_id: useImdb ? 'tt1118804' : null});
      }
      const found = useImdb
        ? u.searchParams.get('imdbID') === 'tt1118804'
        : u.searchParams.get('title') === 'CLANNAD' && u.searchParams.get('year') === '2007';
      return Response.json(found ? {found, link:'//example.org/serial/6211'} : {found});
    });
    const query = new URLSearchParams({
      type:'series', tmdbId:'24835', provider:'kodik', isAnime:'1', title:'Кланнад',
      originalTitle:'CLANNAD', year:'2007', season:'1', episode:'1',
    });
    const result = await handler({url:'/api/russian-players?' + query}, {setHeader(){},end:JSON.parse});
    assert.equal(requests[0].pathname, '/3/tv/24835/external_ids');
    assert.equal(requests[1].hostname, 'v1.kod-api.com');
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].url, 'https://example.org/serial/6211?translations=true&season=1&episode=1');
  });
}

test('CVH resolves via AnimeGO search and episode map, preferring AniLibria dub', async t => {
  const searchHtml = '<div class="ani-grid__item "><a class="d-block ani-grid__item-picture" href="/anime/frieren-1234"><img src="x"></a><div class="fw-lighter small mb-1 text-line-clamp">Sousou no Frieren</div><div class="ani-grid__item-title"><a title="Фрирен" href="/anime/frieren-1234">Фрирен</a></div><span class="ani-grid__item-genres__link">2023</span></div>';
  const ep1Content = [
    '<button data-provider-title="Kodik" data-translation-title="AniLibria" data-player="//kodikplayer.com/seria/1/x/720p"></button>',
    '<button data-provider-title="CVH" data-translation-title="Dream Cast" data-player="//animego.me/cdn-iframe/51019/Dream Cast/1/1"></button>',
    '<button data-provider-title="CVH" data-translation-title="AniLibria" data-player="//animego.me/cdn-iframe/51019/AnilibriaTV/1/1"></button>',
    '<button data-episode-number="2" data-episode="99"></button>',
  ].join('');
  const ep2Content = '<button data-provider-title="CVH" data-translation-title="AniLibria" data-player="//animego.me/cdn-iframe/51019/AnilibriaTV/1/2"></button>';
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    if (u.pathname === '/search/anime') return new Response(searchHtml);
    if (u.pathname === '/player/videos/99') return Response.json({ data: { content: ep2Content } });
    if (u.pathname === '/player/1234') return Response.json({ data: { content: ep1Content } });
    throw Error('unexpected url ' + url);
  });
  const query = new URLSearchParams({
    type: 'series', isAnime: '1', provider: 'cvh', title: 'Фрирен',
    originalTitle: 'Sousou no Frieren', year: '2023', season: '1', episode: '2',
  });
  const result = await handler({ url: '/api/russian-players?' + query }, { setHeader() {}, end: JSON.parse });
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].provider, 'cvh');
  assert.equal(result.sources[0].translation, 'AniLibria');
  assert.equal(result.sources[0].url, 'https://animego.me/cdn-iframe/51019/AnilibriaTV/1/2');
});

test('CVH resolves via Shikimori id + plapi playlist without AnimeGO pages', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    if (u.host === 'shikimori.one' && u.pathname === '/api/animes') {
      return Response.json([{ id: 2167, name: 'Clannad', russian: 'Кланнад', kind: 'tv', aired_on: '2007-10-04' }]);
    }
    if (u.host === 'plapi.cdnvideohub.com') {
      assert.equal(u.searchParams.get('id'), '2167');
      return Response.json({
        items: [
          { season: 1, episode: 1, voiceStudio: 'AniLibria', voiceType: 'Дубляж', vkId: '1' },
          { season: 1, episode: 2, voiceStudio: 'AniDUB', voiceType: 'Дубляж', vkId: '2' },
          { season: 1, episode: 2, voiceStudio: 'AniLibria', voiceType: 'Дубляж', vkId: '3' },
        ],
      });
    }
    throw Error('unexpected url ' + url);
  });
  const query = new URLSearchParams({
    type: 'series', isAnime: '1', provider: 'cvh', title: 'Кланнад',
    originalTitle: 'CLANNAD', year: '2007', season: '1', episode: '2',
  });
  const result = await handler({ url: '/api/russian-players?' + query }, { setHeader() {}, end: JSON.parse });
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].provider, 'cvh');
  assert.equal(result.sources[0].translation, 'AniLibria');
  assert.equal(result.sources[0].url, 'https://animego.me/cdn-iframe/2167/1/2?dubbing=AniLibria');
});

test('CVH season 3 picks the sequel Shikimori record, not season 1', async t => {
  const catalog = [
    { id: 40748, name: 'Jujutsu Kaisen', russian: 'Магическая битва', kind: 'tv', aired_on: '2020-10-03' },
    { id: 51009, name: 'Jujutsu Kaisen 2nd Season', russian: 'Магическая битва 2', kind: 'tv', aired_on: '2023-07-06' },
    { id: 57658, name: 'Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen', russian: 'Магическая битва: Казнь', kind: 'tv', aired_on: '2026-01-09' },
  ];
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    if (u.host === 'shikimori.one' && u.pathname === '/api/animes') return Response.json(catalog);
    if (u.host === 'plapi.cdnvideohub.com') {
      assert.equal(u.searchParams.get('id'), '57658');
      return Response.json({
        items: [
          { season: 3, episode: 1, voiceStudio: 'AniDUB', voiceType: 'Дубляж', vkId: '111' },
          { season: 3, episode: 1, voiceStudio: 'AniLibria', voiceType: 'Дубляж', vkId: '999' },
        ],
      });
    }
    throw Error('unexpected url ' + url);
  });
  const query = new URLSearchParams({
    type: 'series', isAnime: '1', provider: 'cvh', tmdbId: '95479', title: 'Магическая битва',
    originalTitle: 'Jujutsu Kaisen', year: '2020', season: '3', episode: '1',
  });
  const result = await handler({ url: '/api/russian-players?' + query }, { setHeader() {}, end: JSON.parse });
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].id, 'cvh-57658');
  assert.equal(result.sources[0].url, 'https://animego.me/cdn-iframe/57658/3/1?dubbing=AniLibria');
  assert.equal(result.sources[0].cvhVideoId, '999');
});
