const GIPHY_BASE = "https://api.giphy.com/v1";
const FALLBACK_GIPHY_API_KEY = "ICluzdoS4JZjWFqe8YSDrdjxMHWXzFXT";
const STORAGE_KEY = "rx_giphy_api_key";

export type GiphyKind = "gifs" | "stickers";

export interface GiphyItem {
  id: string;
  title: string;
  previewUrl: string;
  fullUrl: string;
  width: number;
  height: number;
  isSticker: boolean;
}

export interface GiphyResult {
  items: GiphyItem[];
  totalCount: number;
  offset: number;
}

export class GiphyApiError extends Error {
  code: "MISSING_KEY" | "INVALID_KEY" | "RATE_LIMIT" | "HTTP_ERROR";
  constructor(
    code: "MISSING_KEY" | "INVALID_KEY" | "RATE_LIMIT" | "HTTP_ERROR",
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

export const getGiphyApiKey = (): string => {
  const envKey = String(import.meta.env.VITE_GIPHY_API_KEY || "").trim();
  if (envKey) return envKey;
  if (typeof localStorage !== "undefined") {
    const saved = (localStorage.getItem(STORAGE_KEY) || "").trim();
    if (saved) return saved;
  }
  return FALLBACK_GIPHY_API_KEY;
};

export const setGiphyApiKey = (key: string) => {
  if (typeof localStorage === "undefined") return;
  const trimmed = key.trim();
  if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed);
  else localStorage.removeItem(STORAGE_KEY);
};

interface GiphyImageRendition {
  url?: string;
  width?: string;
  height?: string;
}

interface GiphyRawItem {
  id: string;
  title?: string;
  images?: {
    fixed_width?: GiphyImageRendition;
    fixed_width_small?: GiphyImageRendition;
    downsized?: GiphyImageRendition;
    downsized_medium?: GiphyImageRendition;
    original?: GiphyImageRendition;
  };
}

const mapGiphyItems = (rows: GiphyRawItem[], kind: GiphyKind): GiphyItem[] =>
  rows
    .map((row) => {
      const imgs = row.images || {};
      const preview =
        imgs.fixed_width?.url ||
        imgs.fixed_width_small?.url ||
        imgs.downsized?.url ||
        imgs.original?.url ||
        "";
      const full =
        imgs.original?.url ||
        imgs.downsized_medium?.url ||
        imgs.downsized?.url ||
        preview;
      if (!preview || !full) return null;
      return {
        id: row.id,
        title: row.title || (kind === "stickers" ? "Стикер" : "GIF"),
        previewUrl: preview,
        fullUrl: full,
        width: Number(imgs.fixed_width?.width || imgs.original?.width || 200),
        height: Number(imgs.fixed_width?.height || imgs.original?.height || 200),
        isSticker: kind === "stickers",
      };
    })
    .filter((item): item is GiphyItem => item !== null);

async function requestGiphy(
  path: string,
  params: Record<string, string | number>,
  kind: GiphyKind
): Promise<GiphyResult> {
  const apiKey = getGiphyApiKey();
  if (!apiKey) {
    throw new GiphyApiError("MISSING_KEY", "Не задан GIPHY API ключ");
  }

  const searchParams = new URLSearchParams({
    api_key: apiKey,
    rating: "pg-13",
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  });

  const res = await fetch(`${GIPHY_BASE}/${path}?${searchParams.toString()}`);
  if (res.status === 401 || res.status === 403) {
    throw new GiphyApiError("INVALID_KEY", "Неверный или заблокированный GIPHY API ключ");
  }
  if (res.status === 429) {
    throw new GiphyApiError("RATE_LIMIT", "Превышен лимит запросов GIPHY");
  }
  if (!res.ok) {
    throw new GiphyApiError("HTTP_ERROR", `Ошибка GIPHY API: ${res.status}`);
  }

  const json = await res.json();
  const rows = (json?.data || []) as GiphyRawItem[];
  const pagination = json?.pagination || {};
  return {
    items: mapGiphyItems(rows, kind),
    totalCount: Number(pagination.total_count ?? rows.length),
    offset: Number(pagination.offset ?? 0),
  };
}

export const fetchGiphyTrending = (
  kind: GiphyKind = "gifs",
  limit = 24,
  offset = 0
): Promise<GiphyResult> =>
  requestGiphy(`${kind}/trending`, { limit, offset }, kind);

export const searchGiphy = (
  query: string,
  kind: GiphyKind = "gifs",
  limit = 24,
  offset = 0
): Promise<GiphyResult> => {
  const q = query.trim();
  if (!q) return fetchGiphyTrending(kind, limit, offset);
  return requestGiphy(`${kind}/search`, { q, limit, offset, lang: "ru" }, kind);
};

export const FALLBACK_GIFS: GiphyItem[] = [
  {
    id: "fallback-1",
    title: "Привет",
    previewUrl: "https://media.giphy.com/media/3o7TKMt1VVNkHV2PaE/giphy.gif",
    fullUrl: "https://media.giphy.com/media/3o7TKMt1VVNkHV2PaE/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
  {
    id: "fallback-2",
    title: "Класс",
    previewUrl: "https://media.giphy.com/media/26BRv0ThflsHCqDrG/giphy.gif",
    fullUrl: "https://media.giphy.com/media/26BRv0ThflsHCqDrG/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
  {
    id: "fallback-3",
    title: "Реакция",
    previewUrl: "https://media.giphy.com/media/l0HlE5Q7MFOl6xceQ/giphy.gif",
    fullUrl: "https://media.giphy.com/media/l0HlE5Q7MFOl6xceQ/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
  {
    id: "fallback-4",
    title: "Аплодисменты",
    previewUrl: "https://media.giphy.com/media/5yLgoc7N67J6M/giphy.gif",
    fullUrl: "https://media.giphy.com/media/5yLgoc7N67J6M/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
  {
    id: "fallback-5",
    title: "Приветствие",
    previewUrl: "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    fullUrl: "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
  {
    id: "fallback-6",
    title: "Вау",
    previewUrl: "https://media.giphy.com/media/3o6Zt481isNVuQI1l6/giphy.gif",
    fullUrl: "https://media.giphy.com/media/3o6Zt481isNVuQI1l6/giphy.gif",
    width: 200,
    height: 150,
    isSticker: false,
  },
];
