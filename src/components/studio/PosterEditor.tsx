import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Check, ChevronDown, ChevronUp, ImagePlus, RotateCcw, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import "./poster-editor.css";

const labels = { art: "Обложка", badge: "Аватар и ник", portrait: "Аватар", identity: "Ник и статус", level: "Уровень", presence: "Активность", name: "Имя", bio: "Описание", actions: "Кнопки",
  band: "Полоса статистики", bookmarks: "Закладки", ratings: "Оценки", followers: "Подписчики", following: "Подписки", friends: "Друзья",
  collection: "Весь раздел", tabs: "Вкладки", open: "Открыть полностью", filters: "Категории", search: "Поиск", status: "Статус", sort: "Сортировка",
  grid: "Карточки", ratedGrid: "Карточки оценок", topGrid: "Карточки топа", lists: "Списки", comments: "Комментарии", form: "Поле комментария", more: "Ссылка внизу" };
type Layer = `layer-${number}`;
const photos = ["/profile-poster.webp", ...[0,1,2,3].map(n => "/profile-"+n+".webp")];
type Part = keyof typeof labels | Layer | `tab-${number}` | `category-${number}` | `card-${string}` | `comment-${string}`;
const themes = [
  ["Классика","#ffffff","#ff4f00"], ["Сливки","#fff1ce","#ef650c"],
  ["Персик","#ffdfcc","#e64521"], ["Сакура","#ffdaeb","#ef2671"],
  ["Сирень","#e8ddff","#8552ec"], ["Лёд","#d9edff","#1c75ef"],
  ["Лагуна","#c8f5f6","#019497"], ["Мята","#ccf9df","#069e65"],
  ["Фисташка","#e3f5bc","#739707"], ["Лимон","#fff6ac","#dc7800"],
  ["Пудра","#f4dfdb","#cf4656"], ["Сталь","#dce2ed","#4269db"],
  ["Графит","#191a1e","#ff743d"], ["Ночь","#070709","#eeeeff"],
  ["Вино","#370f1c","#ff708d"], ["Фуксия","#320e32","#ff68c9"],
  ["Космос","#20103e","#b998ff"], ["Индиго","#131740","#839fff"],
  ["Океан","#081e36","#54c6ff"], ["Бирюза","#032f32","#30ebd4"],
  ["Тайга","#0b2b20","#62f4a5"], ["Неон","#1b240e","#c6fa40"],
  ["Кофе","#311e18","#ffb77b"], ["Золото","#241e11","#ffce45"],
] as const;

type Placement = { fontSize?: number; weight?: number; align?: CSSProperties["textAlign"]; casing?: CSSProperties["textTransform"]; spacing?: number; x?: number; y?: number; size?: number; angle?: number; opacity?: number; image?: string; caption?: string; label?: string; color?: string; background?: string; radius?: number; hidden?: boolean; fontFamily?: string; columns?: number; gap?: number };
export type PosterLayout = Partial<Record<Part, Placement>> & {
  avatar?: string;
  title?: string;
  description?: string;
  accent?: string;
  paper?: string;
  font?: string;
  cover?: string;
  still?: boolean;
  hideStats?: boolean;
};

export interface PosterControls {
  editing: boolean;
  mobile: boolean;
  saved: PosterLayout;
  avatarUrl: string;
  upload: (file: File) => Promise<string>;
  save: (layout: PosterLayout, avatar?: string) => Promise<void>;
  cancel: () => void;
  legacy: () => void;
}

const fonts = ["Helvetica Neue", "Unbounded", "Russo One", "Montserrat", "Oswald", "JetBrains Mono"];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function usePosterEditor(controls: PosterControls, profile: {display_name: string; bio?: string | null}) {
  const { editing, saved } = controls;
  const [draft, setDraft] = useState(saved);
  const [selected, select] = useState<Part>("art");
  const [showThemes, toggleThemes] = useState(false);
  const [expanded, expand] = useState(true);
  const [busy, setBusy] = useState(false);
  const [scrollMode, setScrollMode] = useState(controls.mobile);
  const [activeLabel, setActiveLabel] = useState<string>();
  const files = useRef(new Map<string,File>());
  useEffect(() => {
    const pending = files.current;
    return () => pending.forEach((_,url) => URL.revokeObjectURL(url));
  }, []);
  function preview(file: File) {
    const url = URL.createObjectURL(file);
    files.current.set(url,file);
    return url;
  }
  async function save() {
    const {avatar, ...result} = draft;
    const resolve = async (url: string) => {
      const file = files.current.get(url);
      return file ? controls.upload(file) : url;
    };
    if (result.cover) result.cover = await resolve(result.cover);
    for (const key of layers) {
      const image = result[key]?.image;
      if (image) result[key] = {...result[key],image:await resolve(image)};
    }
    await controls.save(result, avatar ? await resolve(avatar) : undefined);
  }
  const undo = useRef<PosterLayout[]>([]);
  const drag = useRef<{ id: number; x: number; y: number; width: number; origin: Placement }>();
  const layout = editing ? draft : saved;
  const placement = layout[selected] || {};
  const layers = Object.keys(layout).filter((key): key is Layer => /^layer-\d+$/.test(key) && !!layout[key as Layer]);
  function addLayer(item: Placement) {
    const key: Layer = `layer-${Date.now()}`;
    const hero = document.querySelector(".pp-hero")!.getBoundingClientRect();
    const offset = Math.max(0, window.innerHeight * .25 - hero.top - hero.height * .3);
    patch({ [key]: {...item, y: offset * 100 / hero.width} });
    select(key);
  }

  function checkpoint() {
    if (undo.current.at(-1) !== draft) undo.current = [...undo.current.slice(-39), draft];
  }
  function patch(change: PosterLayout) {
    checkpoint();
    setDraft({ ...draft, ...change });
  }
  function move(part: Part, change: Placement) {
    setDraft(prev => ({ ...prev, [part]: { ...prev[part], ...change } }));
  }
  const isGrid = ["grid","ratedGrid","topGrid"].includes(selected);
  const isAvatar = selected === "portrait" || selected === "badge";
  const photo = isAvatar ? draft.avatar ?? controls.avatarUrl : draft.cover || photos[0];
  const choosePhoto = (url?: string) => patch(isAvatar ? {avatar: url} : {cover: url === photos[0] ? undefined : url});
  function block(part: Part, label?: string) {
    const { x = 0, y = 0, size = 100, angle = 0, opacity = 100 } = layout[part] || {};
    const config = layout[part] || {};
    const style: CSSProperties = {
      fontSize: config.fontSize, fontWeight: config.weight, textAlign: config.align,
      textTransform: config.casing, letterSpacing: config.spacing,
      backgroundColor: config.background, color: config.color, fontFamily: config.fontFamily,
      borderRadius: config.radius,
      ...(config.hidden && !editing ? {display:"none"} : {}),
      ...(config.columns ? {gridTemplateColumns: "repeat("+config.columns+",minmax(0,1fr))"} : {}),
      gap: config.gap,
      translate: x || y ? x + "cqw " + y + "cqw" : undefined,
      scale: size === 100 ? undefined : size / 100,
      rotate: angle ? angle + "deg" : undefined,
      opacity: editing && (config.hidden || !opacity) ? .25 : opacity / 100,
    };
    if (!editing) return { style };
    return {
      style,
      "data-poster-block": part,
      "data-scroll": scrollMode,
      "data-selected": selected === part,
      onClick: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); },
      onDoubleClick: (event: React.MouseEvent) => {
        event.stopPropagation();
        const field = document.querySelector<HTMLTextAreaElement>(".pe textarea");
        field?.focus();
        field?.select();
      },
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (busy || e.button !== 0 || !e.isPrimary) return;
        e.stopPropagation();
        setActiveLabel(label);
        select(part);
        if (scrollMode && e.pointerType === "touch") { expand(true); return; }
        e.preventDefault();
        checkpoint();
        expand(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY,
          width: e.currentTarget.closest(".pp-hero,.pp-canvas")!.clientWidth, origin: layout[part] || {} };
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId || !e.currentTarget.hasPointerCapture(d.id)) return;
        move(part, {
          x: clamp((d.origin.x || 0) + (e.clientX - d.x) * 100 / d.width, -95, 95),
          y: clamp((d.origin.y || 0) + (e.clientY - d.y) * 100 / d.width, -5000, 5000),
        });
      },
      onLostPointerCapture: () => { drag.current = undefined; },
    };
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try { await action(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось сохранить изменения"); }
    finally { setBusy(false); }
  }

  const originalLabel = selected.startsWith("tab-") || selected.startsWith("category-") ? activeLabel :
    ["bookmarks","ratings","followers","following","friends","open","more","search","status"].includes(selected)
      ? selected === "status" ? "Все статусы" : selected === "more" ? "Открыть полностью" : labels[selected as keyof typeof labels]
      : undefined;
  const update = (change: Placement) => patch({[selected]: {...placement, ...change}});
  const textLabel = selected === "name" ? "Имя" : selected === "bio" ? "Описание" :
    placement.caption !== undefined ? "Текст слоя" : originalLabel ? "Подпись" : undefined;
  const textValue = selected === "name" ? draft.title ?? profile.display_name :
    selected === "bio" ? draft.description ?? profile.bio ?? "" : placement.caption ?? placement.label ?? originalLabel;
  function writeText(value: string) {
    if (selected === "name") patch({ title:value, name:{...placement,casing:placement.casing ?? "none"} });
    else if (selected === "bio") patch({description:value});
    else update(placement.caption !== undefined ? {caption:value} : {label:value});
  }
  const panel = editing && <aside className="pe" aria-label="Конструктор афиши">
    <fieldset disabled={busy}>
      <div className="pe-bar">
        <button onClick={() => expand(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronDown/> : <ChevronUp/>} Афиша · {controls.mobile ? "Телефон" : "ПК"}
        </button>
        <button className="pe-touch" aria-pressed={!scrollMode} onClick={() => setScrollMode(!scrollMode)}>
          {scrollMode ? "Прокрутка" : "Двигать"}
        </button>
        <button title="Отменить изменение" aria-label="Отменить изменение" disabled={!undo.current.length}
          onClick={() => setDraft(undo.current.pop()!)}><Undo2/></button>
        <button onClick={controls.cancel} aria-label="Выйти без сохранения" title="Выйти без сохранения"><X/></button>
        <button className="pe-done" onClick={() => run(save)}>
          <Check/>{busy ? "Сохранение…" : "Готово"}
        </button>
      </div>
      {expanded && <div className="pe-body" key={selected}>
        <div className="pe-row">
          <select aria-label="Блок профиля" value={selected} onChange={e => {
            const key = e.target.value as Part;
            select(key);
            document.querySelector('[data-poster-block="'+key+'"]')?.scrollIntoView({block:"center"});
          }}>
            {Object.entries(labels).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
            {layers.map((key,i) => <option key={key} value={key}>{draft[key]?.image ? "Фото" : "Текст"} {i+1}</option>)}
            {!(selected in labels) && !selected.startsWith("layer-") && <option value={selected}>{originalLabel || (selected.startsWith("comment-") ? "Комментарий" : "Карточка")}</option>}
          </select>
          <button onClick={() => select("art")} aria-pressed={selected==="art"}>Обложка</button>
          <button onClick={() => select("portrait")} aria-pressed={isAvatar}>Аватар</button>
        </div>
        <div className="pe-row">
          <button aria-expanded={showThemes} onClick={() => toggleThemes(!showThemes)}>Темы · {themes.length}</button>
          <button onClick={() => addLayer({caption:"Текст"})}>+ Текст</button>
          <label className="pe-file">+ Фото / GIF
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) addLayer({image:preview(file)});
            }}/>
          </label>
          {layers.some(key => key === selected) && <button onClick={() => { patch({[selected]: undefined}); select("art"); }}>Удалить слой</button>}
        </div>

        {showThemes && <div className="pe-themes">
          {themes.map(([name,paper,accent]) => <button key={name} aria-label={name} title={name}
            style={{backgroundColor:paper}} aria-pressed={(draft.paper ?? "#ffffff")===paper && (draft.accent ?? "#ff4f00")===accent}
            onClick={()=>patch({paper,accent})}><i style={{backgroundColor:accent}}/></button>)}
        </div>}
        {textLabel && <>
          <label className="pe-text">{textLabel}
            <textarea aria-label={textLabel} rows={2} maxLength={originalLabel ? 100 : 2000}
              value={textValue} onChange={e=>writeText(e.target.value)}/>
          </label>
          <div className="pe-row">
            <select aria-label="Регистр" value={placement.casing ?? (selected==="name"?"uppercase":"none")}
              onChange={e=>update({casing:e.target.value as Placement["casing"]})}>
              <option value="none">Как написано</option><option value="uppercase">ПРОПИСНЫЕ</option><option value="lowercase">строчные</option>
            </select>
            <select aria-label="Выравнивание" value={placement.align ?? (placement.caption!==undefined?"center":"left")}
              onChange={e=>update({align:e.target.value as Placement["align"]})}>
              <option value="left">Слева</option><option value="center">По центру</option><option value="right">Справа</option>
            </select>
            <select aria-label="Толщина" value={placement.weight ?? ""} onChange={e=>update({weight:+e.target.value || undefined})}>
              <option value="">Толщина</option>{[300,400,500,600,700,800,900].map(w=><option key={w}>{w}</option>)}
            </select>
            <label>Кегль <input aria-label="Кегль" type="number" min="8" max="240" placeholder="Авто"
              value={placement.fontSize ?? ""} onChange={e=>update({fontSize:Math.min(240,+e.target.value) || undefined})}/></label>
            <label>Интервал <input type="range" min="-4" max="20" step=".5" value={placement.spacing ?? 0}
              onChange={e=>update({spacing:+e.target.value})}/></label>
            <button onClick={()=>selected==="name" ? patch({title:undefined}) : selected==="bio" ? patch({description:undefined}) :
              writeText(originalLabel ?? "Текст")}>Вернуть текст</button>
          </div>
        </>}
        {(selected === "art" || isAvatar) && <>
          <div className="pe-gallery">
            {photos.map((src,i) => <button key={src} aria-label={"Вариант "+(i+1)} aria-pressed={photo===src || photo===location.origin+src}
              onClick={() => choosePhoto(isAvatar ? location.origin+src : src)}>
              <img src={src} alt="" style={{borderRadius:isAvatar?"50%":0}}/>
            </button>)}
          </div>
          <div className="pe-row">
            <label className="pe-file"><ImagePlus/> Своё фото
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) choosePhoto(preview(file));
              }}/>
            </label>
            <button onClick={() => choosePhoto()}>{isAvatar ? "Исходный аватар" : "Вернуть иллюстрацию"}</button>
          </div>
        </>}

        {isGrid && <div className="pe-row">
          <label>В ряд <select value={placement.columns || ""} onChange={e=>update({columns:Number(e.target.value) || undefined})}>
            <option value="">Авто</option>{Array.from({length:controls.mobile?4:8},(_,i)=><option key={i}>{i+1}</option>)}
          </select></label>
          <label>Отступ <input type="range" min="0" max="48" value={placement.gap ?? 18} onChange={e=>update({gap:+e.target.value})}/></label>
        </div>}
        <div className="pe-row">
          <label>Текст <input type="color" value={placement.color || "#090909"} onChange={e=>update({color:e.target.value})}/></label>
          <label>Фон блока <input type="color" value={placement.background || (selected==="band"?"#090909":"#ffffff")} onChange={e=>update({background:e.target.value})}/></label>
          <select aria-label="Шрифт блока" value={placement.fontFamily || (selected === "name" ? draft.font : "") || ""} onChange={e=>selected === "name" ? patch({font:undefined,name:{...placement,fontFamily:e.target.value || undefined}}) : update({fontFamily:e.target.value || undefined})}>
            <option value="">Шрифт блока</option>{fonts.map(f=><option key={f}>{f}</option>)}
          </select>
          {selected!=="actions" && <label><input type="checkbox" checked={!!placement.hidden} onChange={()=>update({hidden:!placement.hidden})}/> Скрыть</label>}
        </div>

        <div className="pe-ranges">
          {([["x","X",-95,95,0],["y","Y",-Math.max(500,Math.abs(placement.y || 0)),Math.max(500,Math.abs(placement.y || 0)),0],["radius","Скругление",0,100,0],["size","Размер",25,200,100],
            ["angle","Поворот",-180,180,0],["opacity","Видимость",0,100,100]] as const).map(([key,title,min,max,base]) =>
            <label key={key}>{title} · {Math.round(placement[key] ?? base)}
              <input aria-label={title} type="range" min={min} max={max} value={placement[key] ?? base}
                onPointerDown={checkpoint} onKeyDown={checkpoint}
                onChange={e => move(selected, {[key]: Number(e.target.value)})}/>
            </label>)}
          <button onClick={() => patch({[selected]: placement.image || placement.caption !== undefined ? {image:placement.image,caption:placement.caption} : undefined})}><RotateCcw/> Сбросить блок</button>
        </div>
        <div className="pe-row">
          <label>Акцент <input type="color" value={draft.accent || "#ff4f00"} onChange={e => patch({accent:e.target.value})}/></label>
          <label>Фон <input type="color" value={draft.paper || "#ffffff"} onChange={e => patch({paper:e.target.value})}/></label>

          <label><input type="checkbox" checked={!draft.still} onChange={() => patch({still: !draft.still})}/> Анимация</label>
          <label><input type="checkbox" checked={!draft.hideStats} onChange={() => patch({hideStats: !draft.hideStats})}/> Статистика</label>
        </div>
        <div className="pe-row">
          <button onClick={() => {checkpoint(); setDraft({}); select("art");}}>Сбросить афишу</button>
          <button onClick={() => {
            if (!undo.current.length || confirm("Открыть старый макет без сохранения изменений афиши?")) controls.legacy();
          }}>Старый макет</button>
        </div>
      </div>}
    </fieldset>
  </aside>;
  return { layout, block, panel, layers };
}
