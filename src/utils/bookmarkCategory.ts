import type { ContentBookmark, ContentType } from '../types/anime';
import ids from './anime-ids.json';

// Movie and TV IDs occupy separate TMDB namespaces. Keep the original
// contentType for navigation, rating and all bookmark writes.
const anime = { movie: new Set(ids.movie), series: new Set(ids.series) };

export function bookmarkCategory({ contentType, contentId, genre }: Pick<ContentBookmark, 'contentType' | 'contentId' | 'genre'>): ContentType {
  if (contentType !== 'movie' && contentType !== 'series') return contentType;
  if (anime[contentType].has(Number(contentId)) || /(?:^|[,;|/])\s*(?:аниме|anime)\s*(?:$|[,;|/])/i.test(genre ?? '')) return 'anime';
  return contentType;
}
