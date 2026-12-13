import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Канонический проект — тот, что открыт у тебя в дашборде на скриншоте:
// dxbbresrxkyeprrxlwye (2.0REVERSE / reverse 2-0), Site URL уже правильный.
// Fallback нужен, чтобы прод-билд на Vercel работал даже если VITE_*
// переменные не заданы (Vite вшивает их только на этапе build,
// а .env в .gitignore/.vercelignore).
const FALLBACK_URL = "https://dxbbresrxkyeprrxlwye.supabase.co";
const FALLBACK_ANON_KEY = "sb_publishable_IRiCdCDuHTimH-Wx7PngVg_BfnnjlqH";

// Берём URL и ключ из .env, иначе fallback.
// Новый формат Supabase использует VITE_SUPABASE_PUBLISHABLE_KEY —
// принимаем и его, и старый VITE_SUPABASE_ANON_KEY (одно и то же значение).
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || FALLBACK_URL;
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  FALLBACK_ANON_KEY;

// Mock builder для метод-чейнинга
const createMockQueryBuilder = () => {
  const mockPromise = Promise.resolve({ data: [], error: null });
  
  return {
    select: function() {
      return this;
    },
    eq: function() {
      return this;
    },
    neq: function() {
      return this;
    },
    lt: function() {
      return this;
    },
    lte: function() {
      return this;
    },
    gt: function() {
      return this;
    },
    gte: function() {
      return this;
    },
    like: function() {
      return this;
    },
    in: function() {
      return this;
    },
    contains: function() {
      return this;
    },
    containedBy: function() {
      return this;
    },
    range: function() {
      return this;
    },
    overlaps: function() {
      return this;
    },
    textSearch: function() {
      return this;
    },
    match: function() {
      return this;
    },
    single: function() {
      return mockPromise;
    },
    update: function() {
      return mockPromise;
    },
    delete: function() {
      return mockPromise;
    },
    insert: function() {
      return mockPromise;
    },
    upsert: function() {
      return mockPromise;
    },
    limit: function() {
      return this;
    },
    order: function() {
      return this;
    },
    offset: function() {
      return this;
    },
    then: function(resolve?: any) {
      return (resolve ? mockPromise.then(resolve) : mockPromise) as any;
    },
    catch: function(reject?: any) {
      return (reject ? mockPromise.catch(reject) : mockPromise) as any;
    },
    finally: function(fn?: any) {
      return (fn ? mockPromise.finally(fn) : mockPromise) as any;
    },
  };
};

// Создаём клиент Supabase только если переменные установлены
// Синглтон через globalThis: защита от Multiple GoTrueClient instances
// (HMR + параллельные импорты) и от Navigator LockManager конфликтов.
declare global {
  // eslint-disable-next-line no-var
  var __reversex_supabase: SupabaseClient | undefined;
}

// Never replace a signed-in user's session while resetting another account.
// Only the PKCE verifier must survive opening the email in a new tab.
export function createRecoveryClient() {
  const memory = new Map<string,string>();
  return createClient(supabaseUrl,supabaseAnonKey,{
    auth:{
      storageKey:'rx-recovery',
      flowType:'pkce',
      detectSessionInUrl:false,
      autoRefreshToken:false,
      persistSession:true,
      storage:{
        getItem:key=>key.endsWith('-code-verifier')?localStorage.getItem(key):memory.get(key)??null,
        setItem:(key,value)=>{if(key.endsWith('-code-verifier')) localStorage.setItem(key,value); else memory.set(key,value);},
        removeItem:key=>{if(key.endsWith('-code-verifier')) localStorage.removeItem(key); else memory.delete(key);}
      }
    }
  });
}

let supabase: any;

if (supabaseUrl && supabaseAnonKey) {
  if (!globalThis.__reversex_supabase) {
    globalThis.__reversex_supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: typeof window === "undefined" || window.location.pathname !== "/auth/recovery",
        flowType: "pkce",
        storageKey: "sb-reversex-auth-token",
        // Много вкладок с одним storageKey не должны ронять auth локом
        lock: async (_name: string, _acquireTimeout: number, fn: () => Promise<any>) => await fn(),
      },
    });
    console.log("✅ Supabase клиент инициализирован с URL:", supabaseUrl);
    if (!import.meta.env.VITE_SUPABASE_URL) {
      console.warn("⚠️ VITE_SUPABASE_URL не задан — использован встроенный fallback. Задайте переменные в Vercel > Settings > Environment Variables и сделайте Redeploy.");
    }
  }
  supabase = globalThis.__reversex_supabase;
} else {
  console.warn("⚠️  Supabase переменные окружения не установлены. Используется mock клиент.");
  console.warn("📝 Убедитесь что установлены переменные окружения:");
  console.warn("   - VITE_SUPABASE_URL");
  console.warn("   - VITE_SUPABASE_ANON_KEY");
  
  // Полноценный mock объект для случаев когда нет переменных
  supabase = {
    from: () => createMockQueryBuilder(),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
      signUp: () => Promise.resolve({ data: null, error: { message: "Supabase not configured" } }),
      signInWithPassword: () => Promise.resolve({ data: null, error: { message: "Supabase not configured" } }),
      signInWithOAuth: () => Promise.resolve({ data: null, error: { message: "Supabase not configured - Check environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY)" } }),
      signOut: () => Promise.resolve({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: null }, error: null }),
      resetPasswordForEmail: () => Promise.resolve({ data: null, error: null }),
    },
    realtime: {
      on: () => ({ unsubscribe: () => {} }),
    },
  };
}

export default supabase;

/**
 * Гарантированная сессия: сначала обычное чтение, а если пусто —
 * подбираем сессию из legacy-ключа старых бандлов (sb-<ref>-auth-token),
 * которые писали туда вход до переезда на кастомный storageKey.
 * Ключи ЧУЖИХ проектов (другой ref в имени) не трогаем.
 * Возвращает session или null.
 */
export const ensureSession = async (): Promise<any | null> => {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) return session;

    if (typeof supabase.auth.setSession !== 'function') return null;

    const m = String(supabaseUrl || '').match(/https:\/\/([^.]+)\.supabase\.co/);
    const ref = m?.[1];
    if (!ref || typeof localStorage === 'undefined') return null;

    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw);
      const access_token = parsed?.access_token;
      const refresh_token = parsed?.refresh_token;
      if (!access_token || !refresh_token) return null;

      const { data } = await supabase.auth.setSession({ access_token, refresh_token });
      if (data.session?.user) {
        // Переехали на новый ключ — старый чистим, чтобы не плодить дубли
        localStorage.removeItem(`sb-${ref}-auth-token`);
        return data.session;
      }
    } catch {
      /* битый legacy-ключ — игнорируем */
    }
  } catch {
    /* ignore */
  }
  return null;
};
