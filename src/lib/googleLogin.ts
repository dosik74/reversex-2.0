import supabase from "@/lib/supabase";
import { getAuthRedirectUrl } from "./authRedirect";

const returnKey = "rx.google.return";
const destinations = new Set(["/br", "/br-batyrhan", "/quick-pick"]);

export async function signInWithGoogle() {
  const { pathname, search } = window.location;
  const next = new URLSearchParams(search).get("from") === "quick-pick" ? "/quick-pick" : pathname;
  sessionStorage.setItem(returnKey, destinations.has(next) ? next : "/");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: getAuthRedirectUrl() + "auth/google",
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) throw error;
}

export function takeGoogleDestination() {
  const path = sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  return path && destinations.has(path) ? path : "/";
}
