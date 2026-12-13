import React, { createContext, useContext, useRef, useState } from 'react';
import { Check, Eye, EyeOff, PanelsTopLeft, RotateCcw, X, ArrowDownUp } from 'lucide-react';
import { useGlobal } from '../context/GlobalContext';
import type { PageLayout, BlockId } from '../types';
import './builder.css';

const names:Record<BlockId,[string,string]> = {
  logo:['Логотип','Logo'], search:['Поиск','Search'], grid:['Закладки','Bookmarks'],
  clock:['Часы','Clock'], bar:['Панель ссылок','Links bar'], header:['Навигация','Navigation'], footer:['Темы','Themes']
};
const ids=Object.keys(names) as BlockId[];
type Config = NonNullable<PageLayout[BlockId]>;
const Editor=createContext<{
  layout:PageLayout; editing:boolean; selected:BlockId;
  select:(id:BlockId)=>void; change:(id:BlockId,values:Config)=>void;
} | null>(null);
const defaultTransparency = 10;
const clamp=(v:number)=>Math.min(90,Math.max(-90,Math.round(v)));

export function Block({id,children}:{id:BlockId;children:React.ReactNode}) {
  const {layout,editing,selected,select,change}=useContext(Editor)!;
  const drag=useRef<{x:number;y:number;dx:number;dy:number}>();
  const cfg=layout[id]??{};
  const alpha = 1 - (cfg.transparency ?? defaultTransparency) / 100;
  if(cfg.hidden) return null;
  return <div className="br-block" data-active={editing?selected===id?'selected':'idle':undefined}
    style={{
      ...(id === 'search' && {
        '--search-alpha': alpha,
        '--search-ink': alpha >= 0.48 ? '#12141a' : '#fff',
        '--search-shadow': alpha >= 0.48 ? 'none' : '0 1px 4px #000',
      }),
      '--br-position':cfg.x||cfg.y?(cfg.x??0)+'vw '+(cfg.y??0)+'vh':'none','--br-size':cfg.size?(cfg.size/100):'none'} as React.CSSProperties}
    onPointerDownCapture={e=>{
      if(!editing || e.button!==0) return;
      e.preventDefault(); e.stopPropagation();
      select(id);
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,y:e.clientY,dx:cfg.x??0,dy:cfg.y??0};
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!editing || !d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      change(id,{x:clamp(d.dx+(e.clientX-d.x)*100/window.innerWidth),y:clamp(d.dy+(e.clientY-d.y)*100/window.innerHeight)});
    }}
    onLostPointerCapture={()=>{drag.current=undefined;}}
    onClickCapture={e=>{if(editing){e.preventDefault();e.stopPropagation();}}}
  >{children}</div>;
}

export function Builder({children,editing,close}:{children:React.ReactNode;editing:boolean;close:()=>void}) {
  const {settings,updateSettings}=useGlobal();
  const [layout,setLayout]=useState<PageLayout>({});
  const [selected,select]=useState<BlockId>('logo');
  const [top,setTop]=useState(false);
  const ru=settings.language==='ru';
  const prevEditing=useRef(false);
  React.useLayoutEffect(()=>{
    if(editing && !prevEditing.current) setLayout(settings.pageLayout??{});
    prevEditing.current=editing;
  },[editing,settings.pageLayout]);
  const change=(id:BlockId,values:Config)=>setLayout(old=>({...old,[id]:{...old[id],...values}}));
  const cfg=layout[selected]??{};
  const fields=[['size',ru?'Размер':'Size',40,180,100],['x','X',-90,90,0],['y','Y',-90,90,0]] as const;
  return <Editor.Provider value={{layout:editing?layout:settings.pageLayout??{},editing,selected,select,change}}>
    {children}
    {editing && <section className="br-tools" style={top?{top:12}:{bottom:80}} onKeyDown={e=>{if(e.key==='Escape') close();}}>
      <div className="flex items-center gap-2">
        <PanelsTopLeft size={17}/><strong className="mr-auto">{ru?'Конструктор':'Page builder'}</strong>
        <button title={ru?'Переместить панель':'Move panel'} onClick={()=>setTop(!top)}><ArrowDownUp/></button>
        <button title={ru?'Отмена':'Cancel'} onClick={close}><X/></button>
        <button className="theme-bg" onClick={()=>{updateSettings({pageLayout:layout});close();}}><Check/>{ru?'Сохранить':'Save'}</button>
      </div>
      <p className="text-white/60">{ru?'Перетащите блок или выберите его ниже':'Drag a block or select one below'}</p>
      <div className="flex flex-wrap gap-1">
        {ids.map(id=><button key={id} aria-pressed={id===selected} onClick={()=>select(id)}>
          {layout[id]?.hidden && <EyeOff/>}{names[id][ru?0:1]}
        </button>)}
      </div>
      {fields.map(([key,label,min,max,initial])=><label key={key}>
        {label}<input type="range" min={min} max={max} value={cfg[key]??initial} onChange={e=>change(selected,{[key]:+e.target.value})}/>
        <output>{cfg[key]??initial}%</output>
      </label>)}
      {selected==='search' && <label style={{gridTemplateColumns:'auto 1fr 42px'}}>
        {ru?'Прозрачность':'Transparency'}
        <input type="range" min={0} max={100} value={cfg.transparency ?? defaultTransparency}
          onChange={e=>change('search',{transparency:e.target.valueAsNumber})}/>
        <output>{cfg.transparency ?? defaultTransparency}%</output>
      </label>}
      <div className="flex gap-1 flex-wrap">
        <button onClick={()=>change(selected,{hidden:!cfg.hidden})}>{cfg.hidden?<EyeOff/>:<Eye/>}
          {cfg.hidden?(ru?'Показать':'Show'):(ru?'Скрыть':'Hide')}</button>
        <button onClick={()=>change(selected,{size:100,x:0,y:0,hidden:false,transparency:undefined})}><RotateCcw/>{ru?'Блок':'Block'}</button>
        <button onClick={()=>setLayout({})}>{ru?'Сбросить всё':'Reset all'}</button>
      </div>
    </section>}
  </Editor.Provider>;
}
