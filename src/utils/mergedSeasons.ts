export interface MergedSeasonSource {
  title: string;
  originalTitle: string;
  year: string;
  /** Сезон в каталоге внешних плееров: Kodik хранит After Story как сезон 2 своей записи */
  season: number;
  shikimoriId?: string;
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
  },
};

export function mergedSeasonSource(
  tmdbId: number | undefined | null,
  season: number | undefined | null,
): MergedSeasonSource | null {
  if (tmdbId == null || season == null) return null;
  return MERGED_SEASONS[`${tmdbId}:${season}`] ?? null;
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
