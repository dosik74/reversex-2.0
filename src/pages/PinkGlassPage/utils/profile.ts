import { supabase } from './supabaseClient';
import { getVideo, saveVideo, deleteVideo } from './db';
import { streamType, streamUrl } from './wallpaper';
import type { AppSettings, Bookmark, AppItem } from '../types';
import { ALL_APPS, DEFAULT_SETTINGS, DEFAULT_BOOKMARKS, DEFAULT_TOP_LINKS, INITIAL_FAVORITES, INITIAL_OTHERS, BACKGROUNDS } from '../constants';

export interface Snapshot {
  settings: AppSettings;
  bookmarks: Bookmark[];
  topLinks: Bookmark[];
  favorites: AppItem[];
  others: AppItem[];
  bgIndex: number;
}
interface Cache { state: Snapshot; revision: string|null; dirty: boolean; offline?:boolean }
const guest = 'guest';
const size = 6*1024*1024;
const bucket = () => supabase.storage.from('browser-wallpapers');
const cacheKey = (id:string) => 'profile:'+id;
export const videoKey = (id:string, revision?:number) => 'media:'+id+':'+revision;
function read<T>(key:string, fallback:T):T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}
export function normalize(raw: Partial<Snapshot>): Snapshot {
  const apps = (list: AppItem[] | undefined, fallback:AppItem[]) => Array.isArray(list)
    ? list.map(item=>ALL_APPS.find(a=>a.id===item.id)).filter((app):app is AppItem=>!!app) : fallback;
  const settings = {...DEFAULT_SETTINGS,...raw.settings};
  return {
    settings, bookmarks:Array.isArray(raw.bookmarks)?raw.bookmarks:DEFAULT_BOOKMARKS,
    topLinks:Array.isArray(raw.topLinks)?raw.topLinks:DEFAULT_TOP_LINKS,
    favorites:apps(raw.favorites,INITIAL_FAVORITES), others:apps(raw.others,INITIAL_OTHERS),
    bgIndex:raw.bgIndex != null && BACKGROUNDS[raw.bgIndex]?raw.bgIndex:0
  };
}
function legacy() {
  const settings = read('pink_glass_settings',DEFAULT_SETTINGS);
  return normalize({
    settings:{...settings, folders:read('reversex_os_folders',undefined),
      curtainTheme:read('reversex_os_theme',undefined),
      wallpaperFavorites:read('rx.br.wallpapers.motion.favorites',[])},
    bookmarks:read('pink_glass_bookmarks',DEFAULT_BOOKMARKS),
    topLinks:read('pink_glass_top_bar',DEFAULT_TOP_LINKS),
    favorites:read('pink_glass_favorites',INITIAL_FAVORITES),
    others:read('pink_glass_others',INITIAL_OTHERS),
    bgIndex:read('pink_glass_bg_index',0)
  });
}
const cache = async (id:string):Promise<Cache|null> => {
  const blob = await getVideo(cacheKey(id));
  return blob ? JSON.parse(await blob.text()) : null;
};
export async function persist(id:string, data:Cache) {
  await saveVideo(new Blob([JSON.stringify(data)],{type:'application/json'}),cacheKey(id));
}
const paths = (id:string,m:NonNullable<AppSettings['media']>) =>
  Array.from({length:Math.min(43,Math.ceil(m.bytes/size))},(_,i)=>id+'/'+m.key+'/'+i);

export async function restoreMedia(id:string,s:AppSettings) {
  const key = videoKey(id,s.wallpaperRevision);
  const local = await getVideo(key);
  if (local) return local;
  if (s.motionId) return new Blob([s.motionId],{type:streamType});
  if (!s.media || id===guest) return null;
  const chunks:Blob[]=[];
  for (const path of paths(id,s.media)) {
    const {data,error} = await bucket().download(path);
    if(error) throw error;
    chunks.push(data);
  }
  const blob = new Blob(chunks,{type:s.media.type});
  if (blob.size!==s.media.bytes) throw Error('Incomplete wallpaper');
  await saveVideo(blob,key).catch(()=>{});
  return blob;
}

async function upload(id:string,s:AppSettings) {
  if (!s.customVideo) return {...s,media:undefined,motionId:undefined};
  if (s.motionId || s.media) return s;
  const blob = await getVideo(videoKey(id,s.wallpaperRevision));
  if (!blob) throw Error('Missing local wallpaper');
  if (blob.type===streamType) {
    const motionId = await blob.text();
    streamUrl(motionId);
    return {...s,motionId};
  }
  const media = {key:crypto.randomUUID(),bytes:blob.size,type:blob.type};
  const uploaded:string[]=[];
  try {
    for (const path of paths(id,media)) {
      const offset=uploaded.length*size;
      const {error} = await bucket().upload(path,blob.slice(offset,offset+size),{contentType:'application/octet-stream'});
      if (error) throw error;
      uploaded.push(path);
    }
    return {...s,media};
  } catch(e) {
    if (uploaded.length) await bucket().remove(uploaded);
    throw e;
  }
}

export async function commit(id:string, state:Snapshot, revision:string|null) {
  const settings = await upload(id,state.settings);
  const data = {...state,settings};
  const row = {user_id:id,data,revision:crypto.randomUUID(),updated_at:new Date().toISOString()};
  const table = supabase.from('browser_settings');
  // A stale device must never replace a newer profile.
  const write = revision ? table.update(row).eq('user_id',id).eq('revision',revision) : table.insert(row);
  const result = await write.select('revision').single();
  if (result.error) {
    if (!state.settings.media && settings.media && ['PGRST116','23505'].includes(result.error.code))
      await bucket().remove(paths(id,settings.media));
    throw result.error;
  }
  return {state:data,revision:row.revision,dirty:false};
}

async function load(id:string):Promise<Cache> {
  const local = await cache(id);
  if (id===guest && local) return local;
  if (id!==guest) {
    const {data,error} = await supabase.from('browser_settings').select('data,revision').eq('user_id',id).maybeSingle();
    if (error) {
      if(local) return {...local,offline:true};
      throw error;
    }
    if (local?.dirty && local.revision===(data?.revision??null)) {
      const current = local.state.settings;
      if (current.customVideo && data?.data.settings?.wallpaperRevision===current.wallpaperRevision && data?.data.settings?.media)
        current.media=data.data.settings.media;
      return local;
    }
    if (data) {
      const remote = {state:normalize(data.data),revision:data.revision,dirty:false};
      await persist(id,remote).catch(()=>{});
      return remote;
    }
  }
  const previous = id===guest ? null : await cache(guest);
  const state = previous?.state ?? legacy();
  const s=state.settings;
  if (s.customVideo) {
    const file = await getVideo(previous?videoKey(guest,s.wallpaperRevision):'custom_video');
    if (file) await saveVideo(file,videoKey(id,s.wallpaperRevision));
    else if (!s.motionId) s.customVideo=false;
  }
  const next={state,revision:null,dirty:id!==guest};
  await persist(id,next);
  if(id!==guest) {
    await persist(guest,{state:normalize({}),revision:null,dirty:false});
    localStorage.removeItem('rx.br.guestChanged');
    localStorage.removeItem('pink_glass_settings');
  }
  return next;
}

const claims = new Map<string,Promise<Cache>>();
export function claimGuest(id:string) {
  const existing=claims.get(id);
  if (existing) return existing;
  const task=loadProfile(id).then(async initial=>{
    if (!initial.dirty) return initial;
    const saved=await commit(id,initial.state,initial.revision);
    await persist(id,saved);
    return saved;
  }).finally(()=>claims.delete(id));
  claims.set(id,task);
  return task;
}

const loads = new Map<string,Promise<Cache>>();
export function loadProfile(id:string) {
  const existing = claims.get(id) ?? loads.get(id);
  if(existing) return existing;
  const task = load(id).finally(()=>loads.delete(id));
  loads.set(id,task);
  return task;
}

export async function cleanMedia(id:string,prior:AppSettings,current:AppSettings) {
  if (prior.media && prior.media.key!==current.media?.key) await bucket().remove(paths(id,prior.media));
  if (prior.customVideo && (!current.customVideo || prior.wallpaperRevision!==current.wallpaperRevision))
    await deleteVideo(videoKey(id,prior.wallpaperRevision));
}
