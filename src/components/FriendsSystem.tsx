// src/components/FriendsSystem.tsx
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import supabase from "@/utils/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Check, X, MessageSquare, Search, UserPlus, Share2, Bookmark, Gauge, Trophy } from "lucide-react";

interface ProfileMini {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
}

interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: string;
  created_at: string;
  user?: ProfileMini;
  friend?: ProfileMini;
}

interface FriendsSystemProps {
  userId: string;
  currentUserId: string | null;
  onMessage?: (friend: ProfileMini) => void;
}

const FriendsSystem = ({ userId, currentUserId, onMessage }: FriendsSystemProps) => {
  const [friends, setFriends] = useState<ProfileMini[]>([]);
  const [incoming, setIncoming] = useState<FriendshipRow[]>([]);
  const [outgoing, setOutgoing] = useState<FriendshipRow[]>([]);
  const [searchResults, setSearchResults] = useState<ProfileMini[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);

  const fetchFriends = useCallback(async () => {
    setLoading(true);
    try {
      const { data: acceptedData, error: acceptedErr } = await supabase
        .from("friendships")
        .select("id,requester_id,addressee_id,status,created_at")
        .eq("status", "accepted")
        .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

      if (acceptedErr) throw acceptedErr;

      // Get friend IDs
      const friendIds = (acceptedData || []).map((row: any) => {
        return row.requester_id === userId ? row.addressee_id : row.requester_id;
      });

      if (friendIds.length > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id,username,display_name,avatar_url")
          .in("id", friendIds);

        setFriends(profilesData || []);
      } else {
        setFriends([]);
      }

      // incoming
      const { data: incomingData, error: incomingErr } = await supabase
        .from("friendships")
        .select("id,requester_id,addressee_id,status,created_at")
        .eq("status", "pending")
        .eq("addressee_id", userId);

      if (incomingErr) throw incomingErr;

      const incomingIds = (incomingData || []).map((r: any) => r.requester_id);
      if (incomingIds.length > 0) {
        const { data: incomingProfiles } = await supabase
          .from("profiles")
          .select("id,username,display_name,avatar_url")
          .in("id", incomingIds);

        const mappedIncoming = (incomingData || []).map((row: any) => ({
          ...row,
          user: (incomingProfiles || []).find((p: any) => p.id === row.requester_id),
        }));
        setIncoming(mappedIncoming);
      } else {
        setIncoming([]);
      }

      // outgoing
      const { data: outgoingData, error: outgoingErr } = await supabase
        .from("friendships")
        .select("id,requester_id,addressee_id,status,created_at")
        .eq("status", "pending")
        .eq("requester_id", userId);

      if (outgoingErr) throw outgoingErr;

      const outgoingIds = (outgoingData || []).map((r: any) => r.addressee_id);
      if (outgoingIds.length > 0) {
        const { data: outgoingProfiles } = await supabase
          .from("profiles")
          .select("id,username,display_name,avatar_url")
          .in("id", outgoingIds);

        const mappedOutgoing = (outgoingData || []).map((row: any) => ({
          ...row,
          friend: (outgoingProfiles || []).find((p: any) => p.id === row.addressee_id),
        }));
        setOutgoing(mappedOutgoing);
      } else {
        setOutgoing([]);
      }
    } catch (err) {
      console.error("FriendsSystem fetch error:", err);
      toast.error("Ошибка загрузки друзей");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchFriends();

    if (!userId) return;
    const channel = supabase
      .channel(`friends_system_profile_${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friendships" },
        (payload) => {
          const row: any = (payload as any).new || (payload as any).old;
          if (!row) return;
          if (row.requester_id === userId || row.addressee_id === userId) {
            fetchFriends();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, fetchFriends]);

  // Обновляем список сразу после принятия/отклонения заявки из уведомлений
  useEffect(() => {
    const onChange = () => fetchFriends();
    window.addEventListener('rx:friendship-changed', onChange);
    return () => window.removeEventListener('rx:friendship-changed', onChange);
  }, [fetchFriends]);

  const handleSearch = async () => {
    if (!searchQuery.trim() || !currentUserId) return;
    setSearching(true);
    try {
      // Проверяем, является ли запрос UUID (ID пользователя)
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchQuery);
      
      let data, error;
      
      if (isUUID) {
        // Если это UUID, ищем по ID
        const result = await supabase
          .from("profiles")
          .select("id,username,display_name,avatar_url")
          .eq("id", searchQuery)
          .neq("id", currentUserId)
          .limit(1);
        data = result.data;
        error = result.error;
      } else {
        // Иначе ищем по username
        const result = await supabase
          .from("profiles")
          .select("id,username,display_name,avatar_url")
          .or(`username.ilike.%${searchQuery}%,display_name.ilike.%${searchQuery}%`)
          .neq("id", currentUserId)
          .limit(10);
        data = result.data;
        error = result.error;
      }

      if (error) throw error;
      setSearchResults(data || []);
      if ((data || []).length === 0) {
        toast("Пользователи не найдены");
      }
    } catch (err) {
      console.error(err);
      toast.error("Ошибка поиска");
    } finally {
      setSearching(false);
    }
  };

  const handleAddFriend = async (friendId: string) => {
    if (!currentUserId) return toast.error("Нужно войти в аккаунт");
    try {
      const { data: existing } = await supabase
        .from("friendships")
        .select("id,status")
        .or(`and(requester_id.eq.${currentUserId},addressee_id.eq.${friendId}),and(requester_id.eq.${friendId},addressee_id.eq.${currentUserId})`)
        .maybeSingle();

      if (existing) {
        toast("Запрос уже отправлен или вы уже друзья");
        return;
      }

      const { data: created, error } = await supabase.from("friendships").insert({
        requester_id: currentUserId,
        addressee_id: friendId,
        status: "pending",
      }).select("id").single();

      if (error) throw error;
      // Уведомление в колокольчик (живая схема: actor_id + data)
      await supabase.from("notifications").insert({
        user_id: friendId,
        actor_id: currentUserId,
        type: "friend_request",
        data: { friendship_id: created?.id },
      });
      toast.success("Запрос отправлен");
      fetchFriends();
    } catch (err) {
      console.error(err);
      toast.error("Ошибка отправки запроса");
    }
  };

  const handleAccept = async (id: string) => {
    if (!currentUserId) return toast.error("Нужно войти в аккаунт");
    try {
      const { error } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", id);
      if (error) throw error;
      toast.success("Запрос принят");
      fetchFriends();
    } catch (e) {
      console.error(e);
      toast.error("Ошибка при принятии запроса");
    }
  };

  const handleReject = async (id: string) => {
    if (!currentUserId) return toast.error("Нужно войти в аккаунт");
    try {
      const { error } = await supabase.from("friendships").delete().eq("id", id);
      if (error) throw error;
      toast.success("Запрос отклонен");
      fetchFriends();
    } catch (e) {
      console.error(e);
      toast.error("Ошибка при отклонении запроса");
    }
  };

  const handleCancel = async (id: string) => {
    if (!currentUserId) return toast.error("Нужно войти в аккаунт");
    try {
      const { error } = await supabase.from("friendships").delete().eq("id", id);
      if (error) throw error;
      toast.success("Запрос отменен");
      fetchFriends();
    } catch (e) {
      console.error(e);
      toast.error("Ошибка при отмене запроса");
    }
  };

  const handleCopyProfileLink = (userId: string, username: string) => {
    const link = `${window.location.origin}/profile/${userId}`;
    navigator.clipboard.writeText(link);
    toast.success(`Ссылка на профиль @${username} скопирована!`);
  };

  const renderFriendRow = (friend: ProfileMini) => {
    const handle = friend.username || friend.id;
    const profileTo = friend.username ? `/${friend.username}` : `/profile/${friend.id}`;
    return (
      <div
        key={friend.id}
        className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors"
      >
        <Link to={profileTo} className="flex items-center gap-3 flex-1 min-w-0">
          <Avatar className="w-12 h-12 shrink-0">
            <AvatarImage src={friend.avatar_url || undefined} />
            <AvatarFallback>{(friend.username?.[0] ?? "U").toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="font-medium hover:underline cursor-pointer truncate">{friend.display_name || friend.username}</p>
            <p className="text-xs text-muted-foreground truncate">@{friend.username}</p>
          </div>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline" className="gap-1.5 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10">
            <Link to={`/bookmarks/${handle}`}>
              <Bookmark className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Закладки</span>
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="gap-1.5 text-amber-400 border-amber-500/30 hover:bg-amber-500/10">
            <Link to={`/rated/${handle}`}>
              <Gauge className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Оценки</span>
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="gap-1.5 text-purple-400 border-purple-500/30 hover:bg-purple-500/10">
            <Link to={`/top50/${handle}`}>
              <Trophy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Топ 50</span>
            </Link>
          </Button>
          {currentUserId && (
            <>
              <Button size="sm" variant="outline" onClick={() => onMessage?.(friend)}>
                <MessageSquare className="w-4 h-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleCopyProfileLink(friend.id, friend.username)}
              >
                <Share2 className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderIncomingRow = (row: FriendshipRow) => {
    const other = row.user ?? null;
    if (!other) return null;
    return (
      <div
        key={row.id}
        className="flex items-center justify-between p-4 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors"
      >
        <Link to={`/profile/${other.id}`} className="flex items-center gap-3 flex-1">
          <Avatar className="w-12 h-12">
            <AvatarImage src={other.avatar_url || undefined} />
            <AvatarFallback>{(other.username?.[0] ?? "U").toUpperCase()}</AvatarFallback>
          </Avatar>
          <div>
            <p className="font-medium hover:underline cursor-pointer">{other.display_name || other.username}</p>
            <p className="text-xs text-muted-foreground">@{other.username}</p>
          </div>
        </Link>

        <div className="flex gap-2">
          {currentUserId === userId && (
            <>
              <Button size="sm" onClick={() => handleAccept(row.id)}>
                <Check className="w-4 h-4" />
              </Button>
              <Button size="sm" variant="destructive" onClick={() => handleReject(row.id)}>
                <X className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderOutgoingRow = (row: FriendshipRow) => {
    const other = row.friend ?? null;
    if (!other) return null;
    return (
      <div
        key={row.id}
        className="flex items-center justify-between p-4 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors"
      >
        <Link to={`/profile/${other.id}`} className="flex items-center gap-3 flex-1">
          <Avatar className="w-12 h-12">
            <AvatarImage src={other.avatar_url || undefined} />
            <AvatarFallback>{(other.username?.[0] ?? "U").toUpperCase()}</AvatarFallback>
          </Avatar>
          <div>
            <p className="font-medium hover:underline cursor-pointer">{other.display_name || other.username}</p>
            <p className="text-xs text-muted-foreground">@{other.username}</p>
          </div>
        </Link>

        <div className="flex gap-2">
          {currentUserId === userId && (
            <Button size="sm" variant="outline" onClick={() => handleCancel(row.id)}>
              <X className="w-4 h-4 mr-1" />
              Отменить
            </Button>
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <Card className="card-glow">
        <CardContent className="pt-6">
          <p className="text-muted-foreground">Загрузка...</p>
        </CardContent>
      </Card>
    );
  }

  const showRequests = currentUserId === userId;

  return (
    <div className="space-y-6">
      {/* Кнопка поделиться своим профилем */}
      {currentUserId === userId && (
        <Card className="card-glow">
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">🔗 Ваша ссылка профиля</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Поделитесь ссылкой, чтобы другие могли вас найти
                </p>
              </div>
              <Button
                className="w-full sm:w-auto shrink-0"
                onClick={() => {
                  const link = `${window.location.origin}/profile/${userId}`;
                  navigator.clipboard.writeText(link);
                  toast.success("Ссылка скопирована!");
                }}
              >
                <Share2 className="w-4 h-4 mr-2" />
                Скопировать ссылку
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {currentUserId === userId && (
        <Card className="card-glow">
          <CardContent className="pt-6">
            <h3 className="text-lg font-semibold mb-4">🔍 Поиск друзей</h3>
            <div className="flex gap-2 mb-4">
              <Input
                placeholder="Введите username или ID"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              />
              <Button onClick={handleSearch} disabled={searching}>
                <Search className="w-4 h-4" />
              </Button>
            </div>

            {searchResults.length > 0 && (
              <div className="space-y-2">
                {searchResults.map((user) => {
                  const handle = user.username || user.id;
                  const profileTo = user.username ? `/${user.username}` : `/profile/${user.id}`;
                  return (
                    <div
                      key={user.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-secondary/20"
                    >
                      <Link to={profileTo} className="flex items-center gap-3 flex-1 min-w-0">
                        <Avatar className="w-10 h-10 shrink-0">
                          <AvatarImage src={user.avatar_url || undefined} />
                          <AvatarFallback>{(user.username?.[0] ?? "U").toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="font-medium truncate">{user.display_name || user.username}</p>
                          <p className="text-xs text-muted-foreground truncate">@{user.username}</p>
                        </div>
                      </Link>
                      <div className="flex items-center gap-1.5">
                        <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs text-emerald-400 border-emerald-500/30">
                          <Link to={`/bookmarks/${handle}`}>
                            <Bookmark className="w-3.5 h-3.5 mr-1" />
                            Закладки
                          </Link>
                        </Button>
                        <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs text-amber-400 border-amber-500/30">
                          <Link to={`/rated/${handle}`}>
                            <Gauge className="w-3.5 h-3.5 mr-1" />
                            Оценки
                          </Link>
                        </Button>
                        <Button size="sm" onClick={() => handleAddFriend(user.id)}>
                          <UserPlus className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="friends" className="w-full">
        <TabsList className="grid w-full grid-cols-3 h-auto p-1">
          <TabsTrigger value="friends" className="text-xs sm:text-sm py-2 px-1.5 truncate">Друзья ({friends.length})</TabsTrigger>
          {showRequests && (
            <>
              <TabsTrigger value="incoming" className="text-xs sm:text-sm py-2 px-1.5 truncate">Входящие ({incoming.length})</TabsTrigger>
              <TabsTrigger value="outgoing" className="text-xs sm:text-sm py-2 px-1.5 truncate">Исходящие ({outgoing.length})</TabsTrigger>
            </>
          )}
        </TabsList>

        <TabsContent value="friends" className="mt-6 space-y-3">
          {friends.length === 0 ? (
            <Card className="card-glow">
              <CardContent className="pt-6">
                <p className="text-center text-muted-foreground">Нет друзей</p>
              </CardContent>
            </Card>
          ) : (
            friends.map((f) => renderFriendRow(f))
          )}
        </TabsContent>

        {showRequests && (
          <>
            <TabsContent value="incoming" className="mt-6 space-y-3">
              {incoming.length === 0 ? (
                <Card className="card-glow">
                  <CardContent className="pt-6">
                    <p className="text-center text-muted-foreground">Нет входящих запросов</p>
                  </CardContent>
                </Card>
              ) : (
                incoming.map((r) => renderIncomingRow(r))
              )}
            </TabsContent>

            <TabsContent value="outgoing" className="mt-6 space-y-3">
              {outgoing.length === 0 ? (
                <Card className="card-glow">
                  <CardContent className="pt-6">
                    <p className="text-center text-muted-foreground">Нет исходящих запросов</p>
                  </CardContent>
                </Card>
              ) : (
                outgoing.map((r) => renderOutgoingRow(r))
              )}
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
};

export { FriendsSystem };
export default FriendsSystem;