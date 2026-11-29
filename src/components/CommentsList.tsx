import { useState, useEffect, useCallback } from "react";
import supabase from "@/utils/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { ru } from "date-fns/locale";
import { MessageSquare, Send, Trash2, User } from "lucide-react";
import { toast } from "sonner";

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
  profiles: CommentProfile | null;
}

interface CommentsListProps {
  /** Positive TMDB movie ID, or negative episode ID for individual episode comments */
  movieId: number;
  title?: string;
  placeholder?: string;
  className?: string;
}

const CommentsList = ({
  movieId,
  title = "Комментарии",
  placeholder = "Поделитесь впечатлениями...",
  className = "",
}: CommentsListProps) => {
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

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
    if (!movieId) return;
    try {
      setLoading(true);
      const { data: rows, error } = await supabase
        .from('comments')
        .select('id, user_id, movie_id, content, created_at')
        .eq('movie_id', movieId)
        .order('created_at', { ascending: false });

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

      setComments(
        commentRows.map((row) => ({
          ...row,
          profiles: profileMap.get(row.user_id) || null,
        }))
      );
    } catch (error) {
      console.error('Error loading comments:', error);
      toast.error('Не удалось загрузить комментарии');
    } finally {
      setLoading(false);
    }
  }, [movieId]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      toast.error('Войдите в аккаунт, чтобы оставить комментарий');
      return;
    }

    try {
      setSubmitting(true);
      const { error } = await supabase
        .from('comments')
        .insert({
          user_id: user.id,
          movie_id: movieId,
          content: newComment.trim(),
        });

      if (error) throw error;
      setNewComment("");
      toast.success('Комментарий добавлен');
      fetchComments();
    } catch (error: any) {
      toast.error(error?.message || 'Ошибка при отправке комментария');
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
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось удалить комментарий');
    }
  };

  return (
    <Card className={`border-white/10 bg-black/40 backdrop-blur-md ${className}`}>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between gap-2 text-lg sm:text-xl">
          <span className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-amber-400" />
            <span>{title}</span>
          </span>
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {comments.length}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {currentUserId ? (
          <form onSubmit={handleSubmit} className="space-y-3">
            <Textarea
              placeholder={placeholder}
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              rows={3}
              className="bg-white/[0.04] border-white/10 focus-visible:ring-amber-400/50 resize-none"
              disabled={submitting}
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={submitting || !newComment.trim()}
                className="rounded-full px-5 gap-2 bg-white text-black hover:bg-white/90 font-semibold"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Отправка...' : 'Отправить'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3.5 text-sm">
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
              <div key={i} className="flex gap-3 p-3 rounded-xl bg-white/[0.03]">
                <div className="w-10 h-10 rounded-full bg-muted animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-muted animate-pulse rounded w-1/4" />
                  <div className="h-3 bg-muted animate-pulse rounded w-full" />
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
              const profileTo = comment.profiles?.username
                ? `/${comment.profiles.username}`
                : handle
                ? `/profile/${handle}`
                : '#';
              const displayName =
                comment.profiles?.display_name || comment.profiles?.username || 'Пользователь';
              const isOwn = currentUserId === comment.user_id;

              return (
                <div
                  key={comment.id}
                  className="group flex gap-3 p-3.5 rounded-xl border border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06] transition-colors"
                >
                  <Link
                    to={profileTo}
                    title={`Открыть профиль ${displayName}`}
                    className="shrink-0"
                  >
                    <Avatar className="w-10 h-10 ring-1 ring-white/15 group-hover:ring-amber-400/70 transition-all">
                      <AvatarImage src={comment.profiles?.avatar_url || undefined} />
                      <AvatarFallback className="bg-white/10 text-white font-semibold">
                        {displayName[0]?.toUpperCase() || 'П'}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mb-1">
                      <Link
                        to={profileTo}
                        className="inline-flex items-center gap-1.5 font-semibold text-sm text-white hover:text-amber-300 transition-colors"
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
                            className="inline-flex items-center gap-0.5 hover:text-white transition-colors"
                          >
                            <User className="w-3 h-3" />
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
                            title="Удалить комментарий"
                            className="p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-foreground/90 whitespace-pre-wrap break-words leading-relaxed">
                      {comment.content}
                    </p>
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
