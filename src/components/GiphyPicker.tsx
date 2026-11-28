import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Search, KeyRound, X } from "lucide-react";
import {
  FALLBACK_GIFS,
  GiphyApiError,
  type GiphyItem,
  type GiphyKind,
  getGiphyApiKey,
  searchGiphy,
  setGiphyApiKey,
} from "@/utils/giphyApi";

interface GiphyPickerProps {
  defaultKind?: GiphyKind;
  allowStickers?: boolean;
  columns?: 2 | 3 | 4;
  maxHeightClass?: string;
  showFallbackOnMissingKey?: boolean;
  onSelect: (item: GiphyItem) => void;
}

const GiphyPicker = ({
  defaultKind = "gifs",
  allowStickers = true,
  columns = 3,
  maxHeightClass = "max-h-60",
  showFallbackOnMissingKey = false,
  onSelect,
}: GiphyPickerProps) => {
  const [kind, setKind] = useState<GiphyKind>(defaultKind);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<GiphyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [errorCode, setErrorCode] = useState<GiphyApiError["code"] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState(() => getGiphyApiKey());
  const requestIdRef = useRef(0);

  const load = useCallback(
    async (nextQuery: string, nextKind: GiphyKind, offset = 0, append = false) => {
      const reqId = ++requestIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setErrorCode(null);
      setErrorMsg(null);

      try {
        const res = await searchGiphy(nextQuery, nextKind, 24, offset);
        if (reqId !== requestIdRef.current) return;
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotalCount(res.totalCount);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        if (err instanceof GiphyApiError) {
          setErrorCode(err.code);
          setErrorMsg(err.message);
        } else {
          setErrorCode("HTTP_ERROR");
          setErrorMsg("Не удалось загрузить GIF из GIPHY");
        }
        if (!append) setItems([]);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(query, kind, 0, false);
    }, query.trim() ? 320 : 0);
    return () => window.clearTimeout(timer);
  }, [query, kind, load]);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setGiphyApiKey(keyInput);
    void load(query, kind, 0, false);
  };

  const gridColsClass =
    columns === 4
      ? "grid-cols-2 sm:grid-cols-4"
      : columns === 2
      ? "grid-cols-2"
      : "grid-cols-3";

  const showKeySetup = errorCode === "MISSING_KEY" || errorCode === "INVALID_KEY";

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={kind === "stickers" ? "Поиск стикеров GIPHY..." : "Поиск GIF в GIPHY..."}
            className="w-full h-8 rounded-full bg-black/40 border border-white/10 pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-cyan-400/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              aria-label="Очистить"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {allowStickers && (
          <div className="flex rounded-full bg-white/5 p-0.5 border border-white/10">
            {(["gifs", "stickers"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setKind(tab)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  kind === tab ? "bg-white text-black" : "text-zinc-300 hover:text-white"
                }`}
              >
                {tab === "gifs" ? "GIF" : "Стикеры"}
              </button>
            ))}
          </div>
        )}
      </div>

      {showKeySetup ? (
        <div className="space-y-2.5">
          <form
            onSubmit={handleSaveKey}
            className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>
                {errorCode === "INVALID_KEY"
                  ? "Неверный GIPHY API ключ — проверьте и сохраните новый"
                  : "Введите GIPHY API Key (или задайте VITE_GIPHY_API_KEY)"}
              </span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Вставьте API key с developers.giphy.com"
                className="flex-1 h-8 rounded-lg bg-black/50 border border-white/15 px-2.5 text-xs text-white outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="h-8 px-3 rounded-lg bg-amber-400 text-black text-xs font-bold hover:bg-amber-300 transition-colors"
              >
                Сохранить
              </button>
            </div>
          </form>

          {showFallbackOnMissingKey && kind === "gifs" && (
            <div className={`grid ${gridColsClass} gap-1.5 overflow-y-auto ${maxHeightClass}`}>
              {FALLBACK_GIFS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item)}
                  className="rounded-lg overflow-hidden h-20 bg-white/5 hover:opacity-85 transition-opacity"
                >
                  <img
                    src={item.previewUrl}
                    alt={item.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center py-8 text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
        </div>
      ) : errorMsg ? (
        <div className="text-center py-6 text-xs text-rose-400">{errorMsg}</div>
      ) : items.length === 0 ? (
        <div className="text-center py-6 text-xs text-zinc-500">Ничего не найдено</div>
      ) : (
        <div className={`overflow-y-auto pr-1 space-y-2 ${maxHeightClass}`}>
          <div className={`grid ${gridColsClass} gap-1.5`}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item)}
                title={item.title}
                className={`group relative rounded-lg overflow-hidden h-20 ${
                  item.isSticker ? "bg-white/5 p-1" : "bg-black/40"
                } hover:ring-2 hover:ring-cyan-400/70 transition-all`}
              >
                <img
                  src={item.previewUrl}
                  alt={item.title}
                  loading="lazy"
                  className={`w-full h-full ${item.isSticker ? "object-contain" : "object-cover"}`}
                />
              </button>
            ))}
          </div>
          {items.length < totalCount && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void load(query, kind, items.length, true)}
              className="w-full py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300 flex items-center justify-center gap-1.5"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Загрузить ещё
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-end text-[10px] tracking-wider uppercase text-zinc-500">
        Powered by GIPHY
      </div>
    </div>
  );
};

export default GiphyPicker;
