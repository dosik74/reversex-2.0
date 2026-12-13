import { streamType, streamUrl } from '../utils/wallpaper';
import { useEffect, useState } from 'react';
import { useGlobal } from '../context/GlobalContext';
import { restoreMedia } from '../utils/profile';

export function Wallpaper() {
  const { settings,user } = useGlobal();
  const [media,setMedia] = useState<{url:string; image:boolean}>();
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let live = true;
    let url: string | undefined;
    setFailed(false);
    setMedia(undefined);
    if (settings.customVideo) restoreMedia(user?.id ?? "guest",settings).then(async blob=>{
      if (!live || !blob) return;
      if (blob.type === streamType) {
        const src = streamUrl(await blob.text());
        if (live) setMedia({url:src,image:false});
        return;
      }
      url = URL.createObjectURL(blob);
      setMedia({url,image:blob.type.startsWith('image/')});
    }).catch(()=>{ if (live) setFailed(true); });
    return ()=>{ live=false; if(url) URL.revokeObjectURL(url); };
  },[settings.customVideo,settings.wallpaperRevision,user?.id]);
  if (settings.customVideo && failed) return <div role="alert" className="absolute bottom-4 left-4 z-50 bg-black/70 text-white rounded-xl p-3">{settings.language==='ru'?'Не удалось загрузить обои':'Wallpaper unavailable'}</div>;
  if (!settings.customVideo || !media) return null;
  const props = {
    src:media.url,
    className:'absolute inset-0 w-full h-full',
    onError:()=>setFailed(true),
    style:{
      objectFit:settings.wallpaperFit ?? 'cover',
      transform:'translate('+(settings.wallpaperX ?? 0)+'%,'+(settings.wallpaperY ?? 0)+'%) scale('+(settings.wallpaperScale ?? 100)/100+')'
    }
  };
  return <div className="absolute inset-0 overflow-hidden bg-black" aria-hidden>
    {media.image ? <img {...props} alt="" /> : <video {...props} autoPlay muted loop playsInline />}
    <div className="absolute inset-0 bg-black" style={{opacity:(settings.wallpaperDim ?? 40)/100}} />
  </div>;
}

export function WallpaperControls() {
  const {settings:s,updateSettings:update}=useGlobal();
  const ru=s.language==='ru';
  const fields = [
    ['wallpaperScale',ru?'Масштаб':'Scale',25,300,100],
    ['wallpaperX',ru?'По горизонтали':'Horizontal',-75,75,0],
    ['wallpaperY',ru?'По вертикали':'Vertical',-75,75,0],
    ['wallpaperDim',ru?'Затемнение':'Dim',0,95,40]
  ] as const;
  return <div className="mt-3 space-y-3 text-xs">
    <div className="flex rounded-xl bg-black/25 p-1">
      {(['cover','contain','fill'] as const).map((fit,i)=><button key={fit} aria-pressed={(s.wallpaperFit??'cover')===fit}
        className="flex-1 rounded-lg py-2 aria-pressed:bg-white/15" onClick={()=>update({wallpaperFit:fit})}>
        {(ru?['Заполнить','Вписать','Растянуть']:['Cover','Fit','Stretch'])[i]}</button>)}
    </div>
    {fields.map(([key,label,min,max,initial])=><label key={key} className="block">
      <span className="float-right tabular-nums">{s[key]??initial}%</span>{label}
      <input type="range" className="mt-2 w-full accent-[var(--theme-color)]" min={min} max={max} value={s[key]??initial}
        onChange={e=>update({[key]:+e.target.value})}/>
    </label>)}
    <button className="text-white/70 hover:text-white" onClick={()=>update({wallpaperFit:'cover',wallpaperScale:100,wallpaperX:0,wallpaperY:0,wallpaperDim:40})}>
      {ru?'Вернуть исходный размер и положение':'Reset framing'}</button>
  </div>;
}
