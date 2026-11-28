import type { RealtimeChannel } from "@supabase/supabase-js";
import supabase from "@/lib/supabase";

export interface DirectMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  is_read?: boolean;
  read?: boolean;
  created_at: string;
  pending?: boolean;
  failed?: boolean;
}

type ReadColumn = "is_read" | "read";

// На живой БД колонка называется is_read; при 42703 переключаемся на read и запоминаем
let cachedReadCol: ReadColumn = "is_read";

// Отслеживаем открытый в данный момент чат, чтобы не дублировать тост-уведомления
let activeChatFriendId: string | null = null;

export const setActiveChatFriendId = (friendId: string | null) => {
  activeChatFriendId = friendId;
};

export const getActiveChatFriendId = () => activeChatFriendId;

export const getReadColumn = (): ReadColumn => cachedReadCol;

export const isMissingColumnError = (err: unknown): boolean => {
  if (!err || typeof err !== "object") return false;
  const { code, message } = err as { code?: string; message?: string };
  return code === "42703" || /column .* does not exist/i.test(String(message || ""));
};

const flipReadColumn = (): ReadColumn => {
  cachedReadCol = cachedReadCol === "is_read" ? "read" : "is_read";
  return cachedReadCol;
};

export const getMessageSelectColumns = (col: ReadColumn = cachedReadCol) =>
  `id, sender_id, receiver_id, content, ${col}, created_at`;

export const isMessageRead = (msg: Partial<DirectMessage>): boolean =>
  Boolean(msg.is_read ?? msg.read);

export const getPairChannelName = (userA: string, userB: string) =>
  `chat_pair_${[userA, userB].sort().join("_")}`;

export const getInboxChannelName = (userId: string) => `dm_inbox_${userId}`;

export const MESSAGES_CHANGED_EVENT = "rx:messages-changed";

export const notifyMessagesChanged = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MESSAGES_CHANGED_EVENT));
  }
};

export const messagePreview = (content: string): string => {
  if (!content?.startsWith("RXMSG:")) return content || "";
  try {
    const rich = JSON.parse(content.slice(6));
    switch (rich.kind) {
      case "image":
        return "📷 Фото";
      case "voice":
        return "🎤 Голосовое сообщение";
      case "sticker":
        return `${rich.emoji || "✨"} Стикер`;
      case "giphy_sticker":
        return "✨ GIF-стикер";
      case "movie_link":
        return `🎬 ${rich.title || "Фильм"}`;
      case "series_link":
        return `📺 ${rich.title || "Сериал"}`;
      case "game_link":
        return `🎮 ${rich.title || "Игра"}`;
      case "list_share":
        return `📋 ${rich.title || "Список"}`;
      default:
        return "Вложение";
    }
  } catch {
    return "Вложение";
  }
};

const runWithReadFallback = async <T>(
  runner: (col: ReadColumn) => Promise<{ data: T; error: unknown; count?: number | null }>
) => {
  const firstCol = cachedReadCol;
  let result = await runner(firstCol);
  if (result.error && isMissingColumnError(result.error)) {
    const altCol = flipReadColumn();
    result = await runner(altCol);
  }
  return result;
};

export const fetchPairMessages = async (
  currentUserId: string,
  friendId: string,
  sinceCreatedAt?: string
): Promise<DirectMessage[]> => {
  const pairFilter = `and(sender_id.eq.${currentUserId},receiver_id.eq.${friendId}),and(sender_id.eq.${friendId},receiver_id.eq.${currentUserId})`;

  const result = await runWithReadFallback<DirectMessage[] | null>(async (col) => {
    const query = supabase
      .from("messages")
      .select(getMessageSelectColumns(col))
      .or(pairFilter);

    if (sinceCreatedAt) {
      return await query.gte("created_at", sinceCreatedAt).order("created_at", { ascending: true });
    }

    return await query.order("created_at", { ascending: false }).limit(200);
  });

  if (result.error) throw result.error;
  const rows = (result.data || []) as DirectMessage[];
  return sinceCreatedAt ? rows : [...rows].reverse();
};

export const fetchUserRecentMessages = async (
  userId: string,
  limit = 150
): Promise<DirectMessage[]> => {
  const result = await runWithReadFallback<DirectMessage[] | null>(async (col) => {
    return await supabase
      .from("messages")
      .select(getMessageSelectColumns(col))
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(limit);
  });

  if (result.error) throw result.error;
  return (result.data || []) as DirectMessage[];
};

export const countUnreadMessages = async (userId: string): Promise<number> => {
  const result = await runWithReadFallback<null>(async (col) => {
    return await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("receiver_id", userId)
      .eq(col, false);
  });

  if (result.error) return 0;
  return result.count || 0;
};

export const markPairMessagesRead = async (currentUserId: string, friendId: string) => {
  const result = await runWithReadFallback<unknown>(async (col) => {
    return await supabase
      .from("messages")
      .update({ [col]: true })
      .eq("sender_id", friendId)
      .eq("receiver_id", currentUserId)
      .eq(col, false);
  });

  if (!result.error) {
    notifyMessagesChanged();
  }
  return result;
};

export const insertDirectMessage = async (
  senderId: string,
  receiverId: string,
  content: string
): Promise<DirectMessage> => {
  const result = await runWithReadFallback<DirectMessage | null>(async (col) => {
    return await supabase
      .from("messages")
      .insert({ sender_id: senderId, receiver_id: receiverId, content })
      .select(getMessageSelectColumns(col))
      .single();
  });

  if (result.error || !result.data) throw result.error || new Error("Failed to insert message");
  return result.data as DirectMessage;
};

export const broadcastDirectMessage = async (
  message: DirectMessage,
  pairChannel?: RealtimeChannel | null
) => {
  const tasks: Promise<unknown>[] = [];

  if (pairChannel) {
    tasks.push(
      Promise.resolve(
        pairChannel.send({
          type: "broadcast",
          event: "new_message",
          payload: message,
        })
      ).catch(() => {})
    );
  }

  // Отправляем пинг в личный канал получателя (работает даже без открытого ChatWindow)
  const inboxChannel = supabase.channel(getInboxChannelName(message.receiver_id));
  tasks.push(
    Promise.resolve(
      inboxChannel.send({
        type: "broadcast",
        event: "new_message",
        payload: message,
      })
    )
      .catch(() => {})
      .finally(() => {
        supabase.removeChannel(inboxChannel);
      })
  );

  await Promise.all(tasks);
};

export const broadcastPairRead = async (
  readerId: string,
  senderId: string,
  pairChannel?: RealtimeChannel | null
) => {
  if (!pairChannel) return;
  try {
    await pairChannel.send({
      type: "broadcast",
      event: "messages_read",
      payload: { readerId, senderId },
    });
  } catch {
    // ignore broadcast error
  }
};

export const mergeMessages = (
  prev: DirectMessage[],
  incoming: DirectMessage[]
): DirectMessage[] => {
  if (incoming.length === 0) return prev;

  const byId = new Map<string, DirectMessage>();
  for (const msg of prev) {
    byId.set(msg.id, msg);
  }

  for (const msg of incoming) {
    // Если пришло реальное сообщение, удаляем совпадающий оптимистичный дубликат
    if (!msg.id.startsWith("temp-")) {
      const msgTime = Date.parse(msg.created_at) || Date.now();
      for (const [existingId, existing] of byId.entries()) {
        if (
          existingId.startsWith("temp-") &&
          existing.sender_id === msg.sender_id &&
          existing.receiver_id === msg.receiver_id &&
          existing.content === msg.content &&
          Math.abs((Date.parse(existing.created_at) || msgTime) - msgTime) < 120_000
        ) {
          byId.delete(existingId);
          break;
        }
      }
    }

    const existing = byId.get(msg.id);
    byId.set(msg.id, existing ? { ...existing, ...msg, pending: false, failed: false } : msg);
  }

  return Array.from(byId.values()).sort((a, b) => {
    const diff = (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
};
