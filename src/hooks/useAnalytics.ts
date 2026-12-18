import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { v4 as uuid, validate } from 'uuid';
import { useAppContext } from '@/context/AppContext';
import supabase from '@/lib/supabase';

let guest: string;
function guestId() {
  if (guest) return guest;
  try {
    const previous = localStorage.getItem('analytics_session_id');
    if (previous && validate(previous)) return guest = previous;
    guest = uuid();
    localStorage.setItem('analytics_session_id', guest);
  } catch {
    guest ||= uuid();
  }
  return guest;
}

// Never send search strings, recovery links, invitation codes or workspace identifiers.
function publicPath(path: string) {
  if (/^\/(?:auth|workspace|workspace-auth|qr-auth|qr-scan|download)(?:\/|$)/i.test(path)) return '';
  if (path.length > 180 || !/^\/[\p{L}\p{N}_.@%/-]*$/u.test(path) || path.includes('//')) return '';
  return path.replace(/\/$/, '') || '/';
}

async function record(path: string, event: 'open' | 'ping' | 'play', title?: string) {
  try {
    const { error } = await supabase.rpc('record_site_activity', {
      p_guest: guestId(), p_path: path, p_event: event, p_title: title || null,
    });
    if (error) console.warn('Не удалось записать активность', error.code);
  } catch {
    // A failed analytics request should never interrupt navigation or playback.
  }
}

export function useAnalytics() {
  const { pathname } = useLocation();
  const { loading, user } = useAppContext();
  const previous = useRef<string>();
  useEffect(() => {
    if (loading) return;
    const path = publicPath(pathname);
    const key = (user?.id ?? 'guest') + ':' + pathname;
    function report() {
      if (document.visibilityState !== 'visible') return;
      void record(path, previous.current === key ? 'ping' : 'open');
      previous.current = key;
    }
    report();
    const timer = window.setInterval(report, 45000);
    document.addEventListener('visibilitychange', report);
    window.addEventListener('online', report);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', report);
      window.removeEventListener('online', report);
    };
  }, [pathname, loading, user?.id]);
}

// Only use titles provided by the catalogue. A late title is not a second visit.
export function useActivityTitle(title?: string) {
  const { pathname } = useLocation();
  const { loading, user } = useAppContext();
  useEffect(() => {
    if (loading || !title) return;
    function update() {
      if (document.visibilityState === 'visible') void record(publicPath(pathname), 'ping', title);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [pathname, title, loading, user?.id]);
}

export function recordPlayback(path: string, title?: string) {
  void record(path, 'play', title);
}
