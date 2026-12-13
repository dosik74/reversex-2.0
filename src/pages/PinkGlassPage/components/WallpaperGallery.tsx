import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Heart, LoaderCircle, Play, Search, X } from 'lucide-react';
import { useGlobal } from '../context/GlobalContext';
import { saveVideo } from '../utils/db';
import { validateWallpaper } from '../utils/wallpaper';

// A small index stays available when MyLiveWallpapers requires browser verification.
const picks = [
  'Anime/Sung-Jin-Woo-Shadow-Army-Blue-Lightning-Sword.png',
  'Nature/White-Cat-Sleeping-Under-Sunbeams.png',
  'City/Apocalyptic-City-Thunderstorm-Lightning-Smoke.png',
  'Games/Minecraft-Cozy-Lakeside-Cabin.jpg',
  'Anime/Roronoa-Zoro-One-Piece-Dark-Green-Aura.png',
  'Nature/Enchanted-Forest-Flower-Path.png',
  'Games/Surrounded-Ghost-COD.jpg',
  'City/Night-City-Skyline.jpg',
  'Anime/Okarun-Turbo-Granny-Form-Red-Aura.png',
  'Nature/Tsunami-City-Storm.png',
  'Games/Phantom-Blade-Zero-Soul.jpg',
  'City/Underwater-City.jpg',
  'Anime/Guts-Berserk-Armor-Blood-Dragonslayer-Sword.png',
  'Nature/Lighthouse-Storm-Wave.png',
  'Games/Fallen-Castlevania-Belmonts-Curse.jpg',
  'City/Night-Fireflies.jpg',
  'Anime/Gabimaru-the-Hollow-Fire-Battle.png',
  'Nature/Ancient-Pyramid-Solar-Eclipse.png',
  'Games/Delta-Force-D-Wolf-Subrosa.png',
  'City/Night-Metropolis.jpg',
  'Anime/Akaza-vs-Tanjiro-Kamado-Infinity-Castle-Battle.png',
  'Nature/Ocean-Sunset-Rocky-Beach.png',
  'Games/Tactical-Gas-Mask-Soldier.png',
  'City/City-Dreams.jpg',
  'Anime/Sung-Jin-Woo-Shadow-Monarch-Purple-Eyes.png',
  'Nature/Beach-Bonfire.png',
  'Anime/Lelouch-vi-Britannia-Geass-Eye-Pointing-Gun.png',
  'Lifestyle/Cozy-Anime-Girl-Red-Scarf-Falling-Maple-Leaves.png',
  'Lifestyle/Cleopatra-Ancient-Egyptian-Queen-Golden-Headdress.png',
  'Anime/Vasto-Lorde-Ichigo-Kurosaki-Full-Hollow-Eclipse.png',
  'Anime/Sosuke-Aizen-Purple-Spiritual-Pressure.png',
];
const base = 'https://mylivewallpapers.com/';
const categories = ['Anime','Nature','City','Games','Lifestyle'];
const labels = ['Аниме','Природа','Город','Игры','Стиль'];
const name = (key:string) => key.split('/')[1].slice(0,-4).replace(/-/g, ' ');
const thumb = (key:string) => base + 'wp-content/uploads/' + key.replace('/', '/thumb-');
const storageKey = 'rx.br.wallpapers.favorites';
function readFavorites(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(data) ? data.filter(k => typeof k === 'string' && /^[A-Za-z]+\/[\w-]+\.(png|jpg)$/.test(k)) : [];
  } catch { return []; }
}

export default function WallpaperGallery({back, close}:{back:()=>void; close:()=>void}) {
  const { settings, updateSettings } = useGlobal();
  const ru = settings.language === 'ru';
  const [favorites, setFavorites] = useState(readFavorites);
  const [category,setCategory] = useState('');
  const [query,setQuery] = useState('');
  const [extra,setExtra] = useState<string[]>([]);
  const [page,setPage] = useState(1);
  const [status,setStatus] = useState<'loading'|'ready'|'limited'>('loading');
  const [selected,select] = useState('');
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const [preview,setPreview] = useState<{url:string;file:File}>();
  const saved = category === 'saved';
  const reset = () => { select(''); setPreview(undefined); setFailed(false); };

  useEffect(()=>{
    if (category === 'saved') return;
    const controller = new AbortController();
    setStatus('loading');
    fetch('/api/wallpapers?category='+category.toLowerCase()+'&page='+page,{signal:controller.signal})
      .then(r=>{if (!r.ok) throw Error(); return r.json();})
      .then((items:string[])=>{
        if (controller.signal.aborted) return;
        if (!Array.isArray(items) || !items.length) throw Error();
        setExtra(prev=>[...new Set([...prev,...items])]);
        setStatus('ready');
      }).catch(()=>{if (!controller.signal.aborted) setStatus('limited');});
    return ()=>controller.abort();
  },[category,page]);

  useEffect(()=>{
    if (!selected) return;
    const controller = new AbortController();
    let url = '';
    fetch('/api/wallpapers?video='+encodeURIComponent(selected),{signal:controller.signal})
      .then(async r=>{
        if (!r.ok || !r.headers.get('content-type')?.startsWith('video/mp4')) throw Error();
        const file = new File([await r.blob()],name(selected)+'.mp4',{type:'video/mp4'});
        await validateWallpaper(file,ru);
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(file);
        setPreview({url,file});
      }).catch(()=>{if (!controller.signal.aborted) setFailed(true);});
    return ()=>{controller.abort(); if (url) URL.revokeObjectURL(url);};
  },[selected,ru]);

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      await saveVideo(preview.file);
      updateSettings({customVideo:true,customBackground:null,wallpaperRevision:Date.now()});
      close();
    } catch { setBusy(false); setFailed(true); }
  }

  function favorite(key:string) {
    const next = favorites.includes(key) ? favorites.filter(k=>k!==key) : [key,...favorites];
    setFavorites(next);
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { /* Session only */ }
  }

  const items = (saved ? favorites : [...new Set([...picks,...extra,...favorites])]).filter(key=>{
    const type = key.split('/')[0];
    return (saved || !category || type===category) &&
      (name(key)+' '+type+' '+labels[categories.indexOf(type)]).toLowerCase().includes(query.trim().toLowerCase());
  });
  const title = ru?'Живые обои':'Live wallpapers';
  return <div className="fixed inset-0 z-[310] flex items-center justify-center bg-black/70 backdrop-blur-md p-2 sm:p-6">
    <section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-3xl bg-[#121216] border border-white/10 shadow-2xl overflow-hidden text-white">
      <header className="flex items-center gap-3 p-4 sm:p-5">
        <button disabled={busy} aria-label={ru?'Назад':'Back'} className="p-2 rounded-full bg-white/10 hover:bg-white/20" onClick={selected?reset:back}><ArrowLeft size={19}/></button>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold leading-tight truncate">{selected?name(selected):title}</h2>
          <a href={base+(selected?selected.split('.')[0].toLowerCase()+'-live-wallpaper/':'')} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-white/65 hover:text-white">MyLiveWallpapers <ArrowUpRight size={13}/></a>
        </div>
        <button disabled={busy} onClick={close} className="p-2" aria-label={ru?'Закрыть':'Close'}><X size={20}/></button>
      </header>
      {selected ? <div className="overflow-auto p-4 pt-0">
        <div className="relative rounded-2xl overflow-hidden aspect-video bg-black">
          {preview ? <video className="w-full h-full" src={preview.url} autoPlay muted loop playsInline controls/> :
            <><img className="w-full h-full object-cover opacity-50" src={thumb(selected)} alt=""/>
            {!failed && <LoaderCircle className="absolute top-1/2 left-1/2 animate-spin"/>}</>}
        </div>
        {failed && <p role="alert" className="mt-3 text-sm text-rose-200">{preview?(ru?'Проверьте свободное место на устройстве.':'Check available storage.'):(ru?'Видео недоступно. Попробуйте другие обои.':'Video unavailable. Try another wallpaper.')}</p>}
        <div className="mt-4 flex flex-wrap gap-3 items-center justify-between">
          <span className="text-xs text-white/65">{ru?'Видеопревью · сохранится на устройстве':'Video preview · saved on this device'}</span>
          <button disabled={!preview || busy} onClick={apply} className="theme-bg text-black rounded-full py-3 px-6 font-semibold disabled:opacity-40">{busy?'…':ru?'Установить фон':'Set wallpaper'}</button>
        </div>
      </div> : <>
        <label className="mx-4 flex items-center gap-2 rounded-xl bg-white/[.07] px-3 text-white/70">
          <Search size={17}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={ru?'Поиск по подборке':'Search collection'} className="w-full min-w-0 bg-transparent py-3 text-sm text-white outline-none"/>
        </label>
        <div className="flex gap-2 overflow-x-auto shrink-0 p-4">
          {['', 'saved',...categories].map((c,i)=><button key={c} aria-pressed={category===c} onClick={()=>{
            if (c!==category) {setCategory(c); setPage(1); setExtra([]); setQuery('');}
          }} className="shrink-0 text-sm rounded-full bg-white/[.07] px-4 py-2 aria-pressed:bg-white aria-pressed:text-black transition-colors">
            {(ru?['Рекомендуем','Избранное',...labels]:['Recommended','Favorites',...categories])[i]}
          </button>)}
        </div>
        <div key={category} className="overflow-y-auto px-4 pb-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4">
            {items.map(k=><div key={k} className="relative min-w-0">
              <button onClick={()=>select(k)} className="group w-full text-left block" title={name(k)}>
                <div className="relative aspect-video overflow-hidden bg-white/5 rounded-xl">
                  <img loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" src={thumb(k)} alt=""/>
                  <Play size={25} className="absolute bottom-2 left-2 bg-black/55 p-1.5 rounded-full fill-white"/>
                </div>
                <span className="block mt-2 text-sm truncate">{name(k)}</span>
              </button>
              <button aria-label={(ru?'Избранное · ':'Favorite · ')+name(k)} aria-pressed={favorites.includes(k)} className="absolute right-1 top-1 p-2.5 bg-black/55 rounded-full aria-pressed:text-pink-400" onClick={()=>favorite(k)}>
                <Heart size={16} fill={favorites.includes(k)?'currentColor':'none'}/>
              </button>
            </div>)}
          </div>
          {!items.length && <p className="py-8 text-center text-sm text-white/65">{saved&&!query?(ru?'Нажмите на сердце, чтобы сохранить обои.':'Tap a heart to save wallpapers.'):(ru?'Ничего не найдено':'No matches')}</p>}
          {!saved && <div className="mt-5 text-center text-xs text-white/65">
            {status==='loading'?<LoaderCircle className="mx-auto animate-spin"/>:status==='limited'?
              <a href={base+(query?'?s='+encodeURIComponent(query):category?'category/'+category.toLowerCase()+'/':'')} target="_blank" rel="noreferrer">{ru?'Доступна часть каталога · Открыть MyLiveWallpapers ↗':'Limited collection · Open MyLiveWallpapers ↗'}</a>:
              <button className="rounded-full px-5 py-3 bg-white/10" onClick={()=>setPage(p=>p+1)}>{ru?'Показать ещё':'Load more'}</button>}
          </div>}
        </div>
      </>}
    </section>
  </div>;
}
