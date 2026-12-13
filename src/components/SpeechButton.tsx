import { useEffect, useRef, useState, type RefObject } from 'react';

// Only use this with an hls.js MediaSource. Cross-origin iframe and native
// media URLs cannot reliably be routed through a Web Audio graph.
export function SpeechButton({ video }: { video: RefObject<HTMLVideoElement> }) {
  const graph = useRef<{ context: AudioContext; input: MediaElementAudioSourceNode; filter: BiquadFilterNode }>();
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => {
    const current = graph.current;
    graph.current = undefined;
    if (current) void current.context.close().catch(() => {});
  }, []);

  async function toggle() {
    const element = video.current;
    if (!element || !element.currentSrc.startsWith('blob:')) {
      setFailed(true);
      return;
    }
    let context: AudioContext | undefined;
    try {
      if (!graph.current) {
        context = new AudioContext();
        const filter = context.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 75;
        const presence = context.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 2600;
        presence.Q.value = 0.8;
        presence.gain.value = 2.5;
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -19;
        compressor.knee.value = 12;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.25;
        filter.connect(presence).connect(compressor).connect(context.destination);
        const input = context.createMediaElementSource(element);
        input.connect(context.destination);
        graph.current = { context, input, filter };
      }
      const current = graph.current;
      await current.context.resume();
      if (current !== graph.current) return;
      current.input.disconnect();
      current.input.connect(enabled ? current.context.destination : current.filter);
      setEnabled(!enabled);
      setFailed(false);
    } catch {
      if (context && !graph.current) void context.close().catch(() => {});
      setFailed(true);
    }
  }

  if (typeof AudioContext === 'undefined') return null;
  return <button type="button" aria-pressed={enabled} onClick={toggle}
    className="rounded-xl border border-white/15 px-3 py-2 text-xs text-white aria-pressed:bg-white aria-pressed:text-black">
    {failed ? 'Повторить настройку речи' : 'Чётче речь'}
  </button>;
}
