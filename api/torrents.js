const TMDB_API_KEY = process.env.VITE_TMDB_API_KEY || 'a981b3ba0b345f578fb917ee74a90bf3';
const TMDB_BASE = 'https://api.themoviedb.org/3';

const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://explodie.org:6969/announce',
  'http://bt.t-ru.org/ann?magnet',
  'http://bt2.t-ru.org/ann?magnet',
  'http://bt3.t-ru.org/ann?magnet',
  'http://bt4.t-ru.org/ann?magnet',
];

const VOICE_PATTERNS = [
  ['Дубляж', /(?:^|[\s,/|(+])(?:дубляж|дублированный|дб|dub|пифагор|невалфильм|мосфильм|red\s*head\s*sound|rhs|postmodern|cpi\s*films)(?=$|[\s,/|)+.])/i],
  ['AniLibria', /\banilibria|анилибрия/i],
  ['AniDUB', /\banidub|анидаб/i],
  ['StudioBand', /\bstudio\s*band|студийная\s*банда/i],
  ['AniStar', /\banistar|анистар/i],
  ['SHIZA Project', /\bshiza/i],
  ['LostFilm', /\blostfilm|лостфильм/i],
  ['HDRezka', /\bhdrezka|rezka/i],
  ['Кубик в кубе', /\bкубик\s*в\s*кубе|kubik/i],
  ['NewStudio', /\bnewstudio/i],
  ['Jaskier', /\bjaskier|яс?кьер/i],
  ['Red Head Sound', /\bred\s*head\s*sound|\brhs\b/i],
  ['Пифагор', /\bпифагор/i],
  ['Flarrow Films', /\bflarrow/i],
  ['TVShows', /\btvshows/i],
  ['ColdFilm', /\bcoldfilm/i],
  ['AlexFilm', /\balexfilm/i],
  ['Многоголосый (MVO)', /\bmvo|пм|многоголос/i],
  ['Авторский (AVO)', /\bavo|авторск|гаврилов|володарск|сербин|живов|гоблин/i],
  ['Двухголосый (DVO)', /\bdvo|двухголос/i],
  ['Субтитры', /\bsub(?:s|titles)?\b|субтитр|subsplease/i],
];

async function fetchJson(url, timeoutMs = 2800, headers = {}) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ReverseX/2.0', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function parseQuality(text, numericQuality = 0) {
  if (numericQuality >= 4320 || /4320p|8k/i.test(text)) return { label: '8K', rank: 4320 };
  if (numericQuality >= 2160 || /2160p|4k|uhd/i.test(text)) return { label: '4K', rank: 2160 };
  if (numericQuality >= 1080 || /1080p|full\s*hd|bdrip\s*1080|remux/i.test(text)) {
    return { label: '1080p', rank: 1080 };
  }
  if (numericQuality >= 720 || /720p/i.test(text)) return { label: '720p', rank: 720 };
  if (numericQuality >= 480 || /480p|dvdrip|hdrip|bdrip/i.test(text)) {
    return { label: '480p', rank: 480 };
  }
  if (/360p/i.test(text)) return { label: '360p', rank: 360 };
  return { label: 'HD', rank: 600 };
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${Math.round(b / 1024 ** 2)} MB`;
  return `${Math.round(b / 1024)} KB`;
}

function buildMagnet(infoHash, displayName, extraTrackers = []) {
  const trackers = new Set(DEFAULT_TRACKERS);
  for (const tr of extraTrackers) {
    if (tr) trackers.add(tr);
  }
  const base = `magnet:?xt=urn:btih:${encodeURIComponent(infoHash)}&dn=${encodeURIComponent(displayName || 'video')}`;
  const trPart = Array.from(trackers)
    .slice(0, 14)
    .map((tr) => `&tr=${encodeURIComponent(tr)}`)
    .join('');
  return base + trPart;
}

function extractVoices(title, explicitVoices = []) {
  const set = new Set();
  for (const v of explicitVoices) {
    const clean = String(v || '').trim();
    if (clean) set.add(clean);
  }
  for (const [label, regex] of VOICE_PATTERNS) {
    if (regex.test(title)) {
      set.add(label);
    }
  }
  return Array.from(set);
}

function detectRussian(text, tracker, voices) {
  if (voices.some((v) => v !== 'Субтитры')) return true;
  if (/^(rutor|rutracker|kinozal|nnmclub|megapeer|selezen|bitru|anilibria|aniliberty|anidub|animelayer|korsars)$/i.test(tracker)) {
    return true;
  }
  const withoutSubs = String(text || '')
    .replace(/\bsub(?:s|titles)?\s*(?:\([^)]*\)|[:\-][^|\n]*)/gi, '')
    .replace(/субтитр\w*\s*(?:\([^)]*\)|[:\-][^|\n]*)/gi, '');
  if (/^(toloka|mazepa)$/i.test(tracker)) {
    return /\b(rus|рус)\b|дубляж|лицензия/i.test(withoutSubs);
  }
  if (/[а-яё]{3,}/i.test(withoutSubs) && !/[іїєґ]{2,}/i.test(withoutSubs)) return true;
  return /🇷🇺|rutracker|rutor|kinozal|nnmclub|дубляж|лицензия|\b(mvo|avo|dvo|дб|пм|ло|ап)\b|\b(dub|rus)\b/i.test(withoutSubs);
}

function detectSeasonMatch(title, seasons, targetSeason) {
  if (!targetSeason || targetSeason <= 0) return true;
  if (Array.isArray(seasons) && seasons.length > 0) {
    return seasons.map(Number).includes(targetSeason);
  }
  const sPad = String(targetSeason).padStart(2, '0');
  if (new RegExp(`(?:s0*${targetSeason}(?:e\\d+|\\b|\\s*-)|\\b${targetSeason}\\s*сезон|сезон\\s*0*${targetSeason}\\b|season\\s*0*${targetSeason}\\b)`, 'i').test(title)) {
    return true;
  }
  // Complete packs like S01-S03
  const range = title.match(/s0*(\d+)\s*[-–]\s*s?0*(\d+)/i);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (targetSeason >= a && targetSeason <= b) return true;
  }
  return !new RegExp(`\\b(s(?!${sPad})\\d{2}|ova|oav|special)\\b`, 'i').test(title);
}

function extractHashFromMagnet(magnet) {
  const m = String(magnet || '').match(/btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})/i);
  return m ? m[1].toLowerCase() : '';
}

function detectBrowserAudio(text, tracker) {
  const explicitFriendly =
    /\b(aac|mp3|opus|vorbis|mp4)\b/i.test(text) || /^(yts|aniliberty|anilibria)$/i.test(tracker);
  const unsupportedCodec =
    /\b(ac3|e-?ac3|eac3|dts(?:-?hd)?|truehd|atmos|dd5\.?1|ddp5\.?1|remux|bdremux|blu-?ray|bdrip|web-?dl)\b/i.test(
      text
    );
  return {
    browserAudioFriendly: explicitFriendly,
    unsupportedAudioLikely: unsupportedCodec && !explicitFriendly,
  };
}

function parseTorrentio(data, fallbackTitle, targetSeason, isSeries, sourceApi) {
  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const list = [];
  for (const st of streams) {
    if (!st?.infoHash) continue;
    const name = st.name || '';
    const rawTitle = st.title || '';
    const lines = rawTitle.split('\n').map((l) => l.trim()).filter(Boolean);
    const firstLine = lines[0] || fallbackTitle;
    const metaLine = lines.find((l) => l.includes('💾') || l.includes('👤')) || '';

    const seedsMatch = metaLine.match(/👤\s*(\d+)/);
    const sizeMatch = metaLine.match(/💾\s*([^\s⚙️]+(?:\s*[GMKT]B)?)/i);
    const trackerMatch = metaLine.match(/⚙️\s*([^\n]+)/);

    const seeds = seedsMatch ? Number(seedsMatch[1]) : 0;
    const size = sizeMatch ? sizeMatch[1].trim() : '';
    const tracker = trackerMatch ? trackerMatch[1].trim() : 'Torrent';
    const combined = `${name} ${rawTitle}`;
    const q = parseQuality(combined);
    const voices = extractVoices(combined);
    const isRussian = detectRussian(combined, tracker, voices);
    const hasSubtitles = /\bsub(?:s|titles)?\b|субтитр|subsplease/i.test(combined);
    const hdr = /dolby\s*vision|\bdv\b/i.test(combined)
      ? 'DV'
      : /\bhdr10?\b/i.test(combined)
      ? 'HDR'
      : '';

    const infoHash = st.infoHash.toLowerCase();
    const fileIdx = typeof st.fileIdx === 'number' ? st.fileIdx : 0;
    const extraTrackers = (st.sources || [])
      .filter((s) => typeof s === 'string' && s.startsWith('tracker:'))
      .map((s) => s.slice('tracker:'.length));
    const audioInfo = detectBrowserAudio(combined, tracker);

    list.push({
      id: `${infoHash}-${fileIdx}`,
      infoHash,
      fileIdx,
      title: firstLine,
      quality: q.label,
      qualityRank: q.rank,
      size,
      seeds,
      tracker,
      isRussian,
      hasSubtitles,
      voices,
      hdr: hdr || undefined,
      sourceApi,
      browserAudioFriendly: audioInfo.browserAudioFriendly,
      unsupportedAudioLikely: audioInfo.unsupportedAudioLikely,
      seasonMatch: isSeries ? detectSeasonMatch(combined, [], targetSeason) : true,
      magnet: buildMagnet(infoHash, st.behaviorHints?.filename || firstLine, extraTrackers),
      filename: st.behaviorHints?.filename,
    });
  }
  return list;
}

function parseJacRed(items, mediaType, targetSeason) {
  if (!Array.isArray(items)) return [];
  const wantedType = mediaType === 'movie' ? 'movie' : 'serial';
  const list = [];
  for (const item of items) {
    if (!item?.magnet || !item?.title) continue;
    const infoHash = extractHashFromMagnet(item.magnet);
    if (!infoHash) continue;

    // Exclude obvious mismatch between movie & serial if types provided
    const itemTypes = Array.isArray(item.types) ? item.types : [];
    if (
      mediaType === 'movie' &&
      itemTypes.length > 0 &&
      !itemTypes.includes('movie') &&
      !itemTypes.includes('multfilm') &&
      !itemTypes.includes('anime')
    ) {
      continue;
    }

    const q = parseQuality(item.title, Number(item.quality || 0));
    const voices = extractVoices(item.title, item.voices || []);
    const tracker = item.tracker || 'JacRed';
    const isRussian = detectRussian(item.title, tracker, voices);
    const hasSubtitles = /\bsub(?:s|titles)?\b|субтитр|subsplease/i.test(item.title);
    const hdr = /dolby\s*vision|\bdv\b/i.test(item.videotype || item.title)
      ? 'DV'
      : /\bhdr/i.test(item.videotype || item.title)
      ? 'HDR'
      : '';

    const seasonMatch =
      mediaType === 'series' ? detectSeasonMatch(item.title, item.seasons, targetSeason) : true;

    const existingTrackers = [];
    try {
      const u = new URL(item.magnet);
      existingTrackers.push(...u.searchParams.getAll('tr'));
    } catch {
      // ignore
    }
    const audioInfo = detectBrowserAudio(item.title, tracker);

    list.push({
      id: `${infoHash}-0`,
      infoHash,
      fileIdx: 0,
      title: item.title,
      quality: q.label,
      qualityRank: q.rank,
      size: item.sizeName || formatBytes(item.size),
      seeds: Number(item.sid || 0),
      tracker,
      isRussian,
      hasSubtitles,
      voices,
      hdr: hdr || undefined,
      sourceApi: 'JacRed',
      browserAudioFriendly: audioInfo.browserAudioFriendly,
      unsupportedAudioLikely: audioInfo.unsupportedAudioLikely,
      seasonMatch,
      magnet: buildMagnet(infoHash, item.title, existingTrackers),
      typesMatched: itemTypes.includes(wantedType) ? 1 : 0,
    });
  }
  return list;
}

function parseYts(data, fallbackTitle) {
  const movie = data?.data?.movies?.[0];
  const torrents = Array.isArray(movie?.torrents) ? movie.torrents : [];
  return torrents
    .filter((t) => Boolean(t?.hash))
    .map((t) => {
      const infoHash = String(t.hash).toLowerCase();
      const labelTitle = `${movie.title_long || fallbackTitle} [${t.quality || 'HD'} ${t.type || 'BluRay'} ${t.video_codec || ''}]`.trim();
      const q = parseQuality(t.quality || '');
      return {
        id: `${infoHash}-0`,
        infoHash,
        fileIdx: 0,
        title: labelTitle,
        quality: q.label,
        qualityRank: q.rank,
        size: t.size || formatBytes(t.size_bytes),
        seeds: Number(t.seeds || 0),
        tracker: 'YTS',
        isRussian: false,
        hasSubtitles: false,
        voices: [],
        sourceApi: 'YTS',
        seasonMatch: true,
        magnet: buildMagnet(infoHash, labelTitle),
      };
    });
}

function parseEztv(data, season, episode) {
  const list = Array.isArray(data?.torrents) ? data.torrents : [];
  return list
    .filter((t) => {
      if (!t?.hash) return false;
      const tSeason = Number(t.season || 0);
      const tEp = Number(t.episode || 0);
      if (tSeason > 0 && season > 0 && tSeason !== season) return false;
      if (tEp > 0 && episode > 0 && tEp !== episode) return false;
      return true;
    })
    .map((t) => {
      const infoHash = String(t.hash).toLowerCase();
      const q = parseQuality(t.title || t.filename || '');
      return {
        id: `${infoHash}-0`,
        infoHash,
        fileIdx: 0,
        title: t.title || t.filename || 'Episode',
        quality: q.label,
        qualityRank: q.rank,
        size: formatBytes(t.size_bytes),
        seeds: Number(t.seeds || 0),
        tracker: 'EZTV',
        isRussian: false,
        hasSubtitles: false,
        voices: [],
        sourceApi: 'EZTV',
        seasonMatch: true,
        magnet: t.magnet_url || buildMagnet(infoHash, t.filename || t.title),
        filename: t.filename,
      };
    });
}

function parseApibay(data, mediaType, targetSeason) {
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item?.info_hash && item.info_hash !== '0000000000000000000000000000000000000000')
    .slice(0, 25)
    .map((item) => {
      const infoHash = String(item.info_hash).toLowerCase();
      const title = item.name || 'Torrent';
      const q = parseQuality(title);
      const voices = extractVoices(title);
      const isRussian = detectRussian(title, 'ThePirateBay', voices);
      return {
        id: `${infoHash}-0`,
        infoHash,
        fileIdx: 0,
        title,
        quality: q.label,
        qualityRank: q.rank,
        size: formatBytes(item.size),
        seeds: Number(item.seeders || 0),
        tracker: 'ThePirateBay',
        isRussian,
        hasSubtitles: /\bsub(?:s|titles)?\b|субтитр/i.test(title),
        voices,
        sourceApi: 'Apibay',
        seasonMatch: mediaType === 'series' ? detectSeasonMatch(title, [], targetSeason) : true,
        magnet: buildMagnet(infoHash, title),
      };
    });
}

export default async function torrentsHandler(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const mediaType = u.searchParams.get('type') === 'series' ? 'series' : 'movie';
  const tmdbId = Number(u.searchParams.get('tmdbId') || 0);
  let imdbId = u.searchParams.get('imdbId') || '';
  const title = u.searchParams.get('title') || '';
  const originalTitle = u.searchParams.get('originalTitle') || '';
  const year = u.searchParams.get('year') || '';
  const season = Number(u.searchParams.get('season') || 1);
  const episode = Number(u.searchParams.get('episode') || 1);
  const isAnime = u.searchParams.get('isAnime') === '1';

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');

  if (!imdbId && tmdbId > 0) {
    const endpoint = mediaType === 'movie' ? 'movie' : 'tv';
    const ext = await fetchJson(`${TMDB_BASE}/${endpoint}/${tmdbId}/external_ids?api_key=${TMDB_API_KEY}`, 2200);
    imdbId = ext?.imdb_id || '';
  }

  const streamPath =
    mediaType === 'movie'
      ? `stream/movie/${imdbId}.json`
      : `stream/series/${imdbId}:${season}:${episode}.json`;

  const tasks = [];

  if (imdbId) {
    tasks.push(
      fetchJson(`https://jr.maxvol.pro/api/v1.0/torrents?search=${encodeURIComponent(imdbId)}`, 2800).then((d) =>
        parseJacRed(d, mediaType, season)
      )
    );
    tasks.push(
      fetchJson(`https://torrentio.strem.fun/providers=rutor,rutracker/${streamPath}`, 2800).then((d) =>
        parseTorrentio(d, title, season, mediaType === 'series', 'Torrentio-RU')
      )
    );
    tasks.push(
      fetchJson(
        `https://torrentio.strem.fun/providers=yts,1337x,thepiratebay,torrentgalaxy,kickasstorrents/${streamPath}`,
        2800
      ).then((d) => parseTorrentio(d, title, season, mediaType === 'series', 'Torrentio-Global'))
    );
    if (isAnime) {
      tasks.push(
        fetchJson(`https://torrentio.strem.fun/providers=nyaasi/${streamPath}`, 2800).then((d) =>
          parseTorrentio(d, title, season, mediaType === 'series', 'Torrentio-Nyaa')
        )
      );
    }
    if (mediaType === 'movie') {
      tasks.push(
        fetchJson(`https://movies-api.accel.li/api/v2/list_movies.json?query_term=${encodeURIComponent(imdbId)}`, 2600).then(
          (d) => parseYts(d, title)
        )
      );
    } else {
      const imdbNumeric = imdbId.replace(/^tt/i, '');
      if (imdbNumeric) {
        tasks.push(
          fetchJson(`https://eztvx.to/api/get-torrents?imdb_id=${encodeURIComponent(imdbNumeric)}&limit=40`, 2600).then(
            (d) => parseEztv(d, season, episode)
          )
        );
      }
    }
    tasks.push(
      fetchJson(`https://apibay.org/q.php?q=${encodeURIComponent(imdbId)}`, 2400).then((d) =>
        parseApibay(d, mediaType, season)
      )
    );
  } else if (title || originalTitle) {
    const q = `${originalTitle || title} ${year}`.trim();
    tasks.push(
      fetchJson(`https://jr.maxvol.pro/api/v1.0/torrents?search=${encodeURIComponent(q)}`, 2800).then((d) =>
        parseJacRed(d, mediaType, season)
      )
    );
  }

  const settled = await Promise.allSettled(tasks);
  const byKey = new Map();

  for (const result of settled) {
    if (result.status !== 'fulfilled' || !Array.isArray(result.value)) continue;
    for (const item of result.value) {
      if (!item?.infoHash) continue;
      if (item.seeds <= 0 && !item.isRussian) continue;
      const key = `${item.infoHash}:${item.fileIdx}`;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, item);
      } else {
        // Merge richest metadata
        const mergedVoices = Array.from(new Set([...(prev.voices || []), ...(item.voices || [])]));
        byKey.set(key, {
          ...prev,
          seeds: Math.max(prev.seeds || 0, item.seeds || 0),
          size: prev.size || item.size,
          voices: mergedVoices,
          isRussian: prev.isRussian || item.isRussian || mergedVoices.some((v) => v !== 'Субтитры'),
          hasSubtitles: prev.hasSubtitles || item.hasSubtitles,
          hdr: prev.hdr || item.hdr,
          seasonMatch: prev.seasonMatch && item.seasonMatch,
          filename: prev.filename || item.filename,
        });
      }
    }
  }

  const torrents = Array.from(byKey.values());

  torrents.sort((a, b) => {
    if (Boolean(a.seasonMatch) !== Boolean(b.seasonMatch)) {
      return Number(Boolean(b.seasonMatch)) - Number(Boolean(a.seasonMatch));
    }
    if (a.isRussian !== b.isRussian) return Number(b.isRussian) - Number(a.isRussian);
    const aHealthy = a.seeds >= 3 ? 1 : 0;
    const bHealthy = b.seeds >= 3 ? 1 : 0;
    if (aHealthy !== bHealthy) return bHealthy - aHealthy;
    if (a.qualityRank !== b.qualityRank) return b.qualityRank - a.qualityRank;
    return b.seeds - a.seeds;
  });

  const sourcesUsed = Array.from(new Set(torrents.map((t) => t.sourceApi).filter(Boolean)));
  res.end(JSON.stringify({ torrents: torrents.slice(0, 180), imdbId: imdbId || null, sourcesUsed }));
}
