const norm = (s) =>
  (s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const compact = (s) => norm(s).replaceAll(" ", "");
const idPattern = /^[\w-]{11}$/;
const channelName = (s) =>
  s.replace(/\s*(?:-\s*Topic|VEVO| Official)$/i, "").trim();

function recordingName(s) {
  return norm(
    s
      .replace(
        /\s*[(\[]\s*(?:official\s+)?(?:audio|lyric video|lyrics|music video|video|visualizer)\s*[\])]\s*$/i,
        "",
      )
      .replace(
        /\s+[|–-]\s+official (audio|video|music video|lyric video|visualizer)$/i,
        "",
      )
      .replace(/\b(?:ft|feat|featuring)\.?\s+/gi, " feat "),
  );
}

// Prefer a miss over a cover, a namesake, or a different cut of the song.
// No fuzzy title matching: any unaccounted-for version tag disqualifies it.
export function selectVideo(song, rows) {
  if (
    !song.artist?.trim() ||
    !song.title?.trim() ||
    !Number.isFinite(song.duration) ||
    song.duration <= 0
  )
    return null;
  const title = recordingName(song.title);
  const artist = compact(song.artist);
  const primary = compact(song.artist.split(/, | & | feat\.? /i)[0]);
  if (!title || !artist || !primary) return null;
  const candidates = [];
  for (const v of rows) {
    if (
      !idPattern.test(v.id) ||
      !Number.isFinite(v.duration) ||
      !v.channel ||
      !v.title ||
      v.embeddable === false
    )
      continue;
    const diff = Math.abs(song.duration - v.duration);
    if (diff > 2) continue;
    const channel = compact(
      channelName(v.channel).replace(
        /^группа\s+/i,
        artist.startsWith("группа") ? "Группа " : "",
      ),
    );
    const topic = /-\s*Topic$/i.test(v.channel);
    if (channel !== artist && channel !== primary) continue;
    if (!topic && !v.artistChannel && !/VEVO$/i.test(v.channel)) continue;
    const parts = v.title.split(/\s+[-–—:]\s+/);
    let videoTitle = v.title;
    let credited = channel === artist;
    if (parts.length > 1 && [artist, primary].includes(compact(parts[0]))) {
      credited ||= compact(parts[0]) === artist;
      videoTitle = parts.slice(1).join(" - ");
    }
    if (!credited || recordingName(videoTitle) !== title) continue;
    candidates.push({
      ...v,
      score: (topic ? 10 : 0) + (/audio/i.test(videoTitle) ? 3 : 0) - diff,
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (
    !best ||
    candidates.some((v) => v.id !== best.id && v.score === best.score)
  )
    return null;
  return {
    id: best.id,
    title: best.title,
    channel: best.channel,
    duration: best.duration,
  };
}

const label = (value) =>
  value?.simpleText || value?.runs?.map((r) => r.text).join("") || "";
export function publicResults(html) {
  const raw = html.match(/var ytInitialData = (.*?)<\/script>/s)?.[1];
  if (!raw) throw Error("No public metadata");
  const page = JSON.parse(raw.replace(/;\s*$/, ""));
  const sections =
    page.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents;
  if (!Array.isArray(sections)) throw Error("Search unavailable");
  return sections
    .flatMap((s) => s.itemSectionRenderer?.contents || [])
    .map((r) => r.videoRenderer)
    .filter(Boolean)
    .slice(0, 20)
    .map((v) => ({
      id: v.videoId,
      title: label(v.title),
      channel: label(v.ownerText),
      duration: label(v.lengthText)
        .split(":")
        .reduce((n, x) => 60 * n + Number(x), 0),
      artistChannel: v.ownerBadges?.some(
        (b) =>
          b.metadataBadgeRenderer?.style === "BADGE_STYLE_TYPE_VERIFIED_ARTIST",
      ),
    }));
}

async function metadata(query, signal) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    // Public search metadata only. Playback is always through the official iframe.
    const response = await fetch(
      "https://www.youtube.com/results?" +
        new URLSearchParams({ hl: "en", search_query: query }),
      { signal },
    );
    if (!response.ok) throw Error("Search unavailable");
    return publicResults(await response.text());
  }
  async function get(resource, params) {
    const response = await fetch(
      "https://www.googleapis.com/youtube/v3/" +
        resource +
        "?" +
        new URLSearchParams({ ...params, key }),
      { signal },
    );
    if (!response.ok) throw Error("YouTube API unavailable");
    return (await response.json()).items;
  }
  const hits = await get("search", {
    part: "snippet",
    type: "video",
    videoCategoryId: "10",
    videoEmbeddable: "true",
    maxResults: "12",
    q: query,
  });
  const id = hits
    .map((x) => x.id.videoId)
    .filter((x) => idPattern.test(x))
    .join(",");
  if (!id) return [];
  const videos = await get("videos", {
    part: "snippet,contentDetails,status",
    id,
  });
  return videos.map((v) => {
    const time = v.contentDetails.duration.match(
      /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/,
    );
    return {
      id: v.id,
      title: v.snippet.title,
      channel: v.snippet.channelTitle,
      duration: time
        ? Number(time[1] || 0) * 3600 +
          Number(time[2] || 0) * 60 +
          Number(time[3] || 0)
        : 0,
      embeddable: v.status.embeddable && v.status.privacyStatus === "public",
      artistChannel: false,
    };
  });
}

export async function findYouTube(song) {
  const q = song.artist + " " + song.title;
  const signal = AbortSignal.timeout(7000);
  const rows = await metadata(q + " topic", signal);
  const first = selectVideo(song, rows);
  if (first || process.env.YOUTUBE_API_KEY) return first;
  const more = await metadata(q + " official audio", signal);
  return selectVideo(song, [...rows, ...more]);
}

// Explicit selections keep YouTube's own ID, channel and duration.
// No inferred match is needed when the listener picked the video itself.
export async function searchVideos(query) {
  const rows = await metadata(query, AbortSignal.timeout(7000));
  return rows
    .filter(
      (v) =>
        idPattern.test(v.id) &&
        v.channel &&
        v.title &&
        v.duration > 0 &&
        v.embeddable !== false &&
        (v.artistChannel || /(?:-\s*Topic|VEVO)$/i.test(v.channel)),
    )
    .map((v) => {
      const artist = channelName(v.channel);
      const parts = v.title.split(/\s+[-–—:]\s+/);
      const title = (
        parts.length > 1 && compact(parts[0]) === compact(artist)
          ? parts.slice(1).join(" - ")
          : v.title
      )
        .replace(
          /\s*[(\[]\s*(?:official\s+)?(?:audio|lyric video|lyrics|music video|video|visualizer)\s*[\])]\s*$/i,
          "",
        )
        .trim();
      return {
        artist,
        title: title || v.title,
        duration: v.duration,
        cover: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg",
        video: {
          id: v.id,
          title: v.title,
          channel: v.channel,
          duration: v.duration,
        },
        youtubeId: v.id,
      };
    });
}
