import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import supabase from '@/lib/supabase';
import { collectLibrary, localPlayback, savedTitles } from '@/utils/quickPickIndex';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUp, BookmarkPlus, Check, Eye, Layers, Loader2, RotateCcw, SkipForward, X } from 'lucide-react';
import { toast } from 'sonner';
import { useBookmarks, type QuickBookmark } from '@/context/BookmarkContext';
import { discoverQuickPick } from '@/utils/tmdbApi';
import { resolveImdbRatings } from '@/utils/imdbBatch';
import { Score } from '@/components/ui/Score';
import './quick-pick.css';

type Card = Awaited<ReturnType<typeof discoverQuickPick>>['cards'][number];
const modes = ['Всё','Фильмы','Сериалы','Аниме'];
const actions = [
  {id:'hide',label:'Неинтересно',icon:X,arrow:ArrowLeft,key:'ArrowLeft'},
  {id:'planned',label:'В планах',icon:BookmarkPlus,arrow:ArrowUp,key:'ArrowUp'},
  {id:'watched',label:'Смотрел',icon:Check,arrow:ArrowRight,key:'ArrowRight'},
] as const;
type Choice = typeof actions[number]['id'] | 'skip';
type Step = {card:Card; choice:Choice; mode:number; decade:number; undo?:()=>Promise<void>};
const genres:Record<number,string>={28:'Боевик',12:'Приключения',16:'Анимация',35:'Комедия',80:'Криминал',99:'Документальный',18:'Драма',10751:'Семейный',14:'Фэнтези',36:'История',27:'Ужасы',10402:'Музыка',9648:'Детектив',10749:'Мелодрама',878:'Фантастика',53:'Триллер',10752:'Военный',37:'Вестерн',10759:'Приключения',10765:'Фантастика',10768:'Военный'};
const draftKey='rx-pick-draft';
function read<T>(key:string):T[] {
  try {const data=JSON.parse(localStorage.getItem(key) || '[]');return Array.isArray(data)?data:[];}
  catch {return [];}
}
function store(key:string, items:unknown[]) {
  try {localStorage.setItem(key,JSON.stringify(items));}
  catch { toast.error('Не удалось записать данные в браузер'); }
}

export default function QuickPick(){
  const {userId,loading}=useBookmarks();
  return <div className="qp">{!userId && loading ? <Loader2 className="mx-auto animate-spin"/> : <Deck key={userId||'guest'} />}</div>;
}

type LibraryRow = {id:string;content_id:string;content_type:string;title:string;release_year:string|null;notes:string|null;genre:string|null};
type Played = {id:string;contentType:string;contentId:string};

async function loadLibrary(uid:string,signal:AbortSignal){
  const bookmarks = collectLibrary<LibraryRow>(async (after,limit)=>{
    let query=supabase.from('content_bookmarks')
      .select('id,content_type,content_id,title,release_year,notes,genre',after?{}:{count:'exact'})
      .eq('user_id',uid).neq('content_type','game').order('id').limit(limit);
    if(after) query=query.gt('id',after);
    const {data,error,count}=await query.abortSignal(signal);
    if(error)throw error;
    return {rows:data??[],count};
  },500);

  // One episode excludes the whole series. Advancing by TMDB id also skips
  // further episodes of a series split across two pages.
  const played = (kind:'movie'|'tv')=>collectLibrary<Played>(async (after,limit)=>{
    let query=supabase.from('playback_history')
      .select('tmdb_id',after?{}:{count:'exact'})
      .eq('user_id',uid).eq('kind',kind).or('finished.eq.true,seconds.gt.0')
      .order('tmdb_id').limit(limit);
    if(after) query=query.gt('tmdb_id',Number(after));
    const {data,error,count}=await query.abortSignal(signal);
    if(error)throw error;
    const rows=(data??[]).map(row=>({id:String(row.tmdb_id),contentType:kind,contentId:String(row.tmdb_id)}));
    return {rows,count};
  },500);
  const [saved,movies,series]=await Promise.all([bookmarks,played('movie'),played('tv')]);
  return {saved,played:[...movies,...series]};
}

function backdrop(card:Card){
  const url=card.backdrop||card.poster;
  return window.matchMedia('(max-width: 767px)').matches ? url.replace('/w1280/','/w780/') : url;
}

function Deck(){
  const {userId,bookmarks,addNewBookmarks,undoNewBookmark}=useBookmarks();
  const client=useQueryClient();
  const libraryKey=['quick-pick-library',userId];
  const library=useQuery({
    queryKey:libraryKey,enabled:!!userId,retry:1,gcTime:0,refetchOnWindowFocus:'always',
    queryFn:({signal})=>loadLibrary(userId!,signal)
  });
  const checking=!!userId && (!library.data || library.isFetching || library.isError);
  const known=useMemo(()=>savedTitles([
    ...bookmarks.filter(b=>b.userId===userId),
    ...(library.data?.saved??[]).map(b=>({contentType:b.content_type,contentId:b.content_id,title:b.title,
      releaseYear:b.release_year,notes:b.notes,genre:b.genre}))
  ]),[bookmarks,userId,library.data]);
  const [local,setLocal]=useState(()=>localPlayback(userId));
  const played=useMemo(()=>savedTitles([...local,...(library.data?.played??[])]),[local,library.data]);
  const hiddenKey='rx-pick-hidden-'+(userId||'guest');
  const [hidden,setHidden]=useState(()=>read<string>(hiddenKey));
  const [draft,setDraft]=useState(()=>read<QuickBookmark>(draftKey));
  useEffect(()=>{
    function sync(event:StorageEvent){
      if(event.key===hiddenKey)setHidden(read<string>(hiddenKey));
      if(event.key===draftKey)setDraft(read<QuickBookmark>(draftKey));
      if(event.key==='rx-playback-progress:'+(userId||'guest'))setLocal(localPlayback(userId));
      if(userId && event.key==='rx_public_bookmarks_'+userId)
        void client.invalidateQueries({queryKey:['quick-pick-library',userId]});
    }
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[client,hiddenKey,userId]);
  const [mode,setMode]=useState(0);
  const [decade,setDecade]=useState(0);
  const [sortImdb,setSortImdb]=useState(()=>{try{return localStorage.getItem('rx-pick-sort-imdb')==='1';}catch{return false;}});
  useEffect(()=>{try{localStorage.setItem('rx-pick-sort-imdb',sortImdb?'1':'0');}catch{}},[sortImdb]);
  const [history,setHistory]=useState<Step[]>([]);
  const [busy,setBusy]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [direction,setDirection]=useState<Choice>('skip');
  const [hint,setHint]=useState<Choice>();
  const reduced=useReducedMotion();
  const feed=useInfiniteQuery({
    queryKey:['quick-pick',mode,decade],
    initialPageParam:1,
    retry:1,staleTime:600000,
    queryFn:async ({pageParam,signal})=>{
      const pages=await Promise.all((['movie','tv'] as const)
        .filter(t=>mode===1?t==='movie':mode===2?t==='tv':true)
        .map(t=>discoverQuickPick(t,pageParam,decade,mode===3,signal)));
      const cards:Card[]=[];
      for(let i=0;i<Math.max(...pages.map(p=>p.cards.length));i++)
        for(const p of pages) if(p.cards[i]) cards.push(p.cards[i]);
      return {cards,next:pages.some(p=>p.pages>pageParam)?pageParam+1:undefined};
    },
    getNextPageParam:p=>p.next
  });
  const available=useMemo(()=>feed.data?.pages.flatMap(p=>p.cards).filter(c=>!known(c)&&!played(c))??[],[feed.data,known,played]);
  const deck=useMemo(()=>{
    if(checking)return [];
    const seen=new Set([...hidden,...history.map(h=>h.card.key)]);
    draft.forEach(d=>seen.add(d.content_type+':'+d.content_id));
    return available.filter(c=>{
      if(seen.has(c.key)) return false;
      seen.add(c.key);return true;
    });
  },[hidden,history,draft,available,checking]);
  const deckWindow=deck.slice(0,48);
  const deckWindowKey=deckWindow.map(c=>c.key).join(',');
  const imdbQuery=useQuery({
    queryKey:['quick-pick-imdb',deckWindowKey],
    enabled:sortImdb&&deckWindow.length>0,
    staleTime:3600000,retry:1,
    queryFn:({signal})=>resolveImdbRatings(deckWindow.map(c=>({key:c.key,kind:c.kind,id:c.id})),signal),
  });
  const [imdbRatings,setImdbRatings]=useState<Record<string,number|null>>({});
  useEffect(()=>{ if(imdbQuery.data) setImdbRatings(prev=>({...prev,...imdbQuery.data})); },[imdbQuery.data]);
  const sortedDeck=useMemo(()=>{
    if(!sortImdb) return deck;
    return deck.map((c,i)=>({c,i})).sort((a,b)=>{
      const ra=imdbRatings[a.c.key]??null, rb=imdbRatings[b.c.key]??null;
      if(ra!=null||rb!=null){ if(ra==null)return 1; if(rb==null)return -1; if(ra!==rb)return rb-ra; }
      if(a.c.rating!==b.c.rating)return b.c.rating-a.c.rating;
      return a.i-b.i;
    }).map(x=>x.c);
  },[deck,sortImdb,imdbRatings]);
  const card=sortedDeck[0], next=sortedDeck[1];
  const {hasNextPage,isFetching,isError,fetchNextPage}=feed;
  useEffect(()=>{
    if(!checking && deck.length<7 && hasNextPage && !isFetching && !isError) void fetchNextPage();
  },[checking,deck.length,hasNextPage,isFetching,isError,fetchNextPage]);
  useEffect(()=>{
    if(!next)return;
    const lowData=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData;
    for(const url of new Set(lowData?[next.poster]:[next.poster,backdrop(next)]))new Image().src=url;
  },[next]);
  useEffect(()=>{setExpanded(false);setHint(undefined);},[card?.key]);
  function changeDraft(items:QuickBookmark[]){setDraft(items);store(draftKey,items);}
  function changeHidden(items:string[]){setHidden(items);store(hiddenKey,items);}
  function decide(choice:Choice){
    if(!card||busy)return;
    setHint(undefined);setDirection(choice);
    const step:Step={card,choice,mode,decade};
    if(choice==='hide')changeHidden([...hidden,card.key]);
    if(choice==='planned'||choice==='watched'){
      const item:QuickBookmark={content_type:card.kind,content_id:card.id,title:card.title,poster_url:card.poster,
        ...(card.anime ? {genre:"Аниме"} : {}), release_year:card.year||null,external_rating:card.rating,synopsis:card.overview,status:choice};
      if(!userId)changeDraft([...draft,item]);
      else {
        const saved=addNewBookmarks([item]).then(rows=>rows[0]).catch(()=>{
          setHistory(prev=>prev.filter(h=>h!==step));
          toast.error('Не удалось сохранить «'+card.title+'». Карточка возвращена.');
          return undefined;
        });
        step.undo=async()=>{const row=await saved;if(row){
          await undoNewBookmark(row);
          await client.cancelQueries({queryKey:libraryKey});
          client.setQueryData<Awaited<ReturnType<typeof loadLibrary>>>(libraryKey,prev=>
            prev && {...prev,saved:prev.saved.filter(b=>b.id!==row.id)});
        }};
      }
    }
    setHistory(prev=>[...prev,step]);
  }
  async function undo(){
    const last=history.at(-1);
    if(!last||busy)return;
    setBusy(true);
    try {
      await last.undo?.();
      if(last.choice==='hide')changeHidden(hidden.filter(k=>k!==last.card.key));
      if(!userId && ['planned','watched'].includes(last.choice))
        changeDraft(draft.filter(d=>d.content_type+':'+d.content_id!==last.card.key));
      setMode(last.mode);setDecade(last.decade);setDirection('skip');
      setHistory(prev=>prev.filter(h=>h!==last));
    } catch {toast.error('Не удалось отменить. Проверьте закладки.');}
    finally {setBusy(false);}
  }
  async function transfer(){
    setBusy(true);
    try {
      const missing=draft.filter(d=>!known({kind:d.content_type,id:d.content_id,title:d.title,year:d.release_year??''}));
      const added=missing.length?await addNewBookmarks(missing):[];
      changeDraft([]);toast.success('Добавлено в закладки: '+added.length);
    } catch {toast.error('Не удалось перенести черновик. Он сохранён в браузере.');}
    finally {setBusy(false);}
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(expanded||e.altKey||e.metaKey||e.ctrlKey||e.repeat||e.target instanceof HTMLInputElement)return;
      const action=actions.find(a=>a.key===e.key);
      if(action){e.preventDefault();decide(action.id);}
      else if(e.key==='ArrowDown'){e.preventDefault();decide('skip');}
      else if(e.key==='Backspace'){e.preventDefault();void undo();}
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  const saved=history.filter(h=>h.choice==='watched').length;
  const planned=history.filter(h=>h.choice==='planned').length;
  return <>
    <div className="qp-head">
      <h1>Быстрый разбор</h1>
      <Link to="/bookmarks"><Layers size={17}/> Закладки</Link>
    </div>
    <div className="qp-filters">
      {[modes,[0,2020,2010,2000,1990,1980]].map((group,index)=>
        <div key={index} role="group" aria-label={index?'Десятилетие':'Тип'}>
          {group.map((v,i)=><button key={v} aria-pressed={index?decade===v:mode===i}
            onClick={()=>index?setDecade(Number(v)):setMode(i)}>{index?(v?v+'-е':'Все годы'):v}</button>)}
        </div>)}
      <div role="group" aria-label="Сортировка">
        <button aria-pressed={sortImdb} onClick={()=>setSortImdb(v=>!v)} title="Сначала карточки с высоким рейтингом IMDb">
          {sortImdb&&imdbQuery.isFetching?<Loader2 className="animate-spin" size={14}/>:null}Сначала IMDb
        </button>
      </div>
    </div>
    <div className="qp-stage">
      <AnimatePresence initial={false} custom={direction}>
      {card?<motion.article key={card.key} custom={direction}
        initial={{opacity:0,scale:reduced?1:.975}} animate={{opacity:1,scale:1}}
        variants={{out:(dir:Choice)=>({opacity:0,x:reduced?0:dir==='hide'?-280:dir==='watched'?280:0,y:!reduced&&dir==='planned'?-200:0})}}
        exit="out" transition={{duration:reduced?0:.19}}
        drag={busy?false:true} dragConstraints={{left:0,right:0,top:0,bottom:0}} dragElastic={.65} dragMomentum={false}
        onDrag={(_,info)=>{const {x,y}=info.offset;setHint(Math.max(Math.abs(x),Math.abs(y))<36?undefined:gesture(x,y));}}
        onDragEnd={(event,info)=>{
          setHint(undefined);
          if(event.type.includes('cancel')) return;
          const {x,y}=info.offset;
          const distance=Math.max(Math.abs(x),Math.abs(y));
          if(distance>=Math.min(70,window.innerWidth*.15))decide(gesture(x,y));
        }}>
        <img className="qp-scene" src={backdrop(card)} decoding="async" draggable={false} alt=""/>
        <img className="qp-poster" src={card.poster} decoding="async" draggable={false} alt=""/>
        <div className="qp-info" aria-live="polite">
          <div className="qp-meta">{card.kind==='movie'?'Фильм':'Сериал'} · {card.year} <Score value={card.rating} source="TMDB"/>{sortImdb&&imdbRatings[card.key]!=null&&<Score value={imdbRatings[card.key]!} source="IMDb"/>}</div>
          <h2>{card.title}</h2>
          <div className="qp-genres">{card.genres.map(i=>genres[i]).filter(Boolean).slice(0,3).join('  ·  ')}</div>
          {card.overview && <button onClick={()=>setExpanded(true)} className="qp-synopsis">{card.overview}</button>}
        </div>
        {hint && <strong className={'qp-hint '+hint}>{actions.find(a=>a.id===hint)?.label||'Пропустить'}</strong>}
      </motion.article>:<div className="qp-empty" key="empty">
        {checking ? (library.isError ? <><p>Не удалось проверить закладки и историю просмотров</p><button onClick={()=>library.refetch()}>Повторить</button></> : <><Loader2 className="animate-spin"/>Проверяем закладки и историю просмотров…</>) : feed.isError?<><p>Не удалось загрузить подборку</p><button onClick={()=>feed.hasNextPage?feed.fetchNextPage():feed.refetch()}>Повторить</button></>:
        feed.isPending||feed.hasNextPage?<Loader2 aria-label="Загрузка" className="animate-spin"/>:<p>В этой подборке всё разобрано. Попробуйте другие годы.</p>}
      </div>}
      </AnimatePresence>
    </div>
    <div className="qp-actions" aria-label="Свайп влево, вверх или вправо">
      {actions.map(({id,label,icon:Icon,arrow:Arrow})=><button disabled={!card||busy} className={id} data-hint={hint===id} key={id} onClick={()=>decide(id)}>
        <Icon/>{label}<kbd><Arrow size={15}/></kbd></button>)}
    </div>
    <div className="qp-tools">
      <button disabled={!history.length||busy} title="Backspace" onClick={undo}><RotateCcw/>Отменить</button>
      <span aria-live="polite" title="За этот разбор"><Eye/><span className="sr-only">Смотрел</span>{saved} <BookmarkPlus/><span className="sr-only">В планах</span>{planned}</span>
      <button disabled={!card||busy} title="Стрелка вниз" onClick={()=>decide('skip')}>Пропустить<SkipForward/></button>
    </div>
    {(!userId || draft.length>0) && <div className="qp-note">
      {draft.length>0 && <details className="qp-draft">
        <summary>Черновик в браузере · {draft.length}</summary>
        {draft.map(item=>{
          const key=item.content_type+':'+item.content_id;
          return <div key={key}>
            <img src={item.poster_url} alt="" loading="lazy"/>
            <span>{item.title} <small>{item.release_year} · {item.status==='watched'?'Смотрел':'В планах'}</small></span>
            <button disabled={busy} aria-label={'Убрать из черновика: '+item.title} onClick={()=>{
              changeDraft(draft.filter(d=>d!==item));
              setHistory(prev=>prev.filter(h=>h.card.key!==key));
            }}><X size={18}/></button>
          </div>;
        })}
      </details>}
      {!userId && <p>{draft.length?'':'Выбор сохранится в этом браузере. '} <Link to="/auth?from=quick-pick">Войти и перенести в закладки</Link></p>}
      {userId && draft.length>0 && <button disabled={busy||checking} onClick={transfer}>Перенести из черновика в закладки ({draft.length})</button>}
    </div>}
    {expanded && card && <dialog ref={el=>{if(el&&!el.open)el.showModal();}} onClose={()=>setExpanded(false)} className="qp-dialog">
      <button onClick={()=>setExpanded(false)} aria-label="Закрыть"><X/></button><h2>{card.title}</h2><p>{card.overview}</p>
    </dialog>}
  </>;
}

function gesture(x:number,y:number):Choice{
  return Math.abs(y)>Math.abs(x)?(y<0?'planned':'skip'):(x<0?'hide':'watched');
}
