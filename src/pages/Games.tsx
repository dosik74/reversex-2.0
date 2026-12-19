import { steamCatalog } from "@/utils/steam";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Bookmark, Check, ChevronLeft, ChevronRight, Gamepad2, Pause, Play, SlidersHorizontal, Star, Trophy, X } from "lucide-react";
import CinemaNav from "@/components/CinemaNav";
import CatalogSearch from "@/components/CatalogSearch";
import GameQuickPick from "@/components/GameQuickPick";
import { Score } from "@/components/ui/Score";
import { gameStatuses, type GameItem } from "@/utils/gameItem";
import { GameSave, GameTop } from "@/components/GameActions";
import { useBookmarks } from "@/context/BookmarkContext";
import { gameGenreRu, RAWG_API_KEY } from "@/utils/rawgApi";
import { useScrollRestore } from "@/hooks/useScrollRestore";
import "./games.css";

const genres = {4:"Экшен",3:"Приключения",5:"РПГ",2:"Шутеры",10:"Стратегии",14:"Симуляторы",1:"Гонки",15:"Спорт",7:"Головоломки",6:"Файтинги",51:"Инди"};
const platforms = {1:"PC",2:"PlayStation",3:"Xbox",7:"Nintendo",4:"iOS",8:"Android"};
const tabs = ["В тренде","Топ 1000","Новинки","Steam"];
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
  const cacheKey = "rx:games:popular:v2";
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
    results: data.results.map(({id,name,background_image,rating,released,genres,parent_platforms,ratings_count}:GameItem) =>
      ({id,name,background_image,rating,released,genres,parent_platforms,ratings_count})),
    more: !!data.next,
  };
  if (firstPage && result.results.length) {
    try { sessionStorage.setItem(cacheKey,JSON.stringify({expires:Date.now()+300000,data:result})); }
    catch { /* Keep the in-memory query result. */ }
  }
  return result;
}

const notes:Record<number,string> = {
  28:"Америка, 1899 год. После неудачного ограбления банда Ван дер Линде уходит от погони. Артуру Моргану предстоит решить, кому он ещё может доверять.",
  3328:"Геральт отправляется на поиски Цири. По пути его ждут контракты на чудовищ, дворцовые интриги и решения, последствия которых проявятся много часов спустя.",
  4200:"Ставьте порталы на стены и потолок, меняйте направление полёта и ищите выход из испытательных камер. Для двоих есть отдельная кооперативная кампания.",
  3498:"Три героя, один Лос-Сантос. Переключайтесь между персонажами, собирайте команду и планируйте ограбления в открытом мире.",
  58175:"Кратос и его сын Атрей отправляются в путь через земли скандинавских богов, чтобы исполнить последнюю волю матери мальчика.",
};

function Showcase({games,paused,toggle}:{games:GameItem[];paused:boolean;toggle:()=>void}) {
  const [index,setIndex] = useState(0);
  const [visible,setVisible]=useState(false);
  const [focused,setFocused]=useState(false);
  const box=useRef<HTMLElement>(null);
  const picks = [...new Set([...featuredIds.map(id=>games.find(g=>g.id===id)),...games])]
    .filter((game): game is GameItem=>!!game?.background_image).slice(0,5);
  const playing=visible&&!paused&&!focused;
  const touch=useRef(0);
  useEffect(()=>{
    const el=box.current;
    if(!el)return;
    const observer=new IntersectionObserver(([v])=>setVisible(v.isIntersecting));
    observer.observe(el);
    return ()=>observer.disconnect();
  },[picks.length]);
  useEffect(()=>{
    if(!playing||picks.length<2)return;
    const timer=setTimeout(()=>setIndex(i=>(i+1)%picks.length),8000);
    return ()=>clearTimeout(timer);
  },[playing,index,picks.length]);
  if (!picks.length) return null;
  const current = index % picks.length;
  const game=picks[current];
  return <section ref={box} className="gx-show" aria-label="Выбор игры"
    onTouchStart={e=>{touch.current=e.touches[0].clientX;}}
    onTouchEnd={e=>{
      const dx=e.changedTouches[0].clientX-touch.current;
      if(Math.abs(dx)>65)setIndex((current+picks.length+(dx<0?1:-1))%picks.length);
    }}
    onFocus={e=>setFocused(!e.target.closest(".gx-slides"))}
    onBlur={()=>setFocused(false)}>
    <div className="gx-back"><Picture game={game} wide/></div>
    {visible&&!paused&&<video className="gx-film" autoPlay loop muted playsInline aria-hidden="true" src="/games-embers.mp4"/>}
    <div className="gx-copy">
      <div className="gx-pick"><Gamepad2 size={17}/>В центре внимания</div>
      <div key={game.id} className="gx-intro">
        <h2>{game.name}</h2>
        <div className="gx-facts">
          {!!game.rating && <Score value={game.rating} source="RAWG" max={5}/>}
          {!!game.ratings_count && <small>{game.ratings_count.toLocaleString("ru-RU")} оценок</small>}
          <strong>{game.released?.slice(0,4)}</strong>
          {game.genres?.slice(0,2).map(g=><em key={g.name}>{gameGenreRu(g.name)}</em>)}
        </div>
        <p>{notes[game.id]||game.parent_platforms?.map(p=>p.platform.name).join(" · ")}</p>
      </div>
      <div className="gx-actions">
        <Link to={"/game/"+game.id}>Подробнее</Link>
        <GameTop game={game}/><GameSave game={game} compact/>
      </div>
    </div>
    <div className="gx-slides">
      <button aria-label={paused?"Включить анимацию":"Приостановить анимацию"} onClick={toggle}>{paused?<Play size={15}/>:<Pause size={15}/>}</button>
      <button aria-label="Предыдущая игра" onClick={()=>setIndex((current+picks.length-1)%picks.length)}><ChevronLeft size={17}/></button>
      {picks.map((g,i)=><button key={g.id} aria-label={g.name} title={g.name} aria-pressed={i===current} onClick={()=>setIndex(i)}>
        <svg viewBox="0 0 32 6" preserveAspectRatio="none" aria-hidden="true"><rect width="32" height="6" rx="3" fill="currentColor"/>
          {i===current&&playing&&<rect className="gx-progress" width="32" height="6" rx="3" fill="#ffbe20"/>}
        </svg>
      </button>)}
      <button aria-label="Следующая игра" onClick={()=>setIndex((current+1)%picks.length)}><ChevronRight size={17}/></button>
    </div>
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
  const search=useRef<HTMLDivElement>(null);
  const [quick,setQuick]=useState(false);
  const [filters,setFilters]=useState(false);
  const [paused,setPaused]=useState(()=>{
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)return true;
    try{return localStorage.getItem("gx-paused")==="true";}catch{return false;}
  });
  const [term,setTerm]=useState("");
  const [q,setQ]=useState("");
  const [tab,setTab]=useState(0);
  const [genre,setGenre]=useState("");
  const [platform,setPlatform]=useState("");
  const [status,setStatus]=useState("");
  const mine=tab===tabs.length;
  const steam=tab===3;
  useEffect(()=>{
    const timer=setTimeout(()=>setQ(term.trim()),250);
    return ()=>clearTimeout(timer);
  },[term]);
  useEffect(()=>{
    function focus(e:KeyboardEvent) {
      if(e.key==="/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector("input:focus,textarea:focus,[contenteditable]:focus")) {
        e.preventDefault();search.current?.querySelector("input")?.focus();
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
    queryKey:steam?["steam-games",q]:["rawg-games",key], initialPageParam:1, enabled:!mine, staleTime:300000,
    queryFn:({pageParam,signal})=>steam?steamCatalog(q,signal):getGames(key,pageParam,signal),
    getNextPageParam:(last,pages)=>last.more && (tab!==1||pages.length<25)?pages.length+1:undefined,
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
  const showcase=tab===0 && !q && !genre && !platform;
  const [featured,setFeatured]=useState<GameItem[]>([]);
  useEffect(()=>{
    if(showcase&&catalog.data)setFeatured(catalog.data.pages[0].results);
  },[showcase,catalog.data]);
  const [grid,setGrid]=useState(false);
  const rails=useMemo(()=>{
    const remaining=new Set(games.slice(10));
    const rows=Object.values(genres).map(label=>{
      const items=[...remaining].filter(g=>g.genres?.some(item=>gameGenreRu(item.name)===label)).slice(0,12);
      if(items.length<4)return null;
      items.forEach(item=>remaining.delete(item));
      return {label,items};
    }).filter(Boolean);
    if(remaining.size)rows.push({label:"Ещё игры",items:[...remaining]});
    return rows;
  },[games]);
  const toggleMotion=()=>{
    setPaused(!paused);
    try {localStorage.setItem("gx-paused",String(!paused));} catch { /* session-only preference */ }
  };
  const quickGames=mine?featured:games;
  function reset() {setTerm("");setQ("");setGenre("");setPlatform("");setStatus("");setTab(0);}
  return <div className="gx container mx-auto px-4 py-8" data-paused={paused}>
    <h1 className="sr-only">Игры</h1>
    <CinemaNav active="games" onQuickPick={()=>setQuick(true)}/>
    {quick&&<GameQuickPick games={quickGames} busy={catalog.isFetching} close={()=>setQuick(false)}
      more={!mine&&catalog.hasNextPage?()=>catalog.fetchNextPage():undefined}/>}
    {!steam&&featured.length>0?<Showcase games={featured} paused={paused||quick} toggle={toggleMotion}/>:
      waiting&&showcase&&<div className="gx-show gx-skeleton"/>}
    <div className="gx-tools mt-5 rounded-2xl border border-border/70 bg-card/70 backdrop-blur px-3.5 py-3 dark:bg-white/[0.02]">
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-start">
        <div ref={search} className="gx-search-wrap flex-1 min-w-0">
          <CatalogSearch value={term} onChange={setTerm} resultPath="/game/" placeholder={mine?"Поиск в моих играх":steam?"Поиск в Steam…":"Поиск игр..."}
            preview={q===term.trim()&&!waiting?{error:!mine&&catalog.isError,items:games.slice(0,5).map(g=>({
              id:g.id,title:g.name,year:g.released?.slice(0,4)||"",poster:artwork(g.background_image)||"",
            }))}:undefined}>
            {term?<button className="gx-clear" aria-label="Очистить" onClick={()=>{setTerm("");setQ("");}}><X size={18}/></button>:<kbd>/</kbd>}
          </CatalogSearch>
        </div>
        <nav aria-label="Каталог игр" className="max-w-full overflow-x-auto inline-flex items-center gap-1 p-1 rounded-full bg-muted/70 border border-border dark:bg-white/[0.04] dark:border-white/[0.08] self-start">
          {tabs.map((name,i)=><button className="px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap" aria-pressed={i===tab} key={name} onClick={()=>setTab(i)}>{name}</button>)}
        </nav>
      </div>
      <div className="gx-options">
        <button aria-pressed={mine} onClick={()=>setTab(mine?0:tabs.length)}><Bookmark size={15}/>Мои игры{userId?" · "+library.length:""}</button>
        {!steam&&<button aria-expanded={filters} onClick={()=>setFilters(!filters)}><SlidersHorizontal size={15}/>Фильтры{(mine?status:genre||platform)&&" •"}</button>}
        <Link className="gx-list" to={userId?"/top50?cat=game":"/auth"}><Trophy size={15}/>Мой Топ-50</Link>
        <button className="gx-random" disabled={!games.length} onClick={()=>navigate("/game/"+games[Math.floor(Math.random()*games.length)].id)}>
          <span className="gx-pad" aria-hidden="true"/>Случайная игра
        </button>
        <small>{games.length} {mine?"в подборке":"в каталоге"}</small>
      </div>
      {!steam&&filters&&<div className="gx-filters">
        {mine ? <select value={status} aria-label="Статус игры" onChange={e=>setStatus(e.target.value)}>
          <option value="">Все статусы</option>{Object.entries(gameStatuses).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select> : <>
          <select value={platform} aria-label="Платформа" onChange={e=>setPlatform(e.target.value)}>
            <option value="">Все платформы</option>{Object.entries(platforms).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select>
          <select value={genre} aria-label="Жанр" onChange={e=>setGenre(e.target.value)}>
            <option value="">Все жанры</option>{Object.entries(genres).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select>
        </>}
        <button onClick={()=>{setGenre("");setPlatform("");setStatus("");}}>Сбросить</button>
      </div>}
    </div>
    <div id="catalog-search-results" tabIndex={-1} aria-busy={waiting}>
      {steam&&<div className="gx-heading"><h2>{q?"Результаты Steam":"Популярное, новинки и скидки Steam"}</h2></div>}
      {showcase&&games.length>0&&<>
        <div className="gx-heading"><h2>Топ-10 по популярности</h2>
          <button onClick={()=>setGrid(!grid)}>{grid?"Подборки":"Все игры"}</button></div>
        {!grid&&<div className="gx-ranking kp-scroll">{games.slice(0,10).map((game,i)=>
          <div key={game.id}><b aria-hidden="true">{i+1}</b><Tile game={game}/></div>)}</div>}
      </>}
      {showcase&&!grid&&!waiting?rails.map(row=>row&&<section key={row.label}>
        <div className="gx-heading"><h2>{row.label}</h2></div>
        <div className="gx-rail kp-scroll">{row.items.map(game=><Tile key={game.id} game={game}/>)}</div>
      </section>):<div className="gx-grid">
        {waiting?Array.from({length:8},(_,i)=><div key={i} className="gx-skeleton"/>):games.map(game=><Tile key={game.id} game={game}/>)}
      </div>}
    </div>
    <div className="gx-footer">
      {!mine && catalog.isError ? <><p>Не удалось загрузить игры</p><button onClick={()=>catalog.data?catalog.fetchNextPage():catalog.refetch()}>Повторить</button>
        <button onClick={()=>setTab(steam?0:3)}>{steam?"Открыть RAWG":"Открыть Steam"}</button></> :
      !waiting && !games.length ? mine && !userId ? <Link to="/auth">Войти, чтобы видеть свои игры</Link> :
      <><p>{mine&&!library.length?"Здесь появятся игры из закладок":"Игры не найдены"}</p><button onClick={reset}>К каталогу</button></> :
      !mine && catalog.hasNextPage && <button disabled={catalog.isFetchingNextPage} onClick={()=>catalog.fetchNextPage()}>{catalog.isFetchingNextPage?"Загрузка…":"Показать ещё"}</button>}
      <a href={steam?"https://store.steampowered.com/":"https://rawg.io/"} target="_blank" rel="noreferrer">Данные и изображения {steam?"Steam":"RAWG"}</a>
    </div>
  </div>;
}
