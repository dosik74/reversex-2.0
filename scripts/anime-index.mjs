// Refresh the small, offline bookmark index with node scripts/anime-index.mjs.
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const config = await readFile('src/utils/tmdbApi.ts', 'utf8');
const key = process.env.TMDB_API_KEY || config.match(/TMDB_API_KEY = '([^']+)/)?.[1];
if (!key) throw Error('Missing TMDB_API_KEY');

async function page(type, number) {
  const query = new URLSearchParams({
    with_original_language: 'ja', with_genres: '16', sort_by: 'vote_count.desc',
    api_key: key, page: String(number),
  });
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch('https://api.themoviedb.org/3/discover/' + type + '?' + query,
      {signal: AbortSignal.timeout(12000)}).catch(() => null);
    if (res?.ok) return res.json();
    await wait(1000 * (Number(res?.headers.get('retry-after')) || 2 ** attempt));
  }
  throw Error('Failed to load ' + type + ' page ' + number);
}

const index = {};
for (const type of ['tv', 'movie']) {
  const first = await page(type, 1);
  if (first.total_pages > 500) throw Error('Split discover query by year');
  const ids = new Set(first.results.map(row => row.id));
  for (let start = 2; start <= first.total_pages; start += 8) {
    const batch = Array.from({length: Math.min(8, first.total_pages - start + 1)}, (_, i) => page(type, start + i));
    const [pages] = await Promise.all([Promise.all(batch), wait(450)]);
    for (const data of pages) for (const row of data.results) ids.add(row.id);
  }
  console.log(type, ids.size, 'of', first.total_results);
  if (ids.size < first.total_results * 0.98 || !ids.size) throw Error('Incomplete index');
  index[type === 'tv' ? 'series' : 'movie'] = [...ids].sort((a,b) => a-b);
}
await writeFile('src/utils/anime-ids.json', JSON.stringify(index) + '\n');
