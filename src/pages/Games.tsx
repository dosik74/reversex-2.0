import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Gamepad2, Search, Shuffle, Star, Trophy, X } from "lucide-react";
import { gameStatuses, type GameItem } from "@/utils/gameItem";
import { GameSave, GameTop } from "@/components/GameActions";
import { useBookmarks } from "@/context/BookmarkContext";
import { gameGenreRu, RAWG_API_KEY } from "@/utils/rawgApi";
import { useScrollRestore } from "@/hooks/useScrollRestore";
import "./games.css";

const genres = {4:"Экшен",3:"Приключения",5:"РПГ",2:"Шутеры",10:"Стратегии",14:"Симуляторы",1:"Гонки",15:"Спорт",7:"Головоломки",6:"Файтинги",51:"Инди"};
const platforms = {1:"PC",2:"PlayStation",3:"Xbox",7:"Nintendo",4:"iOS",8:"Android"};
const tabs = ["Популярные","Высокие оценки","Новинки","Мои игры"];
const featuredIds = [28,3328,4200,3498,58175];

function artwork(src?:string, wide=false) {
  return src?.replace("/media/games/",wide?"/media/resize/1280/-/games/":"/media/resize/640/-/games/");
}

function Picture({game,wide=false}:{game:GameItem;wide?:boolean}) {
  return game.background_image ? <img key={game.background_image} src={artwork(game.background_image,wide)}
    loading={wide?"eager":"lazy"} fetchPriority={wide?"high":"auto"} alt="" onError={e=>{
      if (e.currentTarget.src!==game.background_image) e.currentTarget.src=game.background_image!;
      else e.currentTarget.hidden=true;
    }}/> : <Gamepad2 size={48}/>;
}

function facts(game:GameItem) {
  return [game.released?.slice(0,4), ...(game.genres??[]).slice(0,2).map(g=>gameGenreRu(g.name))].filter(Boolean).join(" · ");
}

type Page = { results: GameItem[]; more: boolean };
async function getGames(params:string, page:number, signal:AbortSignal): Promise<Page> {
  const cacheKey = "rx:games:popular:v1";
  const firstPage = page===1 && params==="page_size=40&ordering=-added";
  if (firstPage) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
      if (saved?.expires>Date.now() && Array.isArray(saved.data?.results)) return saved.data;
    } catch { /* Storage is optional. */ }
  }
  const url = new URL("https://api.rawg.io/api/games");
  url.search = params;
  url.searchParams.set("key",RAWG_API_KEY);
  url.searchParams.set("page",String(page));
  const res = await fetch(url,{signal});
  if (!res.ok) throw Error("RAWG "+res.status);
  const data = await res.json();
  if (!Array.isArray(data.results)) throw Error("Нет каталога");
  const result = {
    results: data.results.map(({id,name,background_image,rating,released,genres,parent_platforms}:GameItem) =>
      ({id,name,background_image,rating,released,genres,parent_platforms})),
    more: !!data.next,
  };
  if (firstPage && result.results.length) {
    try { sessionStorage.setItem(cacheKey,JSON.stringify({expires:Date.now()+300000,data:result})); }
    catch { /* Keep the in-memory query result. */ }
  }
  return result;
}

function Showcase({games}:{games:GameItem[]}) {
  const [index,setIndex] = useState(0);
  const picks = [...new Set([...featuredIds.map(id=>games.find(g=>g.id===id)),...games])]
    .filter((game): game is GameItem=>!!game?.background_image).slice(0,5);
  if (!picks.length) return null;
  const current = index % picks.length;
  const game=picks[current];
  return <section className="gx-show" aria-label="Выбор игры">
    <div key={game.id} className="gx-back"><Picture game={game} wide/></div>
    <div className="gx-copy">
      <div className="gx-facts">{!!game.rating && <span><Star size={16} fill="currentColor"/>{game.rating.toFixed(2)} / 5</span>}{facts(game)}</div>
      <h2 key={game.id}>{game.name}</h2>
      <p>{game.parent_platforms?.map(p=>p.platform.name).join(" · ")}</p>
      <div className="gx-actions">
        <Link to={"/game/"+game.id}>Об игре <ArrowUpRight size={19}/></Link>
        <GameTop game={game}/><GameSave game={game}/>
      </div>
    </div>
    {picks.length>1 && <div className="gx-slides">
      <button aria-label="Предыдущая игра" onClick={()=>setIndex((current+picks.length-1)%picks.length)}><ChevronLeft/></button>
      {picks.map((g,i)=><button key={g.id} aria-label={g.name} title={g.name} aria-pressed={i===current} onClick={()=>setIndex(i)}><Picture game={g}/></button>)}
      <button aria-label="Следующая игра" onClick={()=>setIndex((current+1)%picks.length)}><ChevronRight/></button>
    </div>}
  </section>;
}

function Tile({game}:{game:GameItem}) {
  const {getBookmark}=useBookmarks();
  const saved=getBookmark("game",String(game.id));
  return <article className="gx-card">
    <Link to={"/game/"+game.id}>
      <div className="gx-photo"><Picture game={game}/>
        {!!game.rating && <span title="Оценка RAWG из 5"><Star size={13} fill="currentColor"/>{game.rating.toFixed(2)}</span>}
        {saved && <small><Check size={13}/>{gameStatuses[saved.status]}</small>}
      </div>
      <h3>{game.name}</h3><p>{facts(game)}</p>
    </Link>
    <div className="gx-buttons"><GameTop game={game} compact/><GameSave game={game} compact/></div>
  </article>;
}

export default function Games() {
  const {bookmarks,userId,loading}=useBookmarks();
  const navigate=useNavigate();
  const input=useRef<HTMLInputElement>(null);
  const [term,setTerm]=useState("");
  const [q,setQ]=useState("");
  const [tab,setTab]=useState(0);
  const [genre,setGenre]=useState("");
  const [platform,setPlatform]=useState("");
  const [status,setStatus]=useState("");
  const mine=tab===3;
  useEffect(()=>{
    const timer=setTimeout(()=>setQ(term.trim()),250);
    return ()=>clearTimeout(timer);
  },[term]);
  useEffect(()=>{
    function focus(e:KeyboardEvent) {
      if(e.key==="/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector("input:focus,textarea:focus,[contenteditable]:focus")) {
        e.preventDefault();input.current?.focus();
      }
    }
    window.addEventListener("keydown",focus);
    return ()=>window.removeEventListener("keydown",focus);
  },[]);
  const params=new URLSearchParams({page_size:"40"});
  if(q) params.set("search",q);
  if(genre) params.set("genres",genre);
  if(platform) params.set("parent_platforms",platform);
  if(tab===1) { params.set("ordering","-metacritic"); params.set("metacritic","75,100"); }
  else if(tab===2) {
    params.set("dates","2000-01-01,"+new Date().toISOString().slice(0,10));
    params.set("ordering","-released");
  } else if(!q) params.set("ordering","-added");
  const key=params.toString();
  const catalog=useInfiniteQuery({
    queryKey:["rawg-games",key], initialPageParam:1, enabled:!mine, staleTime:300000,
    queryFn:({pageParam,signal})=>getGames(key,pageParam,signal),
    getNextPageParam:(last,pages)=>last.more?pages.length+1:undefined,
    retry:1, refetchOnWindowFocus:false,
  });
  const library=useMemo(()=>bookmarks.filter(b=>b.contentType==="game"),[bookmarks]);
  const games=useMemo<GameItem[]>(()=>{
    if(mine) return library.filter(b=>(!status||b.status===status)&&b.title.toLowerCase().includes(q.toLowerCase()))
      .map(b=>({id:Number(b.contentId),name:b.title,background_image:b.posterUrl,released:b.releaseYear,
        rating:b.externalRating, genres:b.genre?.split(",").map(name=>({name:name.trim()}))}));
    return [...new Map(catalog.data?.pages.flatMap(p=>p.results).map(g=>[g.id,g])).values()];
  },[catalog.data,mine,q,status,library]);
  const waiting=mine?loading:catalog.isPending;
  useScrollRestore(waiting?50:0);
  const showcase=!mine && tab===0 && !q && !term.trim() && !genre && !platform;
  function reset() {setTerm("");setQ("");setGenre("");setPlatform("");setStatus("");setTab(0);}
  return <div className="gx">
    <header className="gx-nav">
      <h1>Игры</h1>
      <label className="gx-search"><Search size={18}/>
        <input ref={input} type="text" aria-label="Поиск игр" value={term} placeholder={mine?"Поиск в моих играх":"Поиск игр"} onChange={e=>setTerm(e.target.value)}
          onKeyDown={e=>{if(e.key==="Escape")setTerm("");if(e.key==="Enter")setQ(term.trim());}}/>
        {term?<button aria-label="Очистить" onClick={()=>setTerm("")}><X size={17}/></button>:<kbd>/</kbd>}
      </label>
      <button className="gx-random" disabled={!games.length} onClick={()=>navigate("/game/"+games[Math.floor(Math.random()*games.length)].id)}
        aria-label="Случайная игра" title="Случайная игра"><Shuffle size={18}/><span>Случайная игра</span></button>
      <Link className="gx-list" to={userId?"/top50?cat=game":"/auth"}><Trophy size={18}/>Мой Топ-50</Link>
    </header>
    {showcase && (waiting?<div className="gx-show gx-skeleton"/>:<Showcase games={games}/>)}
    <div className="gx-tools">
      <nav aria-label="Каталог игр">{tabs.map((name,i)=><button aria-pressed={i===tab} key={name}
        onClick={()=>setTab(i)}>{name}{i===3&&userId&&<sup>{library.length}</sup>}</button>)}</nav>
      {mine ? <select value={status} aria-label="Статус игры" onChange={e=>setStatus(e.target.value)}>
        <option value="">Все статусы</option>{Object.entries(gameStatuses).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select> : <div>
        <select value={platform} aria-label="Платформа" onChange={e=>setPlatform(e.target.value)}>
          <option value="">Все платформы</option>{Object.entries(platforms).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select>
        <select value={genre} aria-label="Жанр" onChange={e=>setGenre(e.target.value)}>
          <option value="">Все жанры</option>{Object.entries(genres).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select>
      </div>}
    </div>
    <div className="gx-grid" aria-busy={waiting}>
      {waiting ? Array.from({length:8},(_,i)=><div key={i} className="gx-skeleton"/>):games.map(game=><Tile key={game.id} game={game}/>)}
    </div>
    <div className="gx-footer">
      {!mine && catalog.isError ? <><p>Не удалось загрузить игры</p><button onClick={()=>catalog.data?catalog.fetchNextPage():catalog.refetch()}>Повторить</button></> :
      !waiting && !games.length ? mine && !userId ? <Link to="/auth">Войти, чтобы видеть свои игры</Link> :
      <><p>{mine&&!library.length?"Здесь появятся игры из закладок":"Игры не найдены"}</p><button onClick={reset}>К каталогу</button></> :
      !mine && catalog.hasNextPage && <button disabled={catalog.isFetchingNextPage} onClick={()=>catalog.fetchNextPage()}>{catalog.isFetchingNextPage?"Загрузка…":"Показать ещё"}</button>}
      <a href="https://rawg.io/" target="_blank" rel="noreferrer">Данные и изображения RAWG</a>
    </div>
  </div>;
}
