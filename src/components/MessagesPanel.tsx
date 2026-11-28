import { useCallback, useEffect, useState } from "react";
import supabase from "@/utils/supabase";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatDistanceToNow } from "date-fns";
import { ru } from "date-fns/locale";
import { toast } from "sonner";
import ChatWindow from "./ChatWindow";
import {
  type DirectMessage,
  MESSAGES_CHANGED_EVENT,
  fetchUserRecentMessages,
  getInboxChannelName,
  isMessageRead,
  messagePreview,
} from "@/lib/messagesRealtime";

interface PeerProfile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
}

interface ConversationItem {
  peer: PeerProfile;
  messages: DirectMessage[];
  unreadCount: number;
  lastAt: string;
}

const MessagesPanel = ({
  open,
  onClose,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
}) => {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedChat, setSelectedChat] = useState<{
    friendId: string;
    friendUsername: string;
    friendAvatar: string | null;
  } | null>(null);

  const fetchConversations = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoading(true);
      try {
        const rows = await fetchUserRecentMessages(userId, 150);

        const peerIds = Array.from(
          new Set(
            rows.map((m) => (m.sender_id !== userId ? m.sender_id : m.receiver_id)).filter(Boolean)
          )
        );

        const profilesMap: Record<string, PeerProfile> = {};
        if (peerIds.length > 0) {
          const { data: profilesData } = await supabase
            .from("profiles")
            .select("id, username, display_name, avatar_url")
            .in("id", peerIds);
          for (const p of profilesData || []) {
            profilesMap[p.id] = p as PeerProfile;
          }
        }

        const grouped = new Map<string, ConversationItem>();
        for (const msg of rows) {
          const incoming = msg.sender_id !== userId;
          const otherId = incoming ? msg.sender_id : msg.receiver_id;
          if (!otherId) continue;

          if (!grouped.has(otherId)) {
            const profile = profilesMap[otherId] || {
              id: otherId,
              username: "Пользователь",
              display_name: null,
              avatar_url: null,
            };
            grouped.set(otherId, {
              peer: profile,
              messages: [],
              unreadCount: 0,
              lastAt: msg.created_at,
            });
          }

          const conv = grouped.get(otherId)!;
          conv.messages.push(msg);
          if (incoming && !isMessageRead(msg)) {
            conv.unreadCount++;
          }
        }

        setConversations(
          [...grouped.values()].sort(
            (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime()
          )
        );
      } catch (error) {
        console.error("Error loading conversations:", error);
        if (!silent) toast.error("Не удалось загрузить сообщения");
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    if (!open || !userId) return;

    void fetchConversations(false);

    const channel = supabase
      .channel(`panel_${getInboxChannelName(userId)}`)
      .on("broadcast", { event: "new_message" }, () => {
        void fetchConversations(true);
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `receiver_id=eq.${userId}`,
        },
        () => {
          void fetchConversations(true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${userId}`,
        },
        () => {
          void fetchConversations(true);
        }
      )
      .subscribe();

    const onLocalChange = () => void fetchConversations(true);
    window.addEventListener(MESSAGES_CHANGED_EVENT, onLocalChange);

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchConversations(true);
      }
    }, 4000);

    return () => {
      clearInterval(poll);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, onLocalChange);
      supabase.removeChannel(channel);
    };
  }, [open, userId, fetchConversations]);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Сообщения</SheetTitle>
          <SheetDescription>Ваши личные переписки</SheetDescription>
        </SheetHeader>

        <ScrollArea className="h-[calc(100vh-120px)] mt-6">
          {loading ? (
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex gap-3 p-3">
                  <div className="w-12 h-12 rounded-full bg-muted animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-muted animate-pulse rounded w-2/3" />
                    <div className="h-3 bg-muted animate-pulse rounded w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              Пока нет сообщений
            </div>
          ) : (
            <div className="space-y-2">
              {conversations.map((conv) => {
                const latestMessage = conv.messages[0];
                const displayName = conv.peer.display_name || conv.peer.username;
                const isOwnLatest = latestMessage.sender_id === userId;
                return (
                  <div
                    key={conv.peer.id}
                    className="p-3 rounded-lg hover:bg-accent cursor-pointer transition-colors"
                    onClick={() =>
                      setSelectedChat({
                        friendId: conv.peer.id,
                        friendUsername: displayName,
                        friendAvatar: conv.peer.avatar_url,
                      })
                    }
                  >
                    <div className="flex gap-3">
                      <Avatar className="w-12 h-12">
                        <AvatarImage src={conv.peer.avatar_url || undefined} />
                        <AvatarFallback>
                          {(displayName?.[0] ?? "U").toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <p className="font-semibold text-sm truncate">{displayName}</p>
                          {conv.unreadCount > 0 && (
                            <span className="bg-primary text-primary-foreground text-xs rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground truncate">
                          {isOwnLatest ? "Вы: " : ""}
                          {messagePreview(latestMessage.content)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {formatDistanceToNow(new Date(latestMessage.created_at), {
                            addSuffix: true,
                            locale: ru,
                          })}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </SheetContent>
      {selectedChat && (
        <ChatWindow
          open={!!selectedChat}
          onClose={() => {
            setSelectedChat(null);
            void fetchConversations(true);
          }}
          friendId={selectedChat.friendId}
          friendUsername={selectedChat.friendUsername}
          friendAvatar={selectedChat.friendAvatar}
          currentUserId={userId}
        />
      )}
    </Sheet>
  );
};

export default MessagesPanel;
