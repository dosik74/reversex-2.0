import { useState, useEffect, useCallback, useRef } from "react";
import supabase from "@/utils/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { ru } from "date-fns/locale";
import { toast } from "sonner";
import { Clock3, ThumbsUp } from "lucide-react";
import { extractMentions, formatCount, formatTimestamp, parseTimecodeToSeconds } from "@/services/contentSocial";

interface CommentProfile {
  id: string;
  username: string | null;
  display_name?: string | null;
  avatar_url: string | null;
}

interface Comment {
  id: string;
  content: string;
  created_at: string;
  user_id: string;
  movie_id: number;
  seconds?: number | null;
  profiles: CommentProfile | null;
}

interface CommentsListProps {
  /** Positive TMDB movie ID, or negative episode ID for individual episode comments */
  movieId?: number;
  /** Universal storage key in comments.movie_id (TEXT): "series:123", "game:456".
   *  Takes precedence over movieId when provided. */
  targetKey?: string;
  title?: string;
  placeholder?: string;
  className?: string;
  /** Current playback position in seconds (watch page). Enables the timecode button. */
  getCurrentSeconds?: () => number | null;
  /** Seek the player when a timecode badge is clicked. */
  onSeekTo?: (seconds: number) => void;
}

const profilePath = (profile: CommentProfile | null | undefined, userId: string) =>
  profile?.username ? `/${profile.username}` : `/profile/${profile?.id || userId}`;

/** Renders comment text with @username mentions linked to profiles. */
function CommentText({ content }: { content: string }) {
  const parts = content.split(/(@[\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu).filter(Boolean);
  return (
    <p className="text-sm text-foreground/90 whitespace-pre-wrap break-words leading-relaxed">
      {parts.map((part, index) =>
        part.startsWith("@") ? (
          <Link
            key={index}
            to={`/${part.slice(1)}`}
            className="font-semibold text-cyan-300 hover:text-cyan-200 hover:underline"
          >
            {part}
          </Link>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </p>
  );
}

const CommentsList = ({
  movieId,
  targetKey,
  title = "Комментарии",
  placeholder = "Поделитесь впечатлениями...",
  className = "",
  getCurrentSeconds,
  onSeekTo,
}: CommentsListProps) => {
  const storageId = targetKey ?? (movieId != null ? String(movieId) : '');
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [commentLikes, setCommentLikes] = useState<Record<string, { count: number; mine: boolean }>>({});
  const [suggestions, setSuggestions] = useState<CommentProfile[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mentionRangeRef = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setCurrentUserId(data.user?.id || null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setCurrentUserId(session?.user?.id || null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const fetchComments = useCallback(async () => {
    if (!storageId) return;
    try {
      setLoading(true);
      // `seconds` exists after migration 202612300001; fall back gracefully before it.
      let query = await supabase
        .from('comments')
        .select('id, user_id, movie_id, content, created_at, seconds')
        .eq('movie_id', storageId)
        .order('created_at', { ascending: false });
      if (query.error) {
        query = await supabase
          .from('comments')
          .select('id, user_id, movie_id, content, created_at')
          .eq('movie_id', storageId)
          .order('created_at', { ascending: false });
      }
      const { data: rows, error } = query;
      if (error) throw error;

      const commentRows = rows || [];
      const userIds = Array.from(new Set(commentRows.map((c) => c.user_id).filter(Boolean)));

      const profileMap = new Map<string, CommentProfile>();
      if (userIds.length > 0) {
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url')
          .in('id', userIds);

        for (const p of profilesData || []) {
          profileMap.set(p.id, p);
        }
      }

      const mapped = commentRows.map((row) => ({
        ...row,
        seconds: (row as { seconds?: number | null }).seconds ?? null,
        profiles: profileMap.get(row.user_id) || null,
      }));
      setComments(mapped);

      // Comment likes (table appears with the same migration; empty on error).
      if (mapped.length > 0) {
        const { data: likesData, error: likesError } = await supabase
          .from('comment_likes')
          .select('comment_id, user_id')
          .in('comment_id', mapped.map((c) => c.id));
        if (!likesError && likesData) {
          const next: Record<string, { count: number; mine: boolean }> = {};
          for (const like of likesData) {
            const entry = next[like.comment_id] || { count: 0, mine: false };
            entry.count += 1;
            if (currentUserId && like.user_id === currentUserId) entry.mine = true;
            next[like.comment_id] = entry;
          }
          setCommentLikes(next);
        }
      }
    } catch (error) {
      console.error('Error loading comments:', error);
      toast.error('Не удалось загрузить комментарии');
    } finally {
      setLoading(false);
    }
  }, [storageId, currentUserId]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  /** Notify mentioned users (best effort; needs the mentions insert policy). */
  const notifyMentions = async (text: string, authorId: string) => {
    const names = extractMentions(text).filter((name) => name.length >= 2);
    if (names.length === 0) return;
    try {
      const { data: profilesData } = await supabase
        .from('profiles')
        .select('id, username')
        .in('username', names);
      const targets = (profilesData || []).filter((p) => p.id !== authorId);
      if (targets.length === 0) return;
      // Two notifications schemas exist across environments:
      // related_user_id/content/read and actor_id/data/is_read (see
      // NotificationsPanel). Try the first, fall back to the second.
      const primary = targets.map((p) => ({
        user_id: p.id,
        type: 'mention',
        content: text.slice(0, 280),
        related_user_id: authorId,
        related_item_id: storageId,
      }));
      const { error } = await supabase.from('notifications').insert(primary);
      if (error) {
        const fallback = targets.map((p) => ({
          user_id: p.id,
          type: 'mention',
          actor_id: authorId,
          data: { content: text.slice(0, 280), movie_id: storageId },
          is_read: false,
        }));
        await supabase.from('notifications').insert(fallback);
      }
    } catch {
      // notifications are best-effort
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newComment.trim();
    if (!text) return;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      toast.error('Войдите в аккаунт, чтобы оставить комментарий');
      return;
    }

    try {
      setSubmitting(true);
      const seconds = parseTimecodeToSeconds(text);
      const payload: Record<string, unknown> = {
        user_id: user.id,
        movie_id: storageId,
        content: text,
      };
      if (seconds !== null) payload.seconds = seconds;
      let { error } = await supabase.from('comments').insert(payload);
      if (error && seconds !== null) {
        // `seconds` column may not exist yet (migration pending): retry plain.
        ({ error } = await supabase.from('comments').insert({
          user_id: user.id,
          movie_id: storageId,
          content: text,
        }));
      }
      if (error) throw error;
      setNewComment("");
      setSuggestions([]);
      toast.success('Комментарий добавлен');
      void notifyMentions(text, user.id);
      fetchComments();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Ошибка при отправке комментария');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      const { error } = await supabase
        .from('comments')
        .delete()
        .eq('id', commentId);

      if (error) throw error;
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      toast.success('Комментарий удалён');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось удалить комментарий');
    }
  };

  const toggleCommentLike = async (commentId: string) => {
    if (!currentUserId) {
      toast.error('Войдите в аккаунт, чтобы поставить лайк');
      return;
    }
    const current = commentLikes[commentId] || { count: 0, mine: false };
    const optimistic = { count: Math.max(0, current.count + (current.mine ? -1 : 1)), mine: !current.mine };
    setCommentLikes((prev) => ({ ...prev, [commentId]: optimistic }));
    const request = current.mine
      ? supabase.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', currentUserId)
      : supabase.from('comment_likes').insert({ comment_id: commentId, user_id: currentUserId });
    const { error } = await request;
    if (error) {
      setCommentLikes((prev) => ({ ...prev, [commentId]: current }));
      toast.error('Не удалось поставить лайк');
    }
  };

  const insertAtCaret = (insertText: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? newComment.length;
    const end = textarea?.selectionEnd ?? newComment.length;
    const next = newComment.slice(0, start) + insertText + newComment.slice(end);
    setNewComment(next);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      const pos = start + insertText.length;
      textareaRef.current?.setSelectionRange(pos, pos);
    });
  };

  const insertTimestamp = () => {
    const seconds = getCurrentSeconds?.();
    if (seconds === null || seconds === undefined) {
      toast.info('Плеер ещё не загрузился — таймкод подставится автоматически, когда начнётся воспроизведение');
      return;
    }
    insertAtCaret(`${formatTimestamp(seconds)} `);
  };

  const handleTextareaChange = async (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setNewComment(value);
    const caret = e.target.selectionStart ?? value.length;
    const match = /@([\p{L}\p{N}_.-]*)$/u.exec(value.slice(0, caret));
    const mentionStart = match ? caret - match[0].length : -1;
    const atWordStart = mentionStart <= 0 || /\s/.test(value[mentionStart - 1]);
    if (!match || !atWordStart) {
      setSuggestions([]);
      mentionRangeRef.current = null;
      return;
    }
    const query = match[1];
    mentionRangeRef.current = { start: caret - match[0].length, end: caret };
    if (query.length < 1) {
      setSuggestions([]);
      return;
    }
    const { data } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .ilike('username', `%${query}%`)
      .limit(6);
    setSuggestions(((data || []) as CommentProfile[]).filter((p) => p.username));
  };

  const pickSuggestion = (profile: CommentProfile) => {
    const range = mentionRangeRef.current;
    if (!range || !profile.username) return;
    const next = newComment.slice(0, range.start) + `@${profile.username} ` + newComment.slice(range.end);
    setNewComment(next);
    setSuggestions([]);
    mentionRangeRef.current = null;
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  return (
    <Card className={`border-white/[0.08] bg-black ${className}`}>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="font-monplesir text-2xl sm:text-3xl font-normal tracking-wide text-white">
            {title}
          </span>
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {comments.length}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {currentUserId ? (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="relative">
              <Textarea
                ref={textareaRef}
                placeholder={placeholder}
                value={newComment}
                onChange={(e) => void handleTextareaChange(e)}
                rows={3}
                className="bg-[#050507] border-white/[0.08] focus-visible:ring-white/30 resize-none text-white placeholder:text-zinc-500"
                disabled={submitting}
              />
              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/[0.12] bg-[#0b0b0f] shadow-2xl">
                  {suggestions.map((profile) => (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => pickSuggestion(profile)}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-white/[0.06] transition-colors"
                    >
                      <Avatar className="h-8 w-8 shrink-0">
                        <AvatarImage src={profile.avatar_url || undefined} />
                        <AvatarFallback className="bg-zinc-900 text-white text-xs font-semibold">
                          {(profile.display_name || profile.username || 'П')[0]?.toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-white">
                          {profile.display_name || profile.username}
                        </span>
                        <span className="block truncate text-xs text-zinc-400">@{profile.username}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {getCurrentSeconds && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={insertTimestamp}
                    className="rounded-full border-white/[0.12] bg-transparent text-zinc-200 hover:bg-white/[0.08]"
                    title="Вставить текущую позицию плеера как таймкод"
                  >
                    <Clock3 size={14} className="mr-1.5" />
                    Таймкод
                  </Button>
                )}
                <span className="hidden sm:inline text-[11px] text-zinc-500">
                  Таймкод вида 12:34 и упоминания @ник — кликабельны
                </span>
              </div>
              <Button
                type="submit"
                disabled={submitting || !newComment.trim()}
                className="rounded-full px-5 bg-white text-black hover:bg-white/90 font-semibold"
              >
                {submitting ? 'Отправка...' : 'Отправить'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#050507] px-4 py-3.5 text-sm">
            <span className="text-muted-foreground">
              Войдите в аккаунт, чтобы написать комментарий
            </span>
            <Link to="/auth">
              <Button size="sm" variant="secondary" className="rounded-full px-4">
                Войти
              </Button>
            </Link>
          </div>
        )}

        <div className="space-y-3">
          {loading ? (
            [...Array(3)].map((_, i) => (
              <div key={i} className="flex gap-3 p-3 rounded-xl bg-[#050507]">
                <div className="w-10 h-10 rounded-full bg-zinc-900 animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-zinc-900 animate-pulse rounded w-1/4" />
                  <div className="h-3 bg-zinc-900 animate-pulse rounded w-full" />
                </div>
              </div>
            ))
          ) : comments.length === 0 ? (
            <p className="text-center text-muted-foreground py-8 text-sm">
              Пока нет комментариев. Будьте первым!
            </p>
          ) : (
            comments.map((comment) => {
              const handle = comment.profiles?.username || comment.profiles?.id || comment.user_id;
              const profileTo = profilePath(comment.profiles, comment.user_id);
              const displayName =
                comment.profiles?.display_name || comment.profiles?.username || 'Пользователь';
              const isOwn = currentUserId === comment.user_id;
              const like = commentLikes[comment.id] || { count: 0, mine: false };
              const badgeSeconds =
                comment.seconds ?? parseTimecodeToSeconds(comment.content);

              return (
                <div
                  key={comment.id}
                  className="group flex gap-3 p-3.5 rounded-xl border border-white/[0.06] bg-[#050507] hover:bg-[#0b0b0f] transition-colors"
                >
                  <Link
                    to={profileTo}
                    title={`Открыть профиль ${displayName}`}
                    className="shrink-0"
                  >
                    <Avatar className="w-10 h-10 ring-1 ring-white/15 group-hover:ring-white/60 transition-all">
                      <AvatarImage src={comment.profiles?.avatar_url || undefined} />
                      <AvatarFallback className="bg-zinc-900 text-white font-semibold">
                        {displayName[0]?.toUpperCase() || 'П'}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mb-1">
                      <Link
                        to={profileTo}
                        className="inline-flex items-center gap-1.5 font-semibold text-sm text-white hover:underline transition-colors"
                      >
                        <span>{displayName}</span>
                        {comment.profiles?.username && (
                          <span className="text-xs font-normal text-zinc-400">
                            @{comment.profiles.username}
                          </span>
                        )}
                      </Link>
                      {handle && (
                        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Link
                            to={profileTo}
                            className="hover:text-white transition-colors"
                          >
                            Профиль
                          </Link>
                          <span>·</span>
                          <Link
                            to={`/bookmarks/${handle}`}
                            className="hover:text-emerald-400 transition-colors"
                          >
                            Закладки
                          </Link>
                          <span>·</span>
                          <Link
                            to={`/rated/${handle}`}
                            className="hover:text-amber-400 transition-colors"
                          >
                            Оценки
                          </Link>
                        </div>
                      )}
                      <div className="ml-auto flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(comment.created_at), {
                            addSuffix: true,
                            locale: ru,
                          })}
                        </span>
                        {isOwn && (
                          <button
                            type="button"
                            onClick={() => handleDelete(comment.id)}
                            className="text-xs text-zinc-500 hover:text-red-400 transition-colors"
                          >
                            Удалить
                          </button>
                        )}
                      </div>
                    </div>
                    {badgeSeconds !== null && badgeSeconds !== undefined && (
                      <button
                        type="button"
                        onClick={() => onSeekTo?.(badgeSeconds as number)}
                        className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-cyan-400/10 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-cyan-300 hover:bg-cyan-400/20 transition-colors"
                        title="Перемотать плеер на таймкод"
                      >
                        <Clock3 size={11} />
                        {formatTimestamp(badgeSeconds as number)}
                      </button>
                    )}
                    <CommentText content={comment.content} />
                    <div className="mt-2 flex items-center gap-3">
                      <button
                        type="button"
                        aria-pressed={like.mine}
                        onClick={() => void toggleCommentLike(comment.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-all active:scale-95 ${
                          like.mine
                            ? 'bg-white text-black'
                            : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                        }`}
                      >
                        <ThumbsUp size={13} className={like.mine ? 'fill-black' : ''} />
                        {like.count > 0 && <span className="tabular-nums">{formatCount(like.count)}</span>}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default CommentsList;
