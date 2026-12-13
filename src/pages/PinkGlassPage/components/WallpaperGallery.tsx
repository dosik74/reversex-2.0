import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Heart, LoaderCircle, Play, Search, X } from 'lucide-react';
import { useGlobal } from '../context/GlobalContext';
import { saveVideo } from '../utils/db';
import { validateWallpaper, streamType } from '../utils/wallpaper';

interface Card { id:string; title:string; slug:string; poster:string; tags:string[] }
const base = 'https://motionbgs.com/';
const labels:Record<string,string> = {
  anime:'Аниме',nature:'Природа',games:'Игры',minecraft:'Minecraft',car:'Авто',space:'Космос',
  fantasy:'Фэнтези',tv:'Кино и ТВ',animal:'Животные',superhero:'Супергерои',cyberpunk:'Киберпанк',
  rain:'Дождь',japan:'Япония',sunset:'Закат',winter:'Зима',forest:'Лес',night:'Ночь',
  samurai:'Самураи',landscape:'Пейзажи',dragon:'Драконы',ocean:'Океан',mountain:'Горы',cat:'Коты',snow:'Снег'
};
const thumb = (card:Card) => base+'i/c/364x205/media/'+card.id+'/'+card.poster;
const clip = (card:Card) => base+'media/'+card.id+'/'+card.poster.split('.')[0]+'.960x540.mp4';
const storageKey = 'rx.br.wallpapers.motion.favorites';
function readFavorites(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(data) ? data.filter(k=>typeof k==='string') : [];
  } catch { return []; }
}

async function original(card:Card, signal:AbortSignal, progress:(n:number)=>void) {
  const parts:Blob[] = [];
  let size = 0, total = 0;
  do {
    const response = await fetch('/api/wallpapers?id='+card.id+'&part='+parts.length,{signal});
    const bytes = Number(response.headers.get('x-video-size'));
    if (!response.ok || !bytes || (total && bytes!==total)) throw Error();
    total = bytes;
    const part = await response.blob();
    if (!part.size || size+part.size>total) throw Error();
    parts.push(part);
    size += part.size;
    progress(Math.round(100*size/total));
  } while (size<total);
  return new File(parts,card.slug+'.mp4',{type:'video/mp4'});
}

export default function WallpaperGallery({back, close}:{back:()=>void; close:()=>void}) {
  const { settings, updateSettings } = useGlobal();
  const ru = settings.language === 'ru';
  const [favorites, setFavorites] = useState(readFavorites);
  const [category,setCategory] = useState('');
  const [query,setQuery] = useState('');
  const [cards,setCards] = useState<Card[]>([]);
  const [limit,setLimit] = useState(36);
  const [selected,select] = useState<Card>();
  const [progress,setProgress] = useState<number>();
  const [error,setError] = useState('');
  const [clipError,setClipError] = useState(false);
  const [status,setStatus] = useState<'loading'|'ready'|'failed'>('loading');
  const download = useRef<AbortController>();
  const busy = progress!==undefined;
  const saved = category==='saved';
  const reset = () => {select(undefined); setError(''); setClipError(false);};

  useEffect(()=>{
    const controller = new AbortController();
    fetch('/wallpapers-4k.json',{signal:controller.signal})
      .then(r=>r.json()).then((items:Card[])=>{
        if (!Array.isArray(items) || !items.length) throw Error();
        setCards(items);
        setStatus('ready');
      }).catch(()=>{if (!controller.signal.aborted) setStatus('failed');});
    return ()=>{controller.abort(); download.current?.abort();};
  },[]);

  async function apply() {
    if (!selected || busy) return;
    const controller = new AbortController();
    download.current = controller;
    setProgress(0);
    setError('');
    try {
      const file = await original(selected,controller.signal,setProgress).catch(err=>{
        if (controller.signal.aborted) throw err;
        return new File([selected.id], selected.slug, {type:streamType});
      });
      await validateWallpaper(file,ru,true);
      if (controller.signal.aborted) return;
      await saveVideo(file);
      updateSettings({customVideo:true,customBackground:null,wallpaperRevision:Date.now(),wallpaperScale:100,wallpaperX:0,wallpaperY:0});
      close();
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error && e.name==='Error' && e.message ? e.message :
        ru?'Не удалось сохранить оригинал. Проверьте подключение и свободное место.':'Could not save original. Check connection and storage.');
    } finally { setProgress(undefined); }
  }

  function favorite(key:string) {
    const next = favorites.includes(key) ? favorites.filter(k=>k!==key) : [key,...favorites];
    setFavorites(next);
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { /* Session only */ }
  }

  const categories = [...new Set([...Object.keys(labels),...cards.flatMap(c=>c.tags)])].filter(t=>cards.some(c=>c.tags.includes(t)));
  const label = (tag:string) => (ru && labels[tag]) || tag.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  const preferred = new Set(cards.filter(c=>favorites.includes(c.id)).flatMap(c=>c.tags));
  const day = Math.floor(Date.now()/86400000);
  const score = (c:Card) => Math.sin(Number(c.id)*97+day) + (c.tags.some(t=>preferred.has(t))?0.65:0);
  const items = cards.filter(c=>
    (saved ? favorites.includes(c.id) : !category || c.tags.includes(category)) &&
    [c.title,...c.tags,...c.tags.map(label)].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  );
  if (!category) items.sort((a,b)=>score(b)-score(a));
  const title = ru?'Живые обои':'Live wallpapers';
  return <div className="fixed inset-0 z-[310] flex items-center justify-center bg-black/70 backdrop-blur-md p-2 sm:p-6">
    <section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-3xl bg-[#121216] border border-white/10 shadow-2xl overflow-hidden text-white">
      <header className="flex items-center gap-3 p-4 sm:p-5">
        <button disabled={busy} aria-label={ru?'Назад':'Back'} className="p-2 rounded-full bg-white/10 hover:bg-white/20" onClick={selected?reset:back}><ArrowLeft size={19}/></button>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold leading-tight truncate">{selected?selected.title:title+' · 4K'+(cards.length?' · '+items.length:'')}</h2>
          <a href={base+(selected?.slug || '4k/')} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-white/65 hover:text-white">MotionBGs <ArrowUpRight size={13}/></a>
        </div>
        <button disabled={busy} onClick={close} className="p-2" aria-label={ru?'Закрыть':'Close'}><X size={20}/></button>
      </header>
      {selected ? <div className="overflow-auto p-4 pt-0">
        <div className="relative rounded-2xl overflow-hidden aspect-video bg-black">
          {clipError ? <img src={thumb(selected)} className="w-full h-full object-cover" alt=""/> :
            <video className="w-full h-full" poster={thumb(selected)} src={clip(selected)} onError={()=>setClipError(true)} autoPlay muted loop playsInline controls/>}
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3 items-center justify-between">
          <span className="text-xs text-white/65">{ru?'Фон от 2560×1440 · если загрузка недоступна, нужен интернет':'QHD+ · requires internet if offline save fails'}</span>
          {busy && progress!==100 && <button onClick={()=>download.current?.abort()}>{ru?'Отмена':'Cancel'}</button>}
          <button disabled={busy} onClick={apply} className="theme-bg text-black rounded-full py-3 px-6 font-semibold disabled:opacity-70">{busy?(progress===100?(ru?'Проверка…':'Checking…'):progress+'%'):ru?'Установить фон':'Set wallpaper'}</button>
        </div>
      </div> : <>
        <label className="mx-4 shrink-0 flex items-center gap-2 rounded-xl bg-white/[.07] px-3 text-white/70">
          <Search size={17}/><input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(36)}} placeholder={ru?'Поиск по подборке':'Search collection'} className="w-full min-w-0 bg-transparent py-3 text-sm text-white outline-none"/>
        </label>
        <div className="flex gap-2 overflow-x-auto shrink-0 p-4">
          {['', 'saved',...categories].map((c,i)=><button key={c} aria-pressed={category===c} onClick={()=>{
            if (c!==category) {setCategory(c); setLimit(36); setQuery('');}
          }} className="shrink-0 text-sm rounded-full bg-white/[.07] px-4 py-2 aria-pressed:bg-white aria-pressed:text-black transition-colors">
            {i<2?(ru?['Рекомендуем','Избранное']:['Recommended','Favorites'])[i]:label(c)}
          </button>)}
        </div>
        <div key={category+query} className="overflow-y-auto px-4 pb-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4">
            {items.slice(0,limit).map(k=><div key={k.id} className="relative min-w-0">
              <button onClick={()=>select(k)} className="group w-full text-left block" title={k.title}>
                <div className="relative aspect-video overflow-hidden bg-white/5 rounded-xl">
                  <img loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" src={thumb(k)} alt=""/>
                  <Play size={25} className="absolute bottom-2 left-2 bg-black/55 p-1.5 rounded-full fill-white"/>
                </div>
                <span className="block mt-2 text-sm truncate">{k.title}</span>
              </button>
              <button aria-label={(ru?'Избранное · ':'Favorite · ')+k.title} aria-pressed={favorites.includes(k.id)} className="absolute right-1 top-1 p-2.5 bg-black/55 rounded-full aria-pressed:text-pink-400" onClick={()=>favorite(k.id)}>
                <Heart size={16} fill={favorites.includes(k.id)?'currentColor':'none'}/>
              </button>
            </div>)}
          </div>
          <div className="mt-5 text-center text-sm text-white/70">
            {status==='loading'?<LoaderCircle className="mx-auto animate-spin"/>:
             status==='failed'?(ru?'Каталог недоступен. Откройте его ещё раз.':'Catalog unavailable. Reopen to retry.'):
             !items.length?(saved&&!query?(ru?'Нажмите на сердце, чтобы сохранить обои.':'Tap a heart to save wallpapers.'):(ru?'Ничего не найдено':'No matches')):
             items.length>limit && <button className="rounded-full px-6 py-3 bg-white/10" onClick={()=>setLimit(n=>n+36)}>{ru?'Показать ещё':'Load more'} · {limit} / {items.length}</button>}
          </div>
        </div>
      </>}
    </section>
  </div>;
}
