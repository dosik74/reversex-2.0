import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAppContext } from "@/context/AppContext";
import supabase from "@/lib/supabase";

const Access = createContext({
  allowed: false,
  loading: true,
  failed: false,
  guest: true,
});
export const useMusicAccess = () => useContext(Access);

export function MusicAccessProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAppContext();
  const result = useQuery({
    queryKey: ["music-access", user?.id ?? "guest"],
    enabled: !loading,
    refetchInterval: 30000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always",
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .rpc("can_access_music")
        .abortSignal(AbortSignal.timeout(8000));
      if (error) throw error;
      return data === true;
    },
  });
  return (
    <Access.Provider
      value={{
        allowed: !loading && result.isSuccess && result.data === true,
        loading: loading || result.isLoading,
        failed: result.isError,
        guest: !user,
      }}
    >
      {children}
    </Access.Provider>
  );
}

export function MusicGate({ children }: { children: ReactNode }) {
  const { allowed, loading, failed, guest } = useMusicAccess();
  if (allowed) return <>{children}</>;
  return (
    <section className="mxGate">
      <img src="/music-hero.png" alt="" />
      <div>
        <strong>Music</strong>
        <h1 className="text-2xl font-bold">
          {loading
            ? "Проверяем доступ…"
            : failed
              ? "Не удалось проверить доступ"
              : "Нет доступа к Music"}
        </h1>
        {!loading && !failed && (
          <p>
            {guest
              ? "Войдите в аккаунт с Premium, чтобы проверить доступ."
              : "Проверьте подписку Premium и доступ к музыке у администратора."}
          </p>
        )}
        {!loading && (
          <div className="flex gap-6 justify-center">
            <Link className="underline" to="/">
              На главную
            </Link>
            {failed ? (
              <button onClick={() => location.reload()}>Повторить</button>
            ) : (
              guest && (
                <Link className="underline" to="/auth">
                  Войти
                </Link>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
}
