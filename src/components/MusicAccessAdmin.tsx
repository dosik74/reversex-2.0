import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import supabase from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Music2 } from "lucide-react";
const modes = {
  closed: "Закрыто для всех",
  premium: "Premium",
  selected: "Только выбранным",
  everyone: "Всем",
};
type Mode = keyof typeof modes;
type Settings = { mode: Mode; users: { id: string; username: string }[] };
type Action = { p_mode?: Mode; p_username?: string; p_remove?: string };
async function settings(action: Action = {}): Promise<Settings> {
  const { data, error } = await supabase.rpc("admin_music_access", action);
  if (error) throw error;
  return data;
}
export default function MusicAccessAdmin() {
  const [username, setName] = useState("");
  const cache = useQueryClient();
  const queryKey = ["admin-music-access"];
  const { data, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => settings(),
    retry: false,
    gcTime: 0,
  });
  const change = useMutation({
    mutationFn: settings,
    onSuccess: async (next, action) => {
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, next);
      if (action.p_username) setName("");
      await cache.invalidateQueries({ queryKey: ["music-access"] });
    },
  });
  const busy = change.isPending;
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[.035] p-5 md:p-6 space-y-4">
      <h2 className="flex items-center gap-3 text-xl font-semibold">
        <Music2 className="text-cyan-400" />
        Доступ к музыке
      </h2>
      {isError ? (
        <Button onClick={() => refetch()}>Повторить загрузку</Button>
      ) : !data ? (
        <p>Загрузка…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(modes) as Mode[]).map((mode) => (
              <Button
                key={mode}
                type="button"
                disabled={busy}
                aria-pressed={data.mode === mode}
                className={
                  data.mode === mode
                    ? "bg-cyan-300 hover:bg-cyan-300 text-black"
                    : "bg-white/10 hover:bg-white/20 text-white"
                }
                onClick={() => {
                  if (data.mode !== mode) change.mutate({ p_mode: mode });
                }}
              >
                {modes[mode]}
              </Button>
            ))}
          </div>
          <p className="text-sm text-gray-300">
            {data.mode === "closed"
              ? "Раздел закрыт, включая Premium и администраторов. Для доступа по списку выберите «Только выбранным»."
              : data.mode === "premium"
                ? "Музыка доступна пользователям с активным Premium и администраторам."
                : data.mode === "everyone"
                  ? "Раздел открыт всем, включая гостей. Личные плейлисты остаются приватными."
                  : "Раздел открыт только аккаунтам из списка ниже."}
          </p>
          <h3 className="font-medium">
            Выбранные пользователи · {data.users.length}
          </h3>
          <form
            className="flex gap-2 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              const value = username.trim().replace(/^@/, "");
              if (value && !busy) change.mutate({ p_username: value });
            }}
          >
            <Input
              className="bg-black/40 min-w-0"
              value={username}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              aria-label="Ник пользователя"
              placeholder="@ник"
            />
            <Button disabled={busy || !username.trim()}>Добавить</Button>
          </form>
          <ul className="max-h-64 overflow-auto divide-y divide-white/10">
            {data.users.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-2 py-1"
              >
                <span className="truncate">
                  {u.username ? "@" + u.username : u.id}
                </span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => change.mutate({ p_remove: u.id })}
                >
                  Убрать
                </Button>
              </li>
            ))}
          </ul>
          {change.isError && (
            <p role="alert" className="text-red-300">
              {change.error.message === "Пользователь не найден"
                ? change.error.message
                : "Не удалось сохранить настройки. Проверьте права администратора."}
            </p>
          )}
          <small role="status" className="text-gray-400">
            {busy
              ? "Сохраняем…"
              : "Изменения сохраняются сразу. На открытых страницах проверка выполняется каждые 30 секунд."}
          </small>
        </>
      )}
    </section>
  );
}
