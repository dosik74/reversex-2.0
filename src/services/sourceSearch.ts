type Option = { value: string; label: string; state?: string };
type Field = 'server' | 'source' | 'audio' | 'quality';
type State = Partial<Record<Field, string>> & {
  servers?: Option[]; sources?: Option[]; audios?: Option[]; qualities?: Option[];
};
const options = (value?: Option[]) => Array.isArray(value)
  ? value.filter(item => typeof item?.label === 'string' && typeof item.value === 'string') : [];
const russian = (item: Option) =>
  /(?:^|[^\p{L}])(?:ru|rus|russian|рус(?:ский|ская|ское)?)(?:$|[^\p{L}])/iu.test(item.label);
const height = (item: Option) => /4k|uhd/i.test(item.label) ? 2160 : Number(/(\d{3,4})p/i.exec(item.label)?.[1] || 0);

// A selection request is only successful when a later snapshot confirms both settings.
export function createSourceSearch(
  select: (field: Field, value: string) => void,
  report: (match: { audio: string; quality: string } | null) => void,
  exhausted: () => void,
  timeoutMs = 6000,
) {
  let state: State = {};
  let servers: Option[] = [];
  const triedServers = new Set<string>();
  const triedSources = new Set<string>();
  const requestedSettings = new Set<string>();
  let pending: { field: Field; value: string } | undefined;
  let stopped = false;
  let matched = false;
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => { clearTimeout(timer); timer = setTimeout(advance, timeoutMs); };
  function request(field: Field, value: string) {
    if (field === 'quality' || field === 'audio') {
      const key = JSON.stringify([state.server, state.source, field, value]);
      if (requestedSettings.has(key)) return;
      requestedSettings.add(key);
    }
    pending = { field, value };
    arm();
    select(field, value);
  }
  function advance() {
    if (stopped) return;
    pending = undefined;
    if (matched) { matched = false; report(null); }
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
    stopped = true;
    clearTimeout(timer);
    exhausted();
  }
  arm();
  return {
    update(next: State) {
      if (stopped) return;
      if (pending && next[pending.field] !== pending.value) return;
      if (pending) { pending = undefined; arm(); }
      state = next;
      if (next.servers?.length) servers = options(next.servers);
      if (next.server) triedServers.add(next.server);
      const audios = options(next.audios);
      const activeAudio = audios.find(item => item.value === next.audio && russian(item));
      const activeSource = options(next.sources).find(item => item.value === next.source && russian(item));
      const audio = activeAudio || (!audios.length && activeSource);
      const qualities = options(next.qualities).filter(item => height(item) >= 1080);
      const quality = qualities.find(item => item.value === next.quality);
      if (audio && quality) {
        clearTimeout(timer);
        requestedSettings.clear();
        matched = true;
        report({ audio: audio.label, quality: quality.label });
        return;
      }
      if (matched) { matched = false; report(null); arm(); }
      const candidate = audios.find(russian);
      if (!activeAudio && candidate) request('audio', candidate.value);
      else if (audio && qualities.length) request('quality', qualities.sort((a,b) => height(b) - height(a))[0].value);
    },
    failed: advance,
    stop() { stopped = true; clearTimeout(timer); },
  };
}
