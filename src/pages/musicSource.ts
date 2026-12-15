import supabase from "@/lib/supabase";
export type Video = {
  id: string;
  title: string;
  channel: string;
  duration: number;
};
export type Track = {
  video?: Video;
  youtubeId?: string;
  appleId?: string;
  deezerId?: number;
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
    ...(t.duration ? { duration: String(t.duration) } : {}),
    ...(t.album ? { album: t.album } : {}),
    ...(t.youtubeId
      ? { source: "youtube", id: t.youtubeId }
      : t.aid
        ? { source: "audius", id: t.aid }
        : t.deezerId || typeof t.id === "number"
          ? { source: "deezer", id: String(t.deezerId || t.id) }
          : t.appleId
            ? { source: "apple", id: t.appleId }
            : {}),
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

export const searchYouTube = (q: string): Promise<Track[]> =>
  request("videos=" + encodeURIComponent(q));
export const recordingKey = (t: Track) =>
  [
    key(t),
    t.fileId ||
      t.youtubeId ||
      t.aid ||
      (t.deezerId || typeof t.id === "number"
        ? "dz" + (t.deezerId || t.id)
        : t.appleId
          ? "am" + t.appleId
          : t.album || ""),
    t.duration || 0,
  ].join(":");

export async function resolveTrack(t: Track): Promise<Track> {
  if (t.full || t.preview || t.video) return t;
  if (t.aid) {
    const records: Track[] = await request(
      "audius=&id=" + encodeURIComponent(t.aid),
    ).catch(() => []);
    const found = records.find((r) => r.aid === t.aid && key(r) === key(t));
    return found || t;
  }
  const q = t.artist + " " + t.title;
  if (t.youtubeId) {
    const videos = await searchYouTube(q).catch(() => []);
    return (
      videos.find((r) => r.youtubeId === t.youtubeId && key(r) === key(t)) || t
    );
  }
  const dz = t.deezerId || (typeof t.id === "number" ? t.id : undefined);
  if (dz || t.appleId) {
    const row: Track | null = await request(
      "recording=" +
        encodeURIComponent(String(dz || t.appleId)) +
        "&source=" +
        (dz ? "deezer" : "apple"),
    ).catch(() => null);
    if (
      row &&
      key(row) === key(t) &&
      (!t.duration || Math.abs((row.duration || 0) - t.duration) <= 2)
    )
      return row;
    return t;
  }
  const rows = await search(q).catch(() => []);
  const matches = rows.filter(
    (r) =>
      key(r) === key(t) &&
      (!t.duration || Math.abs((r.duration || 0) - t.duration) <= 2),
  );
  const exact = matches.find((r) => t.album && t.album === r.album);
  if (exact) return exact;
  if (
    matches.length &&
    !matches.some(
      (r) => Math.abs((r.duration || 0) - (matches[0].duration || 0)) > 2,
    )
  )
    return matches[0];
  if (!matches.length && !t.duration) {
    const full = (await audius(q).catch(() => [])).filter(
      (r) => key(r) === key(t),
    );
    if (full.length === 1) return full[0];
  }
  return t;
}

export async function withYouTube(t: Track): Promise<Track> {
  if (
    t.full ||
    t.video ||
    t.youtubeId ||
    t.aid ||
    !t.duration ||
    !t.artist ||
    !t.title
  )
    return t;
  const video: Video | null = await request(
    "youtube=1&" +
      new URLSearchParams({
        title: t.title,
        artist: t.artist,
        duration: String(t.duration),
      }),
  ).catch(() => null);
  return video && Math.abs(video.duration - t.duration) <= 2
    ? { ...t, video }
    : t;
}

// The library table identifies songs by artist and title. Remember the selected
// release on this device without persisting expiring stream URLs.
export function rememberRelease(uid: string, t: Track) {
  if (
    !uid ||
    t.local ||
    !t.duration ||
    !(t.youtubeId || t.aid || t.appleId || typeof t.id === "number")
  )
    return;
  try {
    localStorage.setItem(
      "rx-release:" + uid + ":" + key(t),
      JSON.stringify({
        duration: t.duration,
        album: t.album,
        aid: t.aid,
        youtubeId: t.youtubeId,
        appleId: t.appleId,
        deezerId: typeof t.id === "number" ? t.id : undefined,
      }),
    );
  } catch {
    /* Private browsing */
  }
}
export function releaseFor<T extends Track>(uid: string, t: T): T {
  try {
    const stored = JSON.parse(
      localStorage.getItem("rx-release:" + uid + ":" + key(t)) || "null",
    );
    if (!stored || !Number.isFinite(stored.duration)) return t;
    const { duration, album, aid, youtubeId, appleId, deezerId } = stored;
    return { ...t, duration, album, aid, youtubeId, appleId, deezerId };
  } catch {
    return t;
  }
}
