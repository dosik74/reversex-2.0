import { useQuery } from '@tanstack/react-query';
import supabase from '@/lib/supabase';

type Presence = { online: boolean; lastSeen: string | null };

function formatLastSeen(value: string) {
  const seen = new Date(value);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const date = seen.toDateString() === now.toDateString() ? 'сегодня'
    : seen.toDateString() === yesterday.toDateString() ? 'вчера'
    : seen.toLocaleDateString('ru-RU');
  return 'Был(а) в сети ' + date + ' в ' + seen.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function useUserOnline(userId?: string | null) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['profile-presence', userId],
    enabled: Boolean(userId),
    refetchInterval: 20000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('profile_presence', { p_user: userId });
      if (error) throw error;
      return data as Presence;
    },
  });
  const online = !isError && !!data?.online;
  const label = isLoading ? 'Проверяем статус…' : isError ? 'Статус недоступен'
    : online ? 'В сети' : data?.lastSeen ? formatLastSeen(data.lastSeen) : 'Нет данных о посещениях';
  return { online, loading: isLoading, lastSeen: data?.lastSeen, label };
}

export default useUserOnline;
