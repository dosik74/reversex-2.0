import { TMDB_API_KEY, TMDB_BASE_URL } from '@/utils/tmdbApi';
import { RAWG_API_KEY } from '@/utils/rawgApi';
import { isAnime } from '@/utils/animeGenre';
import { ANIME_GENRES, type AnimeGenreId, type Item, type Media } from './data';

export type Result = Item & { year?: string };
type Hit = {
  id: number;
  media_type: string;
  name?: string;
  title?: string;
  poster_path: string;
  vote_average: number;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  genre_ids?: number[];
};
type Game = { id: number; name: string; released: string; background_image: string; rating: number };
type Credit = { character?: string; roles?: { character: string }[]; profile_path: string };

export const poster = (path: string) => (path ? 'https://image.tmdb.org/t/p/w500' + path : '');
async function request<T>(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Каталог недоступен');
  return response.json() as Promise<T>;
}
function tmdb<T>(path: string, signal: AbortSignal, q = '') {
  return request<T>(
    TMDB_BASE_URL +
      '/' +
      path +
      '?api_key=' +
      TMDB_API_KEY +
      '&language=ru-RU' +
      (q ? '&query=' + encodeURIComponent(q) : ''),
    signal,
  );
}
export async function search(filter: Media | 'all', q: string, signal: AbortSignal): Promise<Result[]> {
  if (filter === 'game') {
    const url =
      'https://api.rawg.io/api/games?key=' +
      RAWG_API_KEY +
      '&page_size=20' +
      (q ? '&search=' + encodeURIComponent(q) : '');
    const { results } = await request<{ results: Game[] }>(url, signal);
    return results.map((g) => ({
      kind: 'title',
      media: filter,
      id: g.id,
      name: g.name,
      source: g.name,
      year: g.released?.slice(0, 4),
      cover: g.background_image || '',
      rating: g.rating ? g.rating * 2 : null,
      note: '',
    }));
  }
  const section = filter === 'series' ? 'tv' : filter;
  const path = q ? 'search/' + (section === 'all' ? 'multi' : section) : 'trending/' + section + '/week';
  const { results } = await tmdb<{ results: Hit[] }>(path, signal, q);
  return results
    .filter((t) => filter !== 'all' || ['movie', 'tv'].includes(t.media_type))
    .map((t) => {
      const name = t.title || t.name;
      return {
        kind: 'title',
        media: filter === 'all' ? (t.media_type === 'tv' ? 'series' : 'movie') : filter,
        name,
        source: name,
        id: t.id,
        cover: poster(t.poster_path),
        rating: t.vote_average || null,
        year: (t.release_date || t.first_air_date)?.slice(0, 4),
        note: '',
      };
    });
}

function toResult(t: Hit): Result {
  const name = t.title || t.name || '';
  return {
    kind: 'title',
    media: t.media_type === 'tv' ? 'series' : 'movie',
    name,
    source: name,
    id: t.id,
    cover: poster(t.poster_path),
    rating: t.vote_average || null,
    year: (t.release_date || t.first_air_date)?.slice(0, 4),
    note: '',
  };
}

// Anime-only search for the "Аниме по жанрам" template (Japanese animation, same rule as Quick Pick).
export async function searchAnime(q: string, signal: AbortSignal): Promise<Result[]> {
  const { results } = await tmdb<{ results: Hit[] }>('search/multi', signal, q);
  return results
    .filter(
      (t) =>
        ['movie', 'tv'].includes(t.media_type) && isAnime(t.original_language, t.genre_ids ?? []),
    )
    .map(toResult);
}

// Popular anime to start from. Where TMDB has a matching genre we filter by it;
// shonen/seinen/isekai are demographics TMDB does not track, so they fall back to popular anime.
export async function animeSuggestions(genre: AnimeGenreId, signal: AbortSignal): Promise<Result[]> {
  const tmdbGenre = ANIME_GENRES.find((g) => g.id === genre)?.tmdbGenre;
  const genres = tmdbGenre ? '16,' + tmdbGenre : '16';
  const url =
    TMDB_BASE_URL +
    '/discover/tv?api_key=' +
    TMDB_API_KEY +
    '&language=ru-RU&with_original_language=ja&with_genres=' +
    genres +
    '&sort_by=vote_count.desc&vote_average.gte=6&page=1';
  const { results } = await request<{ results: Hit[] }>(url, signal);
  return results.map((t) => toResult({ ...t, media_type: 'tv' }));
}

export async function characters(show: Item, signal: AbortSignal): Promise<Item[]> {
  if (show.media === 'game') return [];
  const path =
    show.media === 'series' ? 'tv/' + show.id + '/aggregate_credits' : 'movie/' + show.id + '/credits';
  const { cast } = await tmdb<{ cast: Credit[] }>(path, signal);
  const names = new Set<string>();
  return cast.flatMap((actor) =>
    (actor.roles || [actor]).flatMap((role) => {
      const name = role.character?.trim();
      if (!name || names.has(name.toLowerCase())) return [];
      names.add(name.toLowerCase());
      return [
        {
          ...show,
          kind: 'character' as const,
          name,
          rating: null,
          cover: poster(actor.profile_path) || show.cover,
        },
      ];
    }),
  );
}
