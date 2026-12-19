import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import supabase from '@/lib/supabase';
import { ContentBookmark, ContentStatus, ContentType } from '@/types/anime';
import { toast } from 'sonner';

interface Top50Item {
  itemId: string;
  listId: string;
  title: string;
}

export type QuickBookmark = {
  content_type:'movie'|'series'|'game'; content_id:string; title:string; status:'watched'|'planned';
  poster_url:string; external_rating:number; synopsis:string; release_year:string|null; genre?:string;
};

interface BookmarkContextValue {
  addNewBookmarks: (items: QuickBookmark[]) => Promise<ContentBookmark[]>;
  undoNewBookmark: (row: ContentBookmark) => Promise<void>;
  userId: string | null;
  bookmarks: ContentBookmark[];
  loading: boolean;
  getBookmark: (contentType: ContentType, contentId: string) => ContentBookmark | null;
  isBookmarked: (contentType: ContentType, contentId: string) => boolean;
  isInTop50: (mediaType: string, itemId: string) => boolean;
  setStatus: (data: {
    contentType: ContentType;
    contentId: string;
    title: string;
    posterUrl?: string;
    externalRating?: number;
    genre?: string;
    releaseYear?: string;
    synopsis?: string;
    status: ContentStatus;
    userRating?: number;
    /** всего сезонов/эпизодов — нужен для прогресса на постерах */
    totalItems?: number;
  }) => void;
  removeBookmark: (contentType: ContentType, contentId: string) => void;
  updateRating: (id: string, rating: number) => void;
  toggleTop50: (mediaType: string, item: { id: string; title: string; posterUrl?: string }) => void;
  refresh: () => Promise<void>;
}

const BookmarkContext = createContext<BookmarkContextValue | undefined>(undefined);

function toCamel(row: any): ContentBookmark {
  return {
    id: row.id,
    userId: row.user_id,
    contentType: row.content_type,
    contentId: String(row.content_id),
    title: row.title,
    posterUrl: row.poster_url,
    status: row.status,
    userRating: row.user_rating ?? 0,
    externalRating: row.external_rating,
    progress: row.progress ?? 0,
    totalItems: row.total_items ?? 0,
    isFavorite: row.is_favorite ?? false,
    notes: row.notes ?? '',
    synopsis: row.synopsis,
    genre: row.genre,
    releaseYear: row.release_year,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Supabase can cap each response even when no limit is passed.
async function loadCollection(uid: string) {
  const page = (start: number) => supabase.from('content_bookmarks')
    .select('*', start === 0 ? { count: 'exact' } : {})
    .eq('user_id', uid)
    .order('updated_at', { ascending: false }).order('id')
    .range(start, start + 999);
  const first = await page(0);
  if (first.error) throw first.error;
  const rows = first.data;
  while (rows.length < (first.count ?? 0)) {
    const next = await page(rows.length);
    if (next.error) throw next.error;
    if (!next.data.length) break;
    rows.push(...next.data);
  }
  return rows.map(toCamel);
}

export function BookmarkProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<ContentBookmark[]>([]);
  const [top50, setTop50] = useState<Record<string, Map<string, Top50Item>>>({});
  const [loading, setLoading] = useState(true);

  const owner = useRef<string | null>(null);
  const loadAll = useCallback(async (uid: string, background = false) => {
    if (!background) setLoading(true);
    try {
      const [loaded, listsRes] = await Promise.all([
        loadCollection(uid),
        supabase.from('top_lists').select('id, media_type').eq('user_id', uid),
      ]);
      if (uid !== owner.current) return;
      setBookmarks(loaded);

      const map: Record<string, Map<string, Top50Item>> = {};
      const lists = listsRes.data || [];
      if (lists.length > 0) {
        const listIds = lists.map((l: any) => l.id);
        const itemsRes = await supabase
          .from('top_list_items')
          .select('id, top_list_id, item_id, title')
          .in('top_list_id', listIds);
        if (!itemsRes.error) {
          const listById = Object.fromEntries(lists.map((l: any) => [l.id, l.media_type]));
          for (const item of itemsRes.data || []) {
            const mt = listById[item.top_list_id];
            if (!mt) continue;
            if (!map[mt]) map[mt] = new Map();
            map[mt].set(String(item.item_id), { itemId: String(item.item_id), listId: item.top_list_id, title: item.title });
          }
        }
      }
      if (uid === owner.current) setTop50(map);
    } catch (e) {
      console.error('BookmarkContext load error:', e);
    } finally {
      if (uid === owner.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let previous: string | null | undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const uid = session?.user.id ?? null;
      if (uid === previous) return;
      previous = uid;
      owner.current = uid;
      setUserId(uid);
      setBookmarks([]);
      setTop50({});
      setLoading(!!uid);
      if (uid) {
        let restored = false;
        try {
          const cached = localStorage.getItem(`rx_public_bookmarks_${uid}`);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              restored = true;
              setBookmarks(parsed);
              setLoading(false);
            }
          }
        } catch {}
        void loadAll(uid, restored);
      }
    });
    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, [loadAll]);

  useEffect(() => {
    if (userId && bookmarks.length > 0) {
      try {
        localStorage.setItem(`rx_public_bookmarks_${userId}`, JSON.stringify(bookmarks));
      } catch {}
    }
  }, [userId, bookmarks]);

  const bookmarkIndex = useMemo(() => {
    const index = new Map<string, ContentBookmark>();
    for (const bookmark of bookmarks) {
      const key = bookmark.contentType + ":" + bookmark.contentId;
      if (!index.has(key)) index.set(key, bookmark);
    }
    return index;
  }, [bookmarks]);

  const getBookmark = useCallback(
    (contentType: ContentType, contentId: string) =>
      bookmarkIndex.get(contentType + ":" + contentId) ?? null,
    [bookmarkIndex]
  );

  const isBookmarked = useCallback(
    (contentType: ContentType, contentId: string) => !!getBookmark(contentType, contentId),
    [getBookmark]
  );

  const isInTop50 = useCallback(
    (mediaType: string, itemId: string) => !!top50[mediaType]?.has(String(itemId)),
    [top50]
  );

  const setStatus: BookmarkContextValue['setStatus'] = useCallback(
    (data) => {
      if (!userId) {
        toast.error('Требуется вход');
        return;
      }
      const now = new Date().toISOString();
      const existing = bookmarks.find(
        (b) => b.contentType === data.contentType && b.contentId === String(data.contentId)
      );
      const nextStatus: ContentStatus =
        data.userRating !== undefined && data.userRating > 0 && data.status !== 'favorite'
          ? 'watched'
          : data.status;

      // Optimistic instant update
      let optimisticRow: ContentBookmark;
      if (existing) {
        optimisticRow = {
          ...existing,
          status: nextStatus,
          isFavorite: nextStatus === 'favorite',
          userRating: data.userRating !== undefined ? data.userRating : existing.userRating,
          totalItems: data.totalItems && data.totalItems > 0 ? data.totalItems : existing.totalItems,
          updatedAt: now,
        };
        setBookmarks((prev) => prev.map((b) => (b.id === existing.id ? optimisticRow : b)));
      } else {
        optimisticRow = {
          id: `temp-${Date.now()}`,
          userId,
          contentType: data.contentType,
          contentId: String(data.contentId),
          title: data.title,
          posterUrl: data.posterUrl,
          status: nextStatus,
          userRating: data.userRating ?? 0,
          externalRating: data.externalRating,
          progress: 0,
          totalItems: data.totalItems ?? 0,
          isFavorite: nextStatus === 'favorite',
          synopsis: data.synopsis,
          genre: data.genre,
          releaseYear: data.releaseYear,
          createdAt: now,
          updatedAt: now,
        };
        setBookmarks((prev) => [optimisticRow, ...prev]);
      }

      // Background sync
      const sync = async () => {
        if (existing) {
          const updates: any = { status: nextStatus, is_favorite: nextStatus === 'favorite', updated_at: now };
          if (data.userRating !== undefined) updates.user_rating = data.userRating;
          if (data.totalItems && data.totalItems > 0) updates.total_items = data.totalItems;
          const { error } = await supabase.from('content_bookmarks').update(updates).eq('id', existing.id);
          if (error) throw error;
        } else {
          const insertData: Record<string, any> = {
            user_id: userId,
            content_type: data.contentType,
            content_id: String(data.contentId),
            title: data.title,
            status: nextStatus,
            is_favorite: nextStatus === 'favorite',
            user_rating: data.userRating ?? 0,
            progress: 0,
            total_items: data.totalItems ?? 0,
          };
          if (data.posterUrl) insertData.poster_url = data.posterUrl;
          if (data.externalRating != null) insertData.external_rating = data.externalRating;
          if (data.genre) insertData.genre = data.genre;
          if (data.releaseYear) insertData.release_year = data.releaseYear;
          if (data.synopsis) insertData.synopsis = data.synopsis;

          // Upsert-style guard against duplicates from race conditions
          const { data: rows, error } = await supabase
            .from('content_bookmarks')
            .upsert(insertData, { onConflict: 'user_id,content_id,content_type' })
            .select()
            .single();
          if (error) throw error;

          // Replace temp row with real DB row
          if (rows) {
            const real = toCamel(rows);
            setBookmarks((prev) => prev.map((b) => (b.id === optimisticRow.id ? real : b)));
          }
        }
      };

      sync().then(() => queryClient.invalidateQueries({ queryKey: ['title-average', data.contentType, String(data.contentId)] })).catch(async (err: any) => {
        console.error('Bookmark sync error:', err);
        // Revert on failure
        await loadAll(userId);
        toast.error('Не удалось сохранить закладку');
      });
    },
    [userId, bookmarks, loadAll]
  );

  const removeBookmark: BookmarkContextValue['removeBookmark'] = useCallback(
    (contentType, contentId) => {
      const existing = bookmarks.find(
        (b) => b.contentType === contentType && b.contentId === String(contentId)
      );
      if (!existing) return;
      const snapshot = bookmarks;
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      supabase
        .from('content_bookmarks')
        .delete()
        .eq('id', existing.id)
        .then(({ error }) => {
          if (error) {
            console.error('Bookmark delete error:', error);
            setBookmarks(snapshot);
            toast.error('Не удалось удалить закладку');
          } else {
            void queryClient.invalidateQueries({ queryKey: ['title-average', existing.contentType, existing.contentId] });
          }
        });
    },
    [bookmarks]
  );

  const updateRating: BookmarkContextValue['updateRating'] = useCallback(
    (id, rating) => {
      const existing = bookmarks.find((b) => b.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const nextStatus: ContentStatus =
        rating > 0 && existing.status !== 'favorite' ? 'watched' : existing.status;
      const snapshot = bookmarks;
      setBookmarks((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                userRating: rating,
                status: nextStatus,
                isFavorite: nextStatus === 'favorite',
                updatedAt: now,
              }
            : b
        )
      );
      supabase
        .from('content_bookmarks')
        .update({
          user_rating: rating,
          status: nextStatus,
          is_favorite: nextStatus === 'favorite',
          updated_at: now,
        })
        .eq('id', id)
        .then(({ error }) => {
          if (error) {
            console.error('Rating update error:', error);
            setBookmarks(snapshot);
            toast.error('Не удалось обновить оценку');
          } else {
            void queryClient.invalidateQueries({ queryKey: ['title-average', existing.contentType, existing.contentId] });
          }
        });
    },
    [bookmarks]
  );

  const pendingLists = useRef(new Set<string>());
  const toggleTop50: BookmarkContextValue['toggleTop50'] = useCallback(
    (mediaType, item) => {
      if (!userId) {
        toast.error('Требуется вход');
        return;
      }
      const lock = userId + ":" + mediaType;
      if (pendingLists.current.has(lock)) {
        toast.info("Предыдущее изменение ещё сохраняется");
        return;
      }
      const currentList = top50[mediaType];
      const existingItem = currentList?.get(String(item.id));

      if (!existingItem && (currentList?.size ?? 0) >= 50) {
        toast.error("В Топ-50 уже 50 позиций. Сначала уберите одну из них.");
        return;
      }
      pendingLists.current.add(lock);
      // Optimistic remove
      if (existingItem) {
        setTop50((prev) => {
          const copy = { ...prev };
          const m = new Map(copy[mediaType]);
          m.delete(String(item.id));
          copy[mediaType] = m;
          return copy;
        });
        supabase
          .from('top_list_items')
          .delete()
          .eq('top_list_id', existingItem.listId)
          .eq('item_id', String(item.id))
          .then(({ error }) => {
            pendingLists.current.delete(lock);
            if (owner.current !== userId) return;
            if (error) {
              console.error('Top50 remove error:', error);
              toast.error('Не удалось убрать из Топ-50');
              loadAll(userId);
            } else {
              toast.success('Убрано из Топ-50');
            }
          });
        return;
      }

      // Optimistic add — find or create list first in memory
      const ensureAndAdd = async () => {
        let listId: string | undefined;
        const knownLists = Object.entries(top50)
          .filter(([mt]) => mt === mediaType)
          .flatMap(([, m]) => Array.from(m.values()));
        listId = knownLists[0]?.listId;

        if (!listId) {
          const { data: found, error: lookupError } = await supabase
            .from('top_lists')
            .select('id')
            .eq('user_id', userId)
            .eq('media_type', mediaType)
            .order('created_at').limit(1).maybeSingle();
          if (lookupError) throw lookupError;
          listId = found?.id;
          if (!listId) {
            const titles: Record<string, string> = {
              movie: 'Top 50 Movies',
              game: 'Top 50 Games',
              anime: 'Top 50 Anime',
              series: 'Top 50 Series',
            };
            const { data: created, error: createErr } = await supabase
              .from('top_lists')
              .insert({ user_id: userId, title: titles[mediaType] || 'Top 50', media_type: mediaType })
              .select('id')
              .single();
            if (createErr) throw createErr;
            listId = created!.id;
          }
        }

        const { data: rows, error: rankError } = await supabase
          .from('top_list_items').select('rank,item_id').eq('top_list_id', listId);
        if (rankError) throw rankError;
        if (rows.some(row => String(row.item_id) === String(item.id)) || rows.length >= 50) {
          await loadAll(userId, true);
          return false;
        }
        const ranks = new Set<number>(rows.map(row => Number(row.rank)));
        let nextRank = Math.max(0, ...ranks) + 1;
        if (nextRank > 50) {
          nextRank = 1;
          while (ranks.has(nextRank)) nextRank++;
        }

        const { data: inserted, error } = await supabase
          .from('top_list_items')
          .insert({
            top_list_id: listId,
            item_id: String(item.id),
            rank: nextRank,
            title: item.title,
            poster_url: item.posterUrl,
          })
          .select()
          .single();
        if (error) throw error;
        if (owner.current !== userId) return false;

        setTop50((prev) => {
          const copy = { ...prev };
          const m = new Map(copy[mediaType] || []);
          m.set(String(item.id), { itemId: String(item.id), listId: listId!, title: item.title });
          copy[mediaType] = m;
          return copy;
        });
        return !!inserted;
      };

      // Optimistic UI immediately
      setTop50((prev) => {
        const copy = { ...prev };
        const m = new Map(copy[mediaType] || []);
        m.set(String(item.id), { itemId: String(item.id), listId: 'pending', title: item.title });
        copy[mediaType] = m;
        return copy;
      });

      ensureAndAdd()
        .then(added => {
          if (owner.current === userId) {
            if (added) toast.success('Добавлено в Топ-50');
            else toast.info("Проверьте обновлённый список Топ-50");
          }
        })
        .catch((err) => {
          if (owner.current !== userId) return;
          console.error('Top50 add error:', err);
          setTop50((prev) => {
            const copy = { ...prev };
            const m = new Map(copy[mediaType] || []);
            m.delete(String(item.id));
            copy[mediaType] = m;
            return copy;
          });
          toast.error('Не удалось добавить в Топ-50');
        }).finally(() => pendingLists.current.delete(lock));
    },
    [userId, top50, loadAll]
  );

  // Never overwrite a rating or progress if a different tab already saved the title.
  const addNewBookmarks = useCallback(async (items: QuickBookmark[]) => {
    if (!userId) throw Error('Login required');
    const {data,error} = await supabase.from('content_bookmarks')
      .upsert(items.map(item=>({...item,user_id:userId,progress:0,total_items:0,is_favorite:false,user_rating:0})),
        {onConflict:'user_id,content_id,content_type',ignoreDuplicates:true}).select();
    if (error) throw error;
    const added = (data??[]).map(toCamel);
    const ids = new Set(added.map(b=>b.id));
    setBookmarks(prev=>[...added,...prev.filter(b=>!ids.has(b.id))]);
    return added;
  },[userId]);

  const undoNewBookmark = useCallback(async (row:ContentBookmark) => {
    if (!userId || userId!==row.userId) throw Error('Account changed');
    const {error} = await supabase.from('content_bookmarks').delete()
      .eq('user_id',userId).eq('id',row.id).eq('status',row.status)
      .eq('updated_at',row.updatedAt).select('id').single();
    if (error) throw error;
    setBookmarks(prev=>prev.filter(b=>b.id!==row.id));
  },[userId]);

  const refresh = useCallback(async () => {
    if (userId) await loadAll(userId);
  }, [userId, loadAll]);

  const value = useMemo(
    () => ({
      userId,
      bookmarks,
      loading,
      getBookmark,
      isBookmarked,
      isInTop50,
      setStatus,
      removeBookmark,
      updateRating,
      toggleTop50,
      addNewBookmarks, undoNewBookmark, refresh,
    }),
    [userId, bookmarks, loading, getBookmark, isBookmarked, isInTop50, setStatus, removeBookmark, updateRating, toggleTop50, addNewBookmarks, undoNewBookmark, refresh]
  );

  return <BookmarkContext.Provider value={value}>{children}</BookmarkContext.Provider>;
}

export function useBookmarks() {
  const ctx = useContext(BookmarkContext);
  if (!ctx) throw new Error('useBookmarks must be used within BookmarkProvider');
  return ctx;
}
