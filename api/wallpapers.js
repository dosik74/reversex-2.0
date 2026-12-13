// Keep individual responses below the serverless payload limit.
const chunk = 3_900_000;
const max = 256 * 1024 * 1024;

export default async function wallpapers(req, res) {
  if (req.method !== 'GET') return res.writeHead(405).end();
  const params = new URL(req.url, 'https://reversex.local').searchParams;
  const id = params.get('id');
  const part = Number(params.get('part'));
  if (!/^\d{1,7}$/.test(id) || !Number.isInteger(part) || part < 0 || part * chunk >= max)
    return res.writeHead(400).end();
  const start = part * chunk;
  try {
    const video = await fetch('https://motionbgs.com/dl/4k/' + id + '/', {
      redirect: 'error', signal: AbortSignal.timeout(25000),
      headers: { Range: 'bytes=' + start + '-' + (start + chunk - 1) }
    });
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(video.headers.get('content-range'));
    const total = Number(range?.[3]);
    const end = Math.min(total, start + chunk) - 1;
    if (video.status !== 206 || !range || Number(range[1]) !== start ||
        Number(range[2]) !== end || total > max || !video.headers.get('content-type')?.startsWith('video/mp4')) {
      await video.body?.cancel();
      return res.writeHead(total > max ? 413 : 502).end();
    }
    const data = Buffer.from(await video.arrayBuffer());
    if (data.length !== end - start + 1) return res.writeHead(502).end();
    return res.writeHead(200, {
      'Content-Type': 'application/octet-stream', 'Content-Length': data.length,
      'X-Video-Size': total, 'Cache-Control': 'public, max-age=3600, s-maxage=86400'
    }).end(data);
  } catch {
    return res.writeHead(502).end();
  }
}
