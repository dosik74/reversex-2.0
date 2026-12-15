import { useEffect, useRef, type MutableRefObject } from "react";
import type { Video } from "./musicSource";

export type YouTubeControls = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(value: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoUrl(): string;
  destroy(): void;
};
type PlayerAPI = {
  Player: new (host: HTMLElement, options: object) => YouTubeControls;
};
type YouTubeWindow = Window & {
  YT?: PlayerAPI;
  onYouTubeIframeAPIReady?: () => void;
};
let pending: Promise<PlayerAPI> | undefined;
function loadYouTube() {
  const w = window as YouTubeWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (!pending)
    pending = new Promise<PlayerAPI>((resolve, reject) => {
      const old = w.onYouTubeIframeAPIReady;
      const script = document.createElement("script");
      const fail = () => {
        clearTimeout(timeout);
        pending = undefined;
        script.remove();
        w.onYouTubeIframeAPIReady = old;
        reject(Error("YouTube unavailable"));
      };
      const timeout = window.setTimeout(fail, 10000);
      w.onYouTubeIframeAPIReady = () => {
        clearTimeout(timeout);
        resolve(w.YT!);
        old?.();
      };
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = fail;
      document.head.append(script);
    });
  return pending;
}

type Props = {
  video: Video;
  controls: MutableRefObject<YouTubeControls | null>;
  volume: number;
  onFrame: (time: number, duration: number, state: number) => void;
  onFailure: (message: string) => void;
  onEnd: () => void;
};

export function YouTubePlayback(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  current.current = props;
  const { video, controls } = props;
  useEffect(() => {
    let player: YouTubeControls | undefined;
    let disposed = false;
    let stopped = false;
    let timer = 0;
    const deadline = window.setTimeout(
      () => fail("YouTube не ответил. Повторите попытку."),
      18000,
    );
    function fail(message: string) {
      if (disposed || stopped) return;
      stopped = true;
      clearTimeout(deadline);
      clearInterval(timer);
      player?.pauseVideo?.();
      if (controls.current === player) controls.current = null;
      current.current.onFailure(message);
    }
    function update() {
      if (disposed || stopped || !player?.getPlayerState) return;
      const state = player.getPlayerState();
      const url = player.getVideoUrl();
      const actual = url && new URL(url, location.href).searchParams.get("v");
      const duration = player.getDuration();
      if (
        (actual && actual !== video.id) ||
        (duration > 0 && Math.abs(duration - video.duration) > 2.5)
      ) {
        fail(
          "Версия YouTube отличается от выбранной записи. Воспроизведение остановлено.",
        );
        return;
      }
      current.current.onFrame(
        player.getCurrentTime() || 0,
        duration || video.duration,
        state,
      );
      if (state === 0) {
        stopped = true;
        clearInterval(timer);
        current.current.onEnd();
      }
    }
    loadYouTube()
      .then((api) => {
        if (disposed || stopped) return;
        const node = document.createElement("div");
        host.current!.replaceChildren(node);
        player = new api.Player(node, {
          width: "100%",
          height: "100%",
          videoId: video.id,
          playerVars: { playsinline: 1, origin: location.origin, rel: 0 },
          events: {
            onReady: () => {
              if (disposed || stopped || !player) return;
              clearTimeout(deadline);
              controls.current = player;
              player.setVolume(Math.round(current.current.volume * 100));
              update();
              if (stopped) return;
              timer = window.setInterval(update, 100);
              player.playVideo();
            },
            onStateChange: () => {
              if (controls.current === player) update();
            },
            onAutoplayBlocked: update,
            onError: ({ data }: { data: number }) =>
              fail(
                data === 101 || data === 150
                  ? "Этот ролик недоступен во встроенном плеере. Откройте его на YouTube."
                  : data === 100
                    ? "Запись удалена или закрыта на YouTube."
                    : "Плеер YouTube недоступен. Код " + data + ".",
              ),
          },
        });
      })
      .catch(() => fail("Не удалось загрузить плеер YouTube."));
    return () => {
      disposed = true;
      clearTimeout(deadline);
      clearInterval(timer);
      if (controls.current === player) controls.current = null;
      player?.destroy();
    };
  }, [video, controls]);
  return <div className="rxYouTube" ref={host} />;
}
