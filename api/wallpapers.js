const root = 'https://mylivewallpapers.com/';
const asset = /^(Anime|Nature|City|Games|Lifestyle)\/[a-zA-Z0-9-]{1,140}\.(png|jpg)$/;
const limit = 4_000_000;

export function parseCards(html) {
  const cards = new Set();
  for (const match of html.matchAll(/\/wp-content\/uploads\/(\w+)\/thumb-([\w-]+\.(?:png|jpg))\b/g)) {
    const key = match[1] + '/' + match[2];
    if (asset.test(key)) cards.add(key);
  }
  return [...cards].slice(0, 30);
}

export default async function wallpapers(req, res) {
  if (req.method !== 'GET') return res.writeHead(405).end();
  const params = new URL(req.url, root).searchParams;
  const key = params.get('video');
  try {
    if (key !== null) {
      if (!asset.test(key)) return res.writeHead(400).end();
      const path = key.replace('/', '/PREVIEW-').replace(/\.\w+$/, '.mp4');
      const video = await fetch(root + 'wp-content/uploads/' + path, {
        redirect: 'error', signal: AbortSignal.timeout(12000)
      });
      const size = Number(video.headers.get('content-length'));
      if (!video.ok || video.headers.get('content-type')?.split(';')[0] !== 'video/mp4'
          || !(size > 0 && size <= limit)) {
        await video.body?.cancel();
        return res.writeHead(422).end();
      }
      const data = Buffer.from(await video.arrayBuffer());
      if (data.length !== size) return res.writeHead(502).end();
      return res.writeHead(200, {
        'Content-Type': 'video/mp4', 'Content-Length': size,
        'Cache-Control': 'public, max-age=86400, s-maxage=604800'
      }).end(data);
    }
    const category = params.get('category') || '';
    const page = Number(params.get('page') || 1);
    if (!/^(anime|nature|city|games|lifestyle)?$/.test(category) ||
        !Number.isInteger(page) || page < 1 || page > 500) return res.writeHead(400).end();
    const url = root + (category ? 'category/' + category + '/' : '') + (page > 1 ? 'page/' + page + '/' : '');
    const feed = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4500) });
    if (!feed.ok) return res.writeHead(503).end();
    const cards = parseCards(await feed.text());
    if (!cards.length) return res.writeHead(503).end();
    return res.writeHead(200, {
      'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900, s-maxage=3600'
    }).end(JSON.stringify(cards));
  } catch {
    return res.writeHead(502).end();
  }
}
