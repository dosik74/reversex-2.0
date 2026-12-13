import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { useAppContext } from '@/context/AppContext';
import type { AppSettings, Bookmark, AppItem } from '../types';
import { normalize, commit, loadProfile, persist, cleanMedia, type Snapshot } from '../utils/profile';
import { supabase } from '../utils/supabaseClient';

interface GlobalContextType extends Snapshot {
  setSettings: (settings: AppSettings) => void;
  setBookmarks: (bookmarks: Bookmark[]) => void;
  setTopLinks: (links: Bookmark[]) => void;
  setFavorites: (favorites: AppItem[]) => void;
  setOthers: (others: AppItem[]) => void;
  importData: (jsonData: string) => boolean;
  exportData: () => void;
  user: ReturnType<typeof useAppContext>['user'];
  bgIndex: number;
  setBgIndex: (index: number) => void;
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  updateBookmark: (id: string, updates: Partial<Bookmark>) => void;
  isSyncing: boolean;
  syncError: boolean;
  retry: () => void;
  lastSynced: Date | null;
  logout: () => Promise<void>;
}
const GlobalContext = createContext<GlobalContextType | undefined>(undefined);
type Props = {children:ReactNode};
type Loaded = Awaited<ReturnType<typeof loadProfile>>;

export function GlobalProvider({children}:Props) {
  const {user,loading} = useAppContext();
  if (loading && !user) return null;
  const id = user?.id ?? 'guest';
  return <Loader id={id} key={id}>{children}</Loader>;
}

function Loader({id,children}:Props & {id:string}) {
  const [initial,setInitial] = useState<Loaded>();
  const [failed,setFailed] = useState(false);
  const [attempt,retry] = useState(0);
  useEffect(()=>{
    let active=true;
    setFailed(false);
    loadProfile(id).then(value=>{if(active)setInitial(value);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[id,attempt]);
  if (!initial) return <div className="min-h-screen bg-black text-white/80 flex items-center justify-center">
    {failed?<button onClick={()=>retry(n=>n+1)}>Не удалось загрузить настройки · Повторить</button>:
      <div role="status" aria-label="Загрузка" className="rounded-full h-7 w-7 animate-spin border-2 border-white/20 border-t-white"/>}
  </div>;
  return <Profile initial={initial} id={id}>{children}</Profile>;
}

function Profile({initial,id,children}:Props & {initial:Loaded;id:string}) {
  const {user}=useAppContext();
  const [state,setState]=useState(initial.state);
  const [isSyncing,setSyncing]=useState(initial.dirty);
  const [syncError,setError]=useState(!!initial.offline);
  const [lastSynced,setSynced]=useState<Date|null>(initial.revision && !initial.offline ? new Date() : null);
  const saved=useRef(initial);
  const pending=useRef<Snapshot|null>(initial.dirty ? initial.state : null);
  const running=useRef<Promise<void>|null>(null);
  const timer=useRef<number>();
  const active=useRef(true);
  const conflict=useRef(false);

  function flush():Promise<void> {
    window.clearTimeout(timer.current);
    if (running.current) return running.current;
    if (conflict.current) { setError(true); setSyncing(false); return Promise.resolve(); }
    if (!pending.current) return Promise.resolve();
    setSyncing(true);
    setError(false);
    running.current=(async()=>{
      while (pending.current) {
        const before=saved.current;
        const snapshot=pending.current;
        // Keep the uploaded file reference across subsequent layout edits.
        const next = snapshot.settings.customVideo && snapshot.settings.wallpaperRevision===before.state.settings.wallpaperRevision
          ? {...snapshot,settings:{...snapshot.settings,media:before.state.settings.media}} : snapshot;
        const result=id==='guest'?{state:next,revision:null,dirty:false}:await commit(id,next,before.revision);
        saved.current=result;
        if (pending.current===snapshot) pending.current=null;
        await persist(id,pending.current ? {...result,state:pending.current,dirty:true}:result).catch(()=>{if(id==='guest')throw Error();});
        void cleanMedia(id,before.state.settings,result.state.settings).catch(()=>{});
        if (id!=='guest') setSynced(new Date());
      }
    })().catch((e)=>{
      conflict.current=e?.code==='PGRST116'||e?.code==='23505';
      setError(true);
    }).finally(()=>{running.current=null;setSyncing(false);});
    return running.current;
  }

  useEffect(()=>{
    active.current=true;
    const send=()=>{void flush();};
    const hide=async()=>{
      if(document.hidden || pending.current) { send(); return; }
      if(id==='guest'||running.current) return;
      const before=saved.current;
      const fresh=await loadProfile(id).catch(()=>null);
      if(!active.current || pending.current || before!==saved.current || !fresh || fresh.offline || fresh.dirty) return;
      if(fresh.revision!==before.revision) {
        saved.current=fresh;
        setState(fresh.state);
      }
      setSynced(new Date());
      setError(false);
    };
    window.addEventListener('online',send);
    window.addEventListener('pagehide',send);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      active.current=false;
      window.removeEventListener('online',send);
      window.removeEventListener('pagehide',send);
      document.removeEventListener('visibilitychange',hide);
      queueMicrotask(()=>{if(!active.current)send();});
    };
  },[]);

  useEffect(()=>{
    if (state===saved.current.state && !saved.current.dirty) return;
    pending.current=state;
    setSyncing(true);
    if(id==='guest') localStorage.setItem('rx.br.guestChanged','1');
    void persist(id,{state,revision:saved.current.revision,dirty:true}).catch(()=>{if(id==='guest')setError(true);});
    window.clearTimeout(timer.current);
    timer.current=window.setTimeout(flush,id==='guest'?0:350);
  },[state]);

  const patch=(values:Partial<Snapshot>)=>setState(prev=>({...prev,...values}));
  const updateSettings=(values:Partial<AppSettings>)=>setState(prev=>({...prev,settings:{...prev.settings,...values}}));
  const updateBookmark=(key:string,updates:Partial<Bookmark>)=>{
    const field=state.topLinks.some(b=>b.id===key)?'topLinks':'bookmarks';
    patch({[field]:state[field].map(b=>b.id===key?{...b,...updates}:b)});
  };
  function exportData(){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));
    link.download='pink-glass-backup.json';
    link.click();
    URL.revokeObjectURL(link.href);
  }
  function importData(json:string){
    try {
      const raw=JSON.parse(json);
      if(!raw.settings || !Array.isArray(raw.bookmarks))return false;
      const next=normalize({...state,...raw});
      next.settings.media=undefined;
      if(next.settings.customVideo&&!next.settings.motionId)next.settings.customVideo=false;
      setState(next);
      return true;
    } catch {return false;}
  }
  return <GlobalContext.Provider value={{
    ...state,user,updateBookmark,updateSettings,exportData,importData,
    setSettings:settings=>patch({settings}),setBookmarks:bookmarks=>patch({bookmarks}),
    setTopLinks:topLinks=>patch({topLinks}),setFavorites:favorites=>patch({favorites}),
    setOthers:others=>patch({others}),setBgIndex:bgIndex=>patch({bgIndex}),
    isSyncing,lastSynced,syncError,retry:()=>{
      if(conflict.current) {
        if(window.confirm(state.settings.language==='ru'?'Настройки изменились на другом устройстве. Загрузить их вместо несохранённых изменений?':'Load changes from the other device and discard unsaved edits?')) window.location.reload();
      } else if(!pending.current) window.location.reload();
      else void flush();
    },
    logout:async()=>{await flush();if(!pending.current || window.confirm(state.settings.language==='ru'?'Изменения ещё не синхронизированы. Выйти?':'Changes are not synced yet. Sign out?'))await supabase.auth.signOut();}
  }}>{children}</GlobalContext.Provider>;
}

export const useGlobal = () => {
  const context = useContext(GlobalContext);
  if (!context) throw new Error('useGlobal must be used within a GlobalProvider');
  return context;
};
