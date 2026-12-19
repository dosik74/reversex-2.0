import ids from "./steamIds.json";
import type { GameItem } from "./gameItem";
import { RAWG_API_KEY } from "./rawgApi";

// Keep existing RAWG routes for the popular shelf. Reserve a distinct numeric
// range for other Steam entries so library and ranking IDs stay compatible.
const offset = 1_000_000_000;
const rawgIds = new Map(Object.entries(ids).map(([id, app]) => [app, Number(id)]));
export function steamId(id: number) {
  return id > offset ? id - offset : (ids as Record<number,number>)[id];
}

interface Entry { app: number; name: string; image: string }
export interface SteamDetails extends Entry {
  description: string; features: string[]; genres: string[]; platforms: string[];
  developers: string[]; publishers: string[]; release?: string; score?: number;
  minimum: string; recommended: string; languages: string; achievements?: number;
  shots: {thumb: string; full: string}[];
}

async function request<T>(query:string, signal:AbortSignal):Promise<T> {
  const response = await fetch("/api/steam?" + query, {signal});
  if (!response.ok) throw Error("Steam unavailable");
  return response.json();
}

export async function steamCatalog(q:string, signal:AbortSignal) {
  const entries = await request<Entry[]>("q=" + encodeURIComponent(q), signal);
  const results:GameItem[] = entries.map(item => ({
    id: rawgIds.get(item.app) ?? offset + item.app,
    name: item.name, background_image: item.image,
    parent_platforms:[{platform:{name:"PC"}}],
  }));
  return {results, more:false};
}

export async function steamDetails(id:number, signal:AbortSignal) {
  let app = steamId(id);
  if (!app) {
    const res = await fetch("https://api.rawg.io/api/games/"+id+"/stores?key="+RAWG_API_KEY,{signal});
    if (!res.ok) return null;
    const data = await res.json();
    const url = data.results?.find((s:{store_id:number})=>s.store_id===1)?.url;
    app = Number(url?.match(/^https?:\/\/store\.steampowered\.com\/app\/(\d+)/)?.[1]);
  }
  return app ? request<SteamDetails>("app="+app,signal) : null;
}

export function steamGame(id:number, data:SteamDetails) {
  return {
    id, name:data.name, description:data.description, background_image:data.image,
    genres:data.genres.map((name,id)=>({name,id})),
    platforms:data.platforms.map((os,id)=>({platform:{id,name:os==="mac"?"macOS":os==="linux"?"Linux":"Windows"}})),
    developers:data.developers.map(name=>({name})), publishers:data.publishers.map(name=>({name})),
    metacritic:data.score,
  };
}
