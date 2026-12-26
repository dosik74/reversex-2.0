export interface MergedSeasonSource {
  title: string;
  originalTitle: string;
  year: string;
  /** Сезон в каталоге внешних плееров: Kodik хранит After Story как сезон 2 своей записи */
  season: number;
  shikimoriId?: string;
  /** Короткое название сезона для UI («2 сезон · After Story») */
  label?: string;
}

/**
 * TMDB уже ведёт некоторые продолжения как обычный сезон основного сериала
 * (Clannad: After Story — сезон 2 у TMDB 24835), но Kodik/Shikimori/AniLibria
 * хранят их отдельной записью со своим названием и годом. Для поиска в таких
 * плеерах сезону нужен «внешний» тайтл; сам TMDB/IMDb ID и номер сезона в URL
 * при этом не меняются (Collaps/Alloha/торренты по ним сезон 2 уже отдают).
 */
const MERGED_SEASONS: Record<string, MergedSeasonSource> = {
  '24835:2': {
    title: 'Кланнад: Продолжение истории',
    originalTitle: 'Clannad: After Story',
    year: '2008',
    season: 2,
    shikimoriId: '4181',
    label: 'After Story',
  },
};

export function mergedSeasonSource(
  tmdbId: number | undefined | null,
  season: number | undefined | null,
): MergedSeasonSource | null {
  if (tmdbId == null || season == null) return null;
  return MERGED_SEASONS[`${tmdbId}:${season}`] ?? null;
}

/** Подпись сезона-сиквела для UI или null, если сезон обычный */
export function mergedSeasonLabel(
  tmdbId: number | undefined | null,
  season: number | undefined | null,
): string | null {
  return mergedSeasonSource(tmdbId, season)?.label ?? null;
}

/** Максимальный номер сезона-сиквела у сериала (для бейджа «2 сезона») или null */
export function mergedMaxSeason(tmdbId: number | undefined | null): number | null {
  if (tmdbId == null) return null;
  let max: number | null = null;
  for (const key of Object.keys(MERGED_SEASONS)) {
    const [id, season] = key.split(':').map(Number);
    if (id === tmdbId) max = Math.max(max ?? 0, season);
  }
  return max;
}

const normalizeSearchText = (s: string) =>
  s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * Ищет сезон-сиквел по поисковому запросу: «Clannad: After Story»,
 * «Кланнад: Продолжение истории» и т.п. TMDB по русскому названию продолжения
 * ничего не находит (отдельного шоу нет), поэтому поиск должен подмешивать
 * основной сериал сам.
 */
export function findMergedSeasonByTitle(
  query: string,
): { tmdbId: number; season: number; source: MergedSeasonSource } | null {
  const q = normalizeSearchText(query);
  if (!q) return null;
  for (const [key, source] of Object.entries(MERGED_SEASONS)) {
    const [tmdbId, season] = key.split(':').map(Number);
    const titles = [source.title, source.originalTitle, ...(source.label ? [source.label] : [])]
      .map(normalizeSearchText);
    if (titles.some((t) => t === q || q.includes(t))) return { tmdbId, season, source };
    // «кланнад after story» / «clannad after story» разорванные пробелами варианты уже покрыты includes выше;
    // дополнительно ловим запрос вида «after story кланнад» через название основного тайтла в source.title до «:»
    const base = normalizeSearchText(source.title.split(':')[0]);
    if (source.label && q.includes(normalizeSearchText(source.label)) && base && q.includes(base)) {
      return { tmdbId, season, source };
    }
  }
  return null;
}

/** «1 сезон», «2 сезона», «5 сезонов» */
export function seasonsWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} сезон`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} сезона`;
  return `${n} сезонов`;
}

export function applyMergedSeason<
  T extends { tmdbId?: number; title?: string; originalTitle?: string; year?: string; season?: number },
>(query: T): T {
  const source = mergedSeasonSource(query.tmdbId, query.season);
  if (!source) return query;
  return {
    ...query,
    title: source.title,
    originalTitle: source.originalTitle,
    year: source.year,
    season: source.season,
  };
}
