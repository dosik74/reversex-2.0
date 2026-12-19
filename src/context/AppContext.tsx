import { createContext, useContext, useState, useEffect, useRef, ReactNode } from "react";
import supabase from "@/utils/supabase";
import { PROFILE_UPDATED_EVENT, type ProfileUpdatedDetail } from "@/lib/avatarUpload";

interface User {
  id: string;
  email: string;
}

interface Profile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  level: number;
}

interface AppContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAuthenticated: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const activeUser = useRef<string>();
  useEffect(() => {
    // Supabase emits INITIAL_SESSION, including when signed out.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session && activeUser.current === session.user.id && _event !== "USER_UPDATED") return;
        activeUser.current = session?.user.id;
        if (session?.user) {
          setProfile(prev => prev?.id === session.user.id ? prev : null);
          setUser({
            id: session.user.id,
            email: session.user.email || "",
          });
          fetchProfile(session.user.id);
        } else {
          setUser(null);
          setProfile(null);
          setLoading(false);
        }
      }
    );

    return () => subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    const onProfileUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<ProfileUpdatedDetail>).detail;
      if (!detail?.userId) return;
      setProfile((prev) =>
        prev && prev.id === detail.userId
          ? {
              ...prev,
              ...(detail.avatar_url !== undefined ? { avatar_url: detail.avatar_url } : {}),
              ...(detail.display_name !== undefined ? { display_name: detail.display_name } : {}),
            }
          : prev
      );
      if (user?.id === detail.userId) {
        void fetchProfile(detail.userId);
      }
    };
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
  }, [user?.id]);

  // A registration or OAuth redirect may finish outside /br.
  useEffect(() => {
    if (!user || location.pathname === '/br') return;
    if (!localStorage.getItem('rx.br.guestChanged') && !localStorage.getItem('pink_glass_settings')) return;
    void import('../pages/PinkGlassPage/utils/profile')
      .then(({claimGuest}) => claimGuest(user.id))
      .catch(() => { /* The next visit to /br retries from the local snapshot. */ });
  }, [user?.id]);

  const fetchProfile = async (userId: string) => {
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      if (data && userId === activeUser.current) {
        setProfile(data);
      }
    } catch (error) {
      console.error("Error fetching profile:", error);
    } finally {
      if (userId === activeUser.current) setLoading(false);
    }
  };

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
      setUser(null);
      setProfile(null);
    } catch (error) {
      console.error("Error signing out:", error);
      throw error;
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id);
    }
  };

  const value: AppContextType = {
    user,
    profile,
    loading,
    isAuthenticated: !!user,
    signOut,
    refreshProfile,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error("useAppContext must be used within AppProvider");
  }
  return context;
};
