import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Link } from "react-router-dom";
import supabase from "@/lib/supabase";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Send,
  Loader2,
  Smile,
  Image as ImageIcon,
  Mic,
  Square,
  Film,
  List,
  X,
  Gift,
  Search,
  Play,
  ChevronRight,
  Check,
  CheckCheck,
  RotateCcw,
} from "lucide-react";
import { searchMovies, searchSeries, getMoviePosterUrl } from "@/utils/tmdbApi";
import { fetchRawg, RAWG_API_KEY } from "@/utils/rawgApi";
import GiphyPicker from "@/components/GiphyPicker";
import {
  type DirectMessage,
  broadcastDirectMessage,
  broadcastPairRead,
  fetchPairMessages,
  getPairChannelName,
  insertDirectMessage,
  isMessageRead,
  markPairMessagesRead,
  mergeMessages,
  notifyMessagesChanged,
  setActiveChatFriendId,
} from "@/lib/messagesRealtime";

interface ChatWindowProps {
  open: boolean;
  onClose: () => void;
  friendId: string;
  friendUsername: string;
  friendAvatar: string | null;
  currentUserId: string;
}

interface Rich {
  kind: string;
  url?: string;
  name?: string;
  emoji?: string;
  id?: string | number;
  title?: string;
  poster?: string;
  year?: string;
  duration?: number;
  items?: Array<{ id: string | number; title: string; mediaType?: string }>;
}

interface AttachResult {
  id: string | number;
  title: string;
  poster?: string;
  year?: string;
  rating?: number;
}

interface UserListItem {
  id: string;
  top_list_id: string;
  item_id: string;
  title: string;
  poster_url: string | null;
}

interface UserList {
  id: string;
  title: string;
  media_type: string;
  items: UserListItem[];
}

const PREFIX = "RXMSG:";
const encodeRich = (payload: Rich) => PREFIX + JSON.stringify(payload);
const decodeRich = (content: string | null): Rich | null => {
  if (!content?.startsWith(PREFIX)) return null;
  try {
    return JSON.parse(content.slice(PREFIX.length));
  } catch {
    return null;
  }
};

const EMOJIS = [
  "😀", "😂", "🥹", "😍", "🥰", "😎", "🤩", "😭", "😡", "🤯",
  "👍", "👎", "👏", "🙌", "🤝", "💪", "🔥", "✨", "💯", "❤️",
  "🎬", "🍿", "🎮", "🏆", "⭐", "🎉", "👀", "🚀", "💡", "☕",
];
const STICKERS = ["😀", "😂", "😍", "😎", "🥳", "😭", "😡", "🤯", "🫡", "🤔", "🙃", "🥺", "😴", "🤗", "👻", "💀", "🐱", "🐶", "🍕", "⚽", "🎬", "🎮", "🔥", "✨"];

const CONTENT_PATH: Record<string, string> = {
  movie_link: "/movie/",
  series_link: "/series/",
  game_link: "/game/",
};

const POLL_INTERVAL_MS = 1800;

const ChatWindow = ({
  open,
  onClose,
  friendId,
  friendUsername,
  friendAvatar,
  currentUserId,
}: ChatWindowProps) => {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [friendTyping, setFriendTyping] = useState(false);
  const [panel, setPanel] = useState<"emoji" | "sticker" | "gif" | "attach" | null>(null);
  const [stickerTab, setStickerTab] = useState<"emoji" | "giphy">("emoji");
  const [attachTab, setAttachTab] = useState<"movie" | "series" | "game" | "lists">("movie");
  const [attachQuery, setAttachQuery] = useState("");
  const [attachResults, setAttachResults] = useState<AttachResult[]>([]);
  const [myLists, setMyLists] = useState<UserList[]>([]);
  const [searchingContent, setSearchingContent] = useState(false);
  const [recording, setRecording] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pairChannelRef = useRef<RealtimeChannel | null>(null);
  const lastServerCreatedAtRef = useRef<string | undefined>(undefined);
  const isNearBottomRef = useRef(true);
  const initialScrollPendingRef = useRef(true);
  const lastScrolledMsgIdRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingBroadcastRef = useRef<number>(0);

  const belongsToConversation = useCallback(
    (msg: Partial<DirectMessage> | null | undefined) => {
      if (!msg?.sender_id || !msg?.receiver_id) return false;
      return (
        (msg.sender_id === currentUserId && msg.receiver_id === friendId) ||
        (msg.sender_id === friendId && msg.receiver_id === currentUserId)
      );
    },
    [currentUserId, friendId]
  );

  const markUnreadIncoming = useCallback(
    async (rows: DirectMessage[]) => {
      const hasUnread = rows.some(
        (m) => m.sender_id === friendId && m.receiver_id === currentUserId && !isMessageRead(m)
      );
      if (!hasUnread) return;
      await markPairMessagesRead(currentUserId, friendId);
      setMessages((prev) =>
        prev.map((m) =>
          m.sender_id === friendId && !isMessageRead(m) ? { ...m, is_read: true, read: true } : m
        )
      );
      broadcastPairRead(currentUserId, friendId, pairChannelRef.current);
    },
    [currentUserId, friendId]
  );

  const syncMessages = useCallback(
    async (incremental = false) => {
      if (!currentUserId || !friendId) return;
      try {
        const since = incremental ? lastServerCreatedAtRef.current : undefined;
        const rows = await fetchPairMessages(currentUserId, friendId, since);

        if (rows.length > 0) {
          const newest = rows[rows.length - 1];
          if (
            newest.created_at &&
            (!lastServerCreatedAtRef.current || newest.created_at > lastServerCreatedAtRef.current)
          ) {
            lastServerCreatedAtRef.current = newest.created_at;
          }
          setMessages((prev) => mergeMessages(prev, rows));
          void markUnreadIncoming(rows);
        } else if (!incremental) {
          setMessages((prev) => prev.filter((m) => m.pending || m.failed));
        }
      } catch (err) {
        console.error("Error fetching messages:", err);
      } finally {
        if (!incremental) setLoading(false);
      }
    },
    [currentUserId, friendId, markUnreadIncoming]
  );

  useEffect(() => {
    if (!open || !currentUserId || !friendId) return;

    setActiveChatFriendId(friendId);
    setLoading(true);
    setFriendTyping(false);
    lastServerCreatedAtRef.current = undefined;
    initialScrollPendingRef.current = true;
    lastScrolledMsgIdRef.current = null;
    isNearBottomRef.current = true;

    void syncMessages(false);

    const handleIncomingMessage = (incoming: DirectMessage) => {
      if (!belongsToConversation(incoming)) return;
      if (
        incoming.created_at &&
        (!lastServerCreatedAtRef.current || incoming.created_at > lastServerCreatedAtRef.current)
      ) {
        lastServerCreatedAtRef.current = incoming.created_at;
      }
      setMessages((prev) => mergeMessages(prev, [incoming]));
      if (incoming.sender_id === friendId) {
        setFriendTyping(false);
        void markUnreadIncoming([incoming]);
      }
    };

    const channel = supabase
      .channel(getPairChannelName(currentUserId, friendId), {
        config: { broadcast: { self: false } },
      })
      .on("broadcast", { event: "new_message" }, ({ payload }) => {
        if (payload) handleIncomingMessage(payload as DirectMessage);
      })
      .on("broadcast", { event: "messages_read" }, ({ payload }) => {
        if (payload?.readerId === friendId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.sender_id === currentUserId ? { ...m, is_read: true, read: true } : m
            )
          );
        }
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.senderId === friendId) {
          setFriendTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setFriendTyping(false), 2600);
        }
      })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `receiver_id=eq.${currentUserId}`,
        },
        (payload) => handleIncomingMessage(payload.new as DirectMessage)
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${currentUserId}`,
        },
        (payload) => handleIncomingMessage(payload.new as DirectMessage)
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${currentUserId}`,
        },
        (payload) => {
          const updated = payload.new as DirectMessage;
          if (belongsToConversation(updated)) {
            setMessages((prev) => mergeMessages(prev, [updated]));
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void syncMessages(Boolean(lastServerCreatedAtRef.current));
        }
      });

    pairChannelRef.current = channel;

    // Инкрементальный опрос-страховка на случай проблем WebSocket/Realtime на сервере
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncMessages(Boolean(lastServerCreatedAtRef.current));
      }
    }, POLL_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void syncMessages(Boolean(lastServerCreatedAtRef.current));
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    return () => {
      setActiveChatFriendId(null);
      clearInterval(poll);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      pairChannelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [open, friendId, currentUserId, belongsToConversation, markUnreadIncoming, syncMessages]);

  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg) return;

    if (initialScrollPendingRef.current && !loading) {
      initialScrollPendingRef.current = false;
      lastScrolledMsgIdRef.current = lastMsg.id;
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }

    if (lastMsg.id !== lastScrolledMsgIdRef.current) {
      const isOwn = lastMsg.sender_id === currentUserId;
      if (isOwn || isNearBottomRef.current) {
        lastScrolledMsgIdRef.current = lastMsg.id;
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }
  }, [messages, loading, currentUserId]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const sendMessageContent = async (content: string, existingTempId?: string) => {
    const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: DirectMessage = {
      id: tempId,
      sender_id: currentUserId,
      receiver_id: friendId,
      content,
      is_read: false,
      created_at: new Date().toISOString(),
      pending: true,
      failed: false,
    };

    setMessages((prev) => mergeMessages(prev, [optimistic]));

    try {
      const inserted = await insertDirectMessage(currentUserId, friendId, content);
      if (
        inserted.created_at &&
        (!lastServerCreatedAtRef.current || inserted.created_at > lastServerCreatedAtRef.current)
      ) {
        lastServerCreatedAtRef.current = inserted.created_at;
      }
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        return mergeMessages(withoutTemp, [inserted]);
      });
      void broadcastDirectMessage(inserted, pairChannelRef.current);
      notifyMessagesChanged();
    } catch (err) {
      console.error("Error sending message:", err);
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m))
      );
      toast.error("Не удалось отправить сообщение");
    }
  };

  const sendRich = async (payload: Rich) => {
    setPanel(null);
    await sendMessageContent(encodeRich(payload));
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const text = messageText.trim();
    if (!text) return;
    setMessageText("");
    inputRef.current?.focus();
    void sendMessageContent(text);
  };

  const handleTyping = (value: string) => {
    setMessageText(value);
    if (!value.trim() || !pairChannelRef.current) return;
    const now = Date.now();
    if (now - lastTypingBroadcastRef.current < 1500) return;
    lastTypingBroadcastRef.current = now;
    void pairChannelRef.current
      .send({
        type: "broadcast",
        event: "typing",
        payload: { senderId: currentUserId },
      })
      .catch(() => {});
  };

  const uploadAndSend = async (blob: Blob, ext: string, payload: Omit<Rich, "url">) => {
    setUploading(true);
    try {
      const path = `${currentUserId}/chat/${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("profile-media")
        .upload(path, blob, { contentType: blob.type || "application/octet-stream", upsert: false });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("profile-media").getPublicUrl(path);
      await sendRich({ ...payload, url: data.publicUrl });
    } catch (err) {
      console.error(err);
      toast.error("Не удалось загрузить файл");
    } finally {
      setUploading(false);
    }
  };

  const handleImage = (file: File) => {
    if (file.size > 20 * 1024 * 1024) return toast.error("Файл слишком большой (макс. 20 МБ)");
    const ext = file.name.split(".").pop() || "png";
    uploadAndSend(file, ext, { kind: "image", name: file.name });
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size) uploadAndSend(blob, "webm", { kind: "voice", duration: 0 });
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      toast.error("Нет доступа к микрофону");
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  };

  const loadLists = useCallback(async () => {
    const { data: lists } = await supabase
      .from("top_lists")
      .select("id, title, media_type")
      .eq("user_id", currentUserId);
    const typedLists = (lists || []) as Array<{ id: string; title: string; media_type: string }>;
    const ids = typedLists.map((l) => l.id);
    if (!ids.length) return setMyLists([]);
    const { data: items } = await supabase
      .from("top_list_items")
      .select("id, top_list_id, item_id, title, poster_url")
      .in("top_list_id", ids)
      .order("rank", { ascending: true });
    const typedItems = (items || []) as UserListItem[];
    setMyLists(
      typedLists.map((l) => ({
        ...l,
        items: typedItems.filter((i) => i.top_list_id === l.id).slice(0, 6),
      }))
    );
  }, [currentUserId]);

  useEffect(() => {
    if (panel !== "attach") return;
    if (attachTab === "lists") void loadLists();
    else setAttachResults([]);
  }, [panel, attachTab, loadLists]);

  const searchContent = async () => {
    const q = attachQuery.trim();
    if (!q) return;
    setSearchingContent(true);
    try {
      if (attachTab === "movie") {
        const { movies } = await searchMovies(q);
        setAttachResults(
          movies.map((m: Record<string, unknown>) => ({
            id: m.id as string | number,
            title: String(m.title || m.name || ""),
            poster: getMoviePosterUrl((m.poster_path as string | null) || null),
            year: String(m.release_date || m.first_air_date || "").slice(0, 4),
            rating: m.vote_average as number | undefined,
          }))
        );
      } else if (attachTab === "series") {
        const { results } = await searchSeries(q);
        setAttachResults(
          results.map((s: Record<string, unknown>) => ({
            id: s.id as string | number,
            title: String(s.name || s.title || ""),
            poster: getMoviePosterUrl((s.poster_path as string | null) || null),
            year: String(s.first_air_date || "").slice(0, 4),
            rating: s.vote_average as number | undefined,
          }))
        );
      } else {
        const data = await fetchRawg(
          `https://api.rawg.io/api/games?key=${RAWG_API_KEY}&search=${encodeURIComponent(q)}&page_size=8`
        );
        setAttachResults(
          ((data?.results || []) as Array<Record<string, unknown>>).map((g) => ({
            id: g.id as string | number,
            title: String(g.name || ""),
            poster: String(g.background_image || ""),
            year: String(g.released || "").slice(0, 4),
            rating: g.rating as number | undefined,
          }))
        );
      }
    } catch (err) {
      console.error(err);
      toast.error("Поиск не удался");
    } finally {
      setSearchingContent(false);
    }
  };

  const formatTime = (date: string) =>
    new Date(date).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

  const renderMessage = (message: DirectMessage) => {
    const rich = decodeRich(message.content);
    if (!rich) {
      return <p className="text-sm break-words whitespace-pre-wrap">{message.content}</p>;
    }
    switch (rich.kind) {
      case "image":
        return (
          <div className="space-y-1">
            <img src={rich.url} alt={rich.name || "Фото"} className="max-h-64 max-w-full rounded-lg object-cover" />
            {rich.name && <p className="text-[11px] opacity-70">{rich.name}</p>}
          </div>
        );
      case "voice":
        return (
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4" />
            <audio controls src={rich.url} className="w-52 h-8" />
          </div>
        );
      case "sticker":
        return <div className="text-5xl leading-none py-1">{rich.emoji}</div>;
      case "giphy_sticker":
        return (
          <img
            src={rich.url}
            alt={rich.name || "Стикер"}
            className="max-h-40 max-w-full rounded-lg object-contain"
          />
        );
      case "movie_link":
      case "series_link":
      case "game_link": {
        const path = CONTENT_PATH[rich.kind];
        return (
          <Link to={`${path}${rich.id}`} className="flex items-center gap-3 rounded-xl bg-black/30 p-2 hover:bg-black/50 transition-colors">
            {rich.poster && <img src={rich.poster} alt="" className="w-12 h-16 object-cover rounded-md" />}
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{rich.title}</p>
              <p className="text-xs opacity-70">
                {rich.kind === "movie_link" ? "Фильм" : rich.kind === "series_link" ? "Сериал" : "Игра"}
                {rich.year ? ` · ${rich.year}` : ""}
              </p>
              <span className="text-xs text-cyan-300 inline-flex items-center gap-1 mt-1">
                Открыть <ChevronRight className="w-3 h-3" />
              </span>
            </div>
          </Link>
        );
      }
      case "list_share":
        return (
          <div className="rounded-xl bg-black/30 p-3 min-w-[200px]">
            <p className="text-sm font-bold mb-1">📋 {rich.title}</p>
            <div className="space-y-1">
              {(rich.items || []).map((item, i: number) => (
                <Link
                  key={i}
                  to={`/${item.mediaType === "series" || item.mediaType === "anime" ? "series" : item.mediaType === "game" ? "game" : "movie"}/${item.id}`}
                  className="flex items-center gap-2 text-xs hover:text-cyan-300"
                >
                  <span className="opacity-60">{i + 1}.</span>
                  <span className="truncate">{item.title}</span>
                </Link>
              ))}
            </div>
          </div>
        );
      default:
        return <p className="text-sm break-words">{rich.name || rich.kind}</p>;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl h-[680px] max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-3xl">
        <DialogHeader className="px-5 py-4 border-b border-white/10">
          <DialogTitle className="flex items-center gap-3">
            <Avatar className="w-9 h-9 bg-zinc-800">
              <AvatarImage src={friendAvatar || undefined} alt={friendUsername} />
              <AvatarFallback>{(friendUsername?.[0] ?? "U").toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 text-left">
              <span className="bk-benzin text-lg block truncate">{friendUsername}</span>
              {friendTyping && (
                <span className="text-xs text-cyan-400 font-normal animate-pulse block">
                  печатает...
                </span>
              )}
            </div>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Личная переписка с {friendUsername}
          </DialogDescription>
        </DialogHeader>

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto space-y-3 px-4 py-4 bg-zinc-950/60"
        >
          {loading ? (
            <div className="flex justify-center items-center h-full">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex justify-center items-center h-full text-zinc-500">
              <p>Нет сообщений. Начни разговор!</p>
            </div>
          ) : (
            messages.map((message) => {
              const isOwn = message.sender_id === currentUserId;
              return (
                <div key={message.id} className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[78%] px-3 py-2 rounded-2xl ${
                      isOwn
                        ? message.failed
                          ? "bg-rose-900/60 text-white rounded-br-sm border border-rose-500/40"
                          : "bg-cyan-600/80 text-white rounded-br-sm"
                        : "bg-white/10 text-white rounded-bl-sm"
                    } ${message.pending ? "opacity-80" : ""}`}
                  >
                    {renderMessage(message)}
                    <div className="flex items-center justify-end gap-1 text-[10px] opacity-70 mt-1">
                      {message.failed ? (
                        <button
                          type="button"
                          onClick={() => void sendMessageContent(message.content, message.id)}
                          className="inline-flex items-center gap-1 text-rose-300 hover:text-white"
                        >
                          <RotateCcw className="w-3 h-3" /> Повторить
                        </button>
                      ) : (
                        <>
                          <span>{formatTime(message.created_at)}</span>
                          {isOwn &&
                            (message.pending ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : isMessageRead(message) ? (
                              <CheckCheck className="w-3.5 h-3.5 text-cyan-200" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {panel && (
          <div className="border-t border-white/10 bg-zinc-900/95 p-3 max-h-72 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="bk-eyebrow text-zinc-400">
                {panel === "emoji" ? "Эмодзи" : panel === "sticker" ? "Стикеры" : panel === "gif" ? "GIPHY GIF" : "Прикрепить"}
              </span>
              <button type="button" onClick={() => setPanel(null)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            {panel === "emoji" && (
              <div className="grid grid-cols-10 gap-1">
                {EMOJIS.map((e) => (
                  <button type="button" key={e} onClick={() => setMessageText((t) => t + e)} className="text-xl rounded hover:bg-white/10 p-1">
                    {e}
                  </button>
                ))}
              </div>
            )}

            {panel === "sticker" && (
              <div className="space-y-2.5">
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setStickerTab("emoji")}
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      stickerTab === "emoji" ? "bg-white text-black" : "bg-white/10 text-zinc-300"
                    }`}
                  >
                    Смайлы
                  </button>
                  <button
                    type="button"
                    onClick={() => setStickerTab("giphy")}
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      stickerTab === "giphy" ? "bg-white text-black" : "bg-white/10 text-zinc-300"
                    }`}
                  >
                    GIPHY Стикеры
                  </button>
                </div>
                {stickerTab === "emoji" ? (
                  <div className="grid grid-cols-8 gap-1">
                    {STICKERS.map((e) => (
                      <button
                        type="button"
                        key={e}
                        onClick={() => void sendRich({ kind: "sticker", emoji: e })}
                        className="text-3xl rounded-lg hover:bg-white/10 p-1"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                ) : (
                  <GiphyPicker
                    defaultKind="stickers"
                    allowStickers={false}
                    maxHeightClass="max-h-48"
                    onSelect={(item) =>
                      void sendRich({ kind: "giphy_sticker", url: item.fullUrl, name: item.title })
                    }
                  />
                )}
              </div>
            )}

            {panel === "gif" && (
              <GiphyPicker
                defaultKind="gifs"
                allowStickers
                maxHeightClass="max-h-52"
                showFallbackOnMissingKey
                onSelect={(item) =>
                  void sendRich({
                    kind: item.isSticker ? "giphy_sticker" : "image",
                    url: item.fullUrl,
                    name: item.isSticker ? item.title : "GIF",
                  })
                }
              />
            )}

            {panel === "attach" && (
              <div className="space-y-3">
                <div className="flex gap-1 flex-wrap">
                  {(["movie", "series", "game", "lists"] as const).map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => setAttachTab(t)}
                      className={`bk-benzin px-3 py-1.5 rounded-full text-xs ${
                        attachTab === t ? "bg-white text-black" : "bg-white/10 text-zinc-300"
                      }`}
                    >
                      {t === "movie" ? "Фильм" : t === "series" ? "Сериал" : t === "game" ? "Игра" : "Мои списки"}
                    </button>
                  ))}
                </div>

                {attachTab === "lists" ? (
                  <div className="space-y-2">
                    {myLists.length === 0 && <p className="text-xs text-zinc-500">У тебя пока нет списков</p>}
                    {myLists.map((list) => (
                      <button
                        type="button"
                        key={list.id}
                        onClick={() =>
                          void sendRich({
                            kind: "list_share",
                            title: list.title,
                            items: (list.items || []).map((i) => ({
                              id: i.item_id,
                              title: i.title,
                              mediaType: list.media_type,
                            })),
                          })
                        }
                        className="flex items-center justify-between w-full rounded-xl bg-white/5 hover:bg-white/10 px-3 py-2 text-sm"
                      >
                        <span className="truncate">{list.title}</span>
                        <span className="text-xs text-cyan-300">{list.items?.length || 0} шт.</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <Input
                        value={attachQuery}
                        onChange={(e) => setAttachQuery(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && searchContent()}
                        placeholder="Название фильма, сериала или игры..."
                        className="rounded-full h-9 bg-black/40"
                      />
                      <Button type="button" onClick={searchContent} size="sm" disabled={searchingContent} className="rounded-full">
                        {searchingContent ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                      </Button>
                    </div>
                    <div className="space-y-1">
                      {attachResults.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() =>
                            void sendRich({
                              kind: attachTab === "movie" ? "movie_link" : attachTab === "series" ? "series_link" : "game_link",
                              id: item.id,
                              title: item.title,
                              poster: item.poster,
                              year: item.year,
                            })
                          }
                          className="flex items-center gap-2 w-full rounded-xl bg-white/5 hover:bg-white/10 p-2 text-left"
                        >
                          {item.poster && <img src={item.poster} alt="" className="w-8 h-11 object-cover rounded" />}
                          <span className="text-sm truncate">{item.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="border-t border-white/10 p-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImage(file);
              e.target.value = "";
            }}
          />
          <div className="flex items-center gap-1 mb-2">
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={() => setPanel(panel === "emoji" ? null : "emoji")} title="Эмодзи">
              <Smile className="w-5 h-5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={() => setPanel(panel === "sticker" ? null : "sticker")} title="Стикеры">
              <Gift className="w-5 h-5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={() => setPanel(panel === "gif" ? null : "gif")} title="GIF">
              <Play className="w-5 h-5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={() => fileInputRef.current?.click()} title="Фото" disabled={uploading}>
              <ImageIcon className="w-5 h-5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={recording ? stopRecording : startRecording} title={recording ? "Остановить запись" : "Голосовое"} disabled={uploading}>
              {recording ? <Square className="w-5 h-5 text-rose-400" /> : <Mic className="w-5 h-5" />}
            </Button>
            <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={() => setPanel(panel === "attach" ? null : "attach")} title="Фильм / список">
              {attachTab === "lists" ? <List className="w-5 h-5" /> : <Film className="w-5 h-5" />}
            </Button>
            {recording && <span className="text-xs text-rose-400 animate-pulse">Идёт запись...</span>}
            {uploading && <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />}
          </div>

          <form onSubmit={handleSendText} className="flex gap-2">
            <Input
              ref={inputRef}
              value={messageText}
              onChange={(e) => handleTyping(e.target.value)}
              placeholder="Напиши сообщение..."
              className="rounded-full bg-black/40"
              autoFocus
            />
            <Button type="submit" disabled={!messageText.trim()} size="icon" className="rounded-full">
              <Send className="w-4 h-4" />
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ChatWindow;
