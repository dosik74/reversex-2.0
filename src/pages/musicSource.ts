import supabase from "@/lib/supabase";
export type Track = {
  title: string;
  artist: string;
  rank?: number;
  cover?: string;
  preview?: string;
  score?: number;
  votes?: number;
  full?: string;
  source?: string;
  duration?: number;
  album?: string;
  apple?: string;
  aid?: string;
  id?: number | string;
  local?: boolean;
  fileId?: string;
};
export const key = (t: Track) =>
  [t.artist, t.title].map((x) => x.trim().toLowerCase()).join("\x1f");
export const address = (t: Track) =>
  "/music/track?" +
  new URLSearchParams({
    artist: t.artist,
    title: t.title,
    ...(t.aid ? { source: "audius", id: t.aid || "" } : {}),
  });
export async function request(path: string) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const r = await fetch("/api/music?" + path, {
    cache: "no-store",
    headers: session ? { Authorization: "Bearer " + session.access_token } : {},
    signal: AbortSignal.timeout(17500),
  });
  if (!r.ok) throw Error();
  return r.json();
}
export const appleSearch = (q: string): Promise<Track[]> =>
  request("apple=1&q=" + encodeURIComponent(q));
export const search = (q: string): Promise<Track[]> =>
  request("q=" + encodeURIComponent(q));
export const audius = (q: string): Promise<Track[]> =>
  request("audius=" + encodeURIComponent(q));
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s*\(feat.*$/i, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
export async function resolveTrack(t: Track, premium: boolean) {
  if (t.full) return t;
  if (t.aid) {
    const records: Track[] = await request(
      "audius=&id=" + encodeURIComponent(t.aid),
    ).catch(() => []);
    if (records[0] && key(records[0]) === key(t)) return records[0];
  }
  const artist = t.artist.split(/, | Featuring | & /i)[0];
  const q = artist + " " + t.title;
  const match = (rows: Track[]) =>
    rows.find(
      (x) =>
        norm(x.title) === norm(t.title) &&
        (!t.duration || !x.duration || Math.abs(t.duration - x.duration) <= 2) &&
        [norm(artist), norm(t.artist)].includes(norm(x.artist)),
    );
  const [full, clip] = await Promise.all([
    premium || !t.preview
      ? audius(q)
          .then(match)
          .catch(() => undefined)
      : undefined,
    t.preview
      ? t
      : search(q)
          .then(match)
          .catch(() => undefined),
  ]);
  const result = premium ? full || clip : clip || full;
  return result ? { ...t, ...result, title: t.title, artist: t.artist } : t;
}
