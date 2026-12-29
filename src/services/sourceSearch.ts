type Option = {
  value: string; label: string; state?: string; lang?: string; language?: string;
  channels?: string | number; height?: number; bitrateBps?: number; bitrateMbps?: number;
};
type Field = 'server' | 'source' | 'audio' | 'quality';
type State = Partial<Record<Field, string>> & {
  servers?: Option[]; sources?: Option[]; audios?: Option[]; qualities?: Option[];
};
export type StreamChoices = { audio: Option[]; quality: Option[]; currentAudio?: string; currentQuality?: string };
const options = (value?: Option[]) => Array.isArray(value)
  ? value.filter(item => typeof item?.label === 'string' && typeof item.value === 'string' && item.state !== 'failed') : [];

function russian(item: Option) {
  if (/субтит|subtitles?|(?:^|\W)subs?\b|комментари|commentary|аудиоописан/iu.test(item.label)) return false;
  const lang = item.lang || item.language;
  if (lang && /^(ru|rus|russian)(?:[-_]|$)/i.test(lang)) return true;
  if (lang && !/^(und|unknown)$/i.test(lang)) return false;
  return /(?:^|[^\p{L}])(?:ru|rus|russian|рус(?:ский|ская|ское|ские)?|дубляж|дублированн(?:ый|ая|ое)|многоголос(?:ый|ая|ое)|двухголос(?:ый|ая|ое)|одноголос(?:ый|ая|ое))(?:$|[^\p{L}])/iu.test(item.label);
}

function audioPriority(item: Option) {
  const label = item.label;
  const rank = /дубляж|дублирован|\bdub\b/i.test(label) ? 30 :
    /многоголос|\bmvo\b/i.test(label) ? 20 : /одноголос|любительск/i.test(label) ? 0 : 10;
  // A dedicated stereo mix avoids relying on a device's surround downmix.
  const stereo = /^2(?:\.0)?$/.test(String(item.channels)) || /стерео|stereo|\b2\.0\b/i.test(label);
  const surround = /5\.1|7\.1|atmos/i.test(label) || Number(item.channels) > 2;
  const poor = /звук с экран|звук из зал|экранк|camrip|telesync|\bcam\b|\bts\b/i.test(label);
  return rank + (stereo ? 5 : surround ? -1 : 0) - (poor ? 50 : 0);
}

function height(item: Option) {
  if (Number.isFinite(item.height)) return Number(item.height);
  const label = item.label.trim();
  if (/^auto|^авто/i.test(label)) return 0;
  const pixels = /\d{3,4}\s*[xх×]\s*(\d{3,4})|(?:^|\D)(\d{3,4})\s*[pр]|^(\d{3,4})$/i.exec(label);
  if (pixels) return Number(pixels[1] || pixels[2] || pixels[3]);
  if (/\b4k\b|\buhd\b/i.test(label)) return 2160;
  return /full\s*hd|\bfhd\b/i.test(label) ? 1080 : 0;
}

export function mbps(item: Option) {
  if (Number(item.bitrateBps) > 0) return Number(item.bitrateBps) / 1e6;
  if (Number(item.bitrateMbps) > 0) return Number(item.bitrateMbps);
  const match = /(\d+(?:[.,]\d+)?)\s*(mbps|mb\/s|мбит\/с|kbps|кбит\/с)/i.exec(item.label);
  return match ? Number(match[1].replace(',', '.')) / (/^[kк]/i.test(match[2]) ? 1000 : 1) : 0;
}

export function streamChoices(state: State): StreamChoices {
  return {
    currentAudio: state.audio, currentQuality: state.quality,
    audio: options(state.audios).filter(russian).sort((a,b) => audioPriority(b)-audioPriority(a)),
    quality: options(state.qualities).filter(q => height(q) >= 1080 && (!mbps(q) || mbps(q) >= 5))
      .sort((a,b) => height(b)-height(a) || mbps(b)-mbps(a)),
  };
}

// A selection request is only successful when a later snapshot confirms both settings.
export function createSourceSearch(
  select: (field: Field, value: string) => void,
  report: (match: { audio: string; quality: string } | null, choices?: StreamChoices) => void,
  exhausted: () => void,
  timeoutMs = 3500,
  deadlineMs = 8000,
) {
  let state: State = {};
  let servers: Option[] = [];
  const triedServers = new Set<string>();
  const triedSources = new Set<string>();
  const requestedSettings = new Set<string>();
  let pending: { field: Field; value: string } | undefined;
  let stopped = false;
  let matched = false;
  let initialized = false;
  let timer: ReturnType<typeof setTimeout>;
  let attempts = 0;
  let incompatible = false;
  let deadlineTimer: ReturnType<typeof setTimeout>;
  // Hard cap for the whole auto-selection: at the deadline we stop switching
  // sources/servers and keep whatever the (already visible) player loaded,
  // instead of cycling attempts for tens of seconds behind a black frame.
  // Keep whatever track the player already loaded instead of discarding it:
  // at the deadline any current track wins over a black frame, and when the
  // server/source list is exhausted a Russian track at any quality (e.g.
  // 720p) still beats falling back to an original-audio player.
  function settleWithCurrent(requireRussian: boolean): boolean {
    const currentAudio = options(state.audios).find(item => item.value === state.audio)
      || options(state.sources).find(item => item.value === state.source && russian(item));
    const currentQuality = options(state.qualities).find(item => item.value === state.quality);
    if (!currentAudio || !currentQuality) return false;
    if (requireRussian && !russian(currentAudio)) return false;
    clearTimeout(timer);
    clearTimeout(deadlineTimer);
    matched = true;
    report({ audio: currentAudio.label, quality: currentQuality.label }, streamChoices(state));
    return true;
  }
  function finalizeAtDeadline() {
    if (stopped || matched) return;
    if (settleWithCurrent(false)) return;
    stopped = true;
    exhausted();
  }
  const arm = () => { clearTimeout(timer); timer = setTimeout(advance, timeoutMs); };
  function request(field: Field, value: string) {
    if (field === 'quality' || field === 'audio') {
      const key = JSON.stringify([state.server, state.source, field, value]);
      if (requestedSettings.has(key)) return;
      requestedSettings.add(key);
    }
    incompatible = false;
    pending = { field, value };
    arm();
    select(field, value);
  }
  function advance() {
    if (stopped) return;
    pending = undefined;
    initialized = false;
    incompatible = false;
    if (matched) { matched = false; report(null); }
    if (++attempts > 5) {
      if (!settleWithCurrent(true)) { stopped = true; clearTimeout(timer); clearTimeout(deadlineTimer); exhausted(); }
      return;
    }
    const source = options(state.sources).find(item => russian(item) && item.value !== state.source &&
      !triedSources.has(JSON.stringify([state.server, item.value])));
    if (source) {
      triedSources.add(JSON.stringify([state.server, source.value]));
      request('source', source.value);
      return;
    }
    const server = servers.find(item => item.state !== 'failed' && !triedServers.has(item.value));
    if (server) {
      triedServers.add(server.value);
      state = {};
      request('server', server.value);
      return;
    }
    if (!settleWithCurrent(true)) {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(deadlineTimer);
      exhausted();
    }
  }
  arm();
  deadlineTimer = setTimeout(finalizeAtDeadline, deadlineMs);
  return {
    choose(field: 'audio' | 'quality', value: string) {
      if (stopped || !matched || pending || state[field] === value) return;
      if (!streamChoices(state)[field].some(item => item.value === value)) return;
      requestedSettings.clear();
      matched = false;
      report(null);
      request(field, value);
    },
    update(next: State) {
      if (stopped) return;
      if (pending && next[pending.field] !== pending.value) return;
      if (pending) { pending = undefined; arm(); }
      state = next;
      if (next.servers?.length) servers = options(next.servers);
      if (next.server) triedServers.add(next.server);
      const audios = options(next.audios);
      const choices = streamChoices(next);
      const activeAudio = choices.audio.find(item => item.value === next.audio);
      const activeSource = options(next.sources).find(item => item.value === next.source && russian(item));
      const audio = activeAudio || (!audios.length && activeSource);
      const qualities = choices.quality;
      const quality = qualities.find(item => item.value === next.quality);
      if (matched && (!audio || !quality)) { matched = false; report(null); arm(); }
      // Allow one short grace period for partial metadata, not a full server timeout.
      const unsuitable = (audios.length > 0 && !choices.audio.length) ||
        (options(next.qualities).length > 0 && !qualities.length && Boolean(audio));
      if (unsuitable) {
        if (!incompatible) {
          incompatible = true;
          clearTimeout(timer);
          timer = setTimeout(advance, Math.min(750,timeoutMs));
        }
        return;
      }
      if (incompatible) { incompatible = false; arm(); }
      // Prefer a dub on initial selection, then respect the viewer's changes.
      const bestAudio = choices.audio[0];
      if ((!initialized || !activeAudio) && bestAudio && next.audio !== bestAudio.value) {
        request('audio',bestAudio.value);
        if (pending) return;
      }
      const best = qualities[0];
      const upgrade = !initialized && quality && best && height(quality) === height(best) && mbps(best) > mbps(quality);
      if (audio && best && (!quality || upgrade)) {
        request('quality',best.value);
        if (pending) return;
      }
      if (audio && quality) {
        initialized = true;
        clearTimeout(timer);
        clearTimeout(deadlineTimer);
        requestedSettings.clear();
        matched = true;
        report({ audio: audio.label, quality: quality.label }, choices);
        return;
      }
    },
    failed: advance,
    stop() { stopped = true; clearTimeout(timer); clearTimeout(deadlineTimer); },
  };
}
