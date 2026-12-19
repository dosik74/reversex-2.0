// Only public TMDB metadata. Never store credentials, searches or API failures.
const pending = new Map<string, Promise<Response>>();
const prefix = "rx:tmdb:v1:";
const ttl = 5 * 60_000;

async function load(url: string, options: RequestInit) {
  const key = prefix + url;
  try {
    const cached = sessionStorage.getItem(key);
    if (cached && Number(cached.slice(0,13)) > Date.now())
      return new Response(cached.slice(13), {headers: {"Content-Type":"application/json"}});
  } catch { /* storage can be disabled */ }

  const response = await fetch(url, options);
  if (response.status !== 200 || !response.headers.get("content-type")?.includes("json")) return response;
  const text = await response.clone().text();
  if (text.length <= 50000) {
    try {
      JSON.parse(text);
      const keys = Object.keys(sessionStorage).filter(k => k.startsWith(prefix));
      while (keys.length >= 32) sessionStorage.removeItem(keys.shift()!);
      sessionStorage.setItem(key, String(Date.now() + ttl) + text);
    } catch { /* continue with the original response */ }
  }
  return response;
}

export async function catalogFetch(url: string, options: RequestInit = {}) {
  if (options.signal || (options.method && options.method !== "GET") ||
      !/^https:\/\/api\.themoviedb\.org\/3\/(movie|tv|person|company|discover|trending|genre)\//.test(url) ||
      /[?&](api_key|session_id|access_token)=/i.test(url)) return fetch(url,options);

  let request = pending.get(url);
  if (!request) {
    request = load(url,options).finally(() => pending.delete(url));
    pending.set(url,request);
  }
  return (await request).clone();
}
