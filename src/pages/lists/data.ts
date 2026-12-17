import supabase from '@/lib/supabase';

export const kinds = {
  title: 'Тайтлы',
  episode: 'Эпизоды',
  character: 'Персонажи',
  mixed: 'Смешанные',
  anime_genres: 'Аниме по жанрам',
} as const;
// Template "Аниме по жанрам": exactly one best anime per genre.
// tmdbGenre is only used for suggestions (TMDB has no shonen/seinen/isekai genres).
export type AnimeGenreId = 'romance' | 'thriller' | 'shonen' | 'isekai' | 'action' | 'seinen';
export const ANIME_GENRES: readonly { id: AnimeGenreId; label: string; tmdbGenre?: number }[] = [
  { id: 'romance', label: 'Романтика', tmdbGenre: 10749 },
  { id: 'thriller', label: 'Триллер', tmdbGenre: 80 },
  { id: 'shonen', label: 'Сёнэн' },
  { id: 'isekai', label: 'Иссэкай' },
  { id: 'action', label: 'Экшн', tmdbGenre: 10759 },
  { id: 'seinen', label: 'Сэйнэн' },
];
export const animeGenreLabel = (id?: string) => ANIME_GENRES.find((g) => g.id === id)?.label ?? '';
export const isAnimeGenresKind = (kind: string) => kind === 'anime_genres';
export const media = { movie: 'Фильм', series: 'Сериал', game: 'Игра' } as const;
export type Kind = keyof typeof kinds;
export type Media = keyof typeof media;
export type Item = {
  kind: Exclude<Kind, 'mixed' | 'anime_genres'>;
  media: Media;
  id: number;
  name: string;
  source: string;
  cover: string;
  rating: number | null;
  note: string;
  season?: number;
  number?: number;
  episodeId?: number;
  // Only for the anime_genres template: the genre slot this title fills.
  genre?: AnimeGenreId;
};
export type Draft = {
  title: string;
  description: string;
  kind: Kind;
  ranked: boolean;
  is_public: boolean;
  tags: string[];
  items: Item[];
};
export type Saved = Draft & { id: string; user_id: string; updated_at: string };
export type Row = { list: Saved; likes: number; liked: boolean; author: string; seen: boolean[] };
export const blank: Draft = {
  title: '',
  description: '',
  kind: 'title',
  ranked: true,
  is_public: false,
  tags: [],
  items: [],
};

export function identity(e: Item) {
  if (e.kind === 'episode') return 'ep:' + e.episodeId;
  return e.media + ':' + e.id + (e.kind === 'character' ? ':' + e.name.trim().toLowerCase() : '');
}
export const code = (e: Item) =>
  'S' + String(e.season).padStart(2, '0') + 'E' + String(e.number).padStart(2, '0');
export const published = (list: Draft) => list.is_public && list.items.length > 0;
export function countLabel({ kind, items }: Draft) {
  const words = {
    title: 'title',
    episode: 'episode',
    character: 'character',
    mixed: 'item',
    anime_genres: 'genre',
  };
  return items.length + ' ' + words[kind] + (items.length === 1 ? '' : 's');
}

const key = 'rx-guest-lists-v1';
export const localId = (id: string) => id.startsWith('local-');
function drafts(): Saved[] {
  return JSON.parse(localStorage.getItem(key) || '[]');
}
function forget(id: string) {
  localStorage.setItem(key, JSON.stringify(drafts().filter((l) => l.id !== id)));
}
function localRow(list: Saved): Row {
  return { list, author: 'На этом устройстве', seen: list.items.map(() => false), likes: 0, liked: false };
}
export async function getPage(
  uid: string,
  feed: string,
  category: string,
  term: string,
  page: number,
  target?: string,
) {
  const local = target && localId(target);
  if (target && !local && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target))
    return { rows: [], more: false };
  const localRows =
    !page && (local || (!target && feed === 'mine'))
      ? drafts()
          .filter((l) =>
            target
              ? l.id === target
              : (category === 'all' || l.kind === category) &&
                [l.title, ...l.tags].some((t) => t.toLowerCase().includes(term.toLowerCase())),
          )
          .map(localRow)
      : [];
  if (local || (!uid && !target && feed !== 'community')) return { rows: localRows, more: false };
  const { data, error } = await supabase.rpc('read_custom_lists', {
    feed,
    category,
    term,
    skip_rows: page * 18,
    target: target ?? null,
  });
  if (error) throw error;
  const remote = data as Row[];
  return { rows: [...localRows, ...remote.slice(0, 18)], more: remote.length > 18 };
}

export async function saveList(uid: string, values: Draft, old?: Saved) {
  // Whitelist writable fields. The database assigns owner, time and id.
  const { title, description, kind, ranked, is_public, tags, items } = values;
  const body = { title: title.trim(), description: description.trim(), kind, ranked, is_public, tags, items };
  if (!uid) {
    if (old && !localId(old.id)) throw new Error('Войдите снова, чтобы сохранить изменения');
    const id = old?.id ?? 'local-' + crypto.randomUUID();
    const next: Saved = { ...body, id, user_id: '', is_public: false, updated_at: new Date().toISOString() };
    localStorage.setItem(key, JSON.stringify([next, ...drafts().filter((l) => l.id !== id)]));
    return id;
  }
  const table = supabase.from('custom_lists');
  const query =
    old && !localId(old.id)
      ? table.update(body).eq('id', old.id).eq('updated_at', old.updated_at)
      : table.insert(body);
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Список изменился. Обновите страницу перед сохранением.');
  if (old && localId(old.id)) forget(old.id);
  return data.id as string;
}

export async function deleteList(list: Saved) {
  if (localId(list.id)) return forget(list.id);
  const { error } = await supabase
    .from('custom_lists')
    .delete()
    .eq('id', list.id)
    .eq('updated_at', list.updated_at)
    .select('id')
    .single();
  if (error) throw error;
}
export async function likeList(id: string, liked: boolean, uid: string) {
  const table = supabase.from('custom_list_likes');
  const { error } = liked
    ? await table.insert({ list_id: id })
    : await table.delete().match({ list_id: id, user_id: uid });
  if (error) throw error;
}
