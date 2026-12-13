// Match the Japanese animation filter used by Quick Pick.
export function isAnime(language: string | undefined, genreIds: number[]) {
  return language === 'ja' && genreIds.includes(16);
}

export function bookmarkGenres(media: {original_language?: string; genres?: {id: number; name: string}[]}) {
  const genres = media.genres ?? [];
  const names = genres.map(g => g.name);
  if (isAnime(media.original_language, genres.map(g => g.id))) names.unshift('Аниме');
  return names.join(', ');
}
