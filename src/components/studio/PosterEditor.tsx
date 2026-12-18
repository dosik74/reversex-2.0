import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Check, ChevronDown, ChevronUp, ImagePlus, RotateCcw, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import "./poster-editor.css";

const labels = { art: "Обложка", badge: "Аватар и ник", name: "Имя", bio: "Описание", actions: "Кнопки" };
type Layer = `layer-${number}`;
type Part = keyof typeof labels | Layer;
type Placement = { x?: number; y?: number; size?: number; angle?: number; opacity?: number; image?: string; caption?: string };
export type PosterLayout = Partial<Record<Part, Placement>> & {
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
  upload: (file: File) => Promise<string>;
  save: (layout: PosterLayout) => Promise<void>;
  cancel: () => void;
  legacy: () => void;
}

const fonts = ["Helvetica Neue", "Unbounded", "Russo One", "Montserrat", "Oswald", "JetBrains Mono"];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function usePosterEditor(controls: PosterControls) {
  const { editing, saved } = controls;
  const [draft, setDraft] = useState(saved);
  const [selected, select] = useState<Part>("art");
  const [expanded, expand] = useState(true);
  const [busy, setBusy] = useState(false);
  const undo = useRef<PosterLayout[]>([]);
  const drag = useRef<{ id: number; x: number; y: number; width: number; origin: Placement }>();
  const layout = editing ? draft : saved;
  const placement = layout[selected] || {};
  const layers = Object.keys(layout).filter((key): key is Layer => /^layer-\d+$/.test(key) && !!layout[key as Layer]);
  function addLayer(item: Placement) {
    const key: Layer = `layer-${Date.now()}`;
    patch({ [key]: item });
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
  function block(part: Part) {
    const { x = 0, y = 0, size = 100, angle = 0, opacity = 100 } = layout[part] || {};
    const style: CSSProperties = {
      translate: x || y ? x + "cqw " + y + "cqw" : undefined,
      scale: size === 100 ? undefined : size / 100,
      rotate: angle ? angle + "deg" : undefined,
      opacity: opacity / 100,
    };
    if (!editing) return { style };
    return {
      style,
      "data-poster-block": part,
      "data-selected": selected === part,
      onClickCapture: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); },
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (busy || e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        checkpoint();
        select(part);
        expand(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY,
          width: e.currentTarget.parentElement!.clientWidth, origin: layout[part] || {} };
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId || !e.currentTarget.hasPointerCapture(d.id)) return;
        move(part, {
          x: clamp((d.origin.x || 0) + (e.clientX - d.x) * 100 / d.width, -95, 95),
          y: clamp((d.origin.y || 0) + (e.clientY - d.y) * 100 / d.width, -95, 95),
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

  const panel = editing && <aside className="pe" aria-label="Конструктор афиши">
    <fieldset disabled={busy}>
      <div className="pe-bar">
        <button onClick={() => expand(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronDown/> : <ChevronUp/>} Афиша · {controls.mobile ? "Телефон" : "ПК"}
        </button>
        <button title="Отменить изменение" aria-label="Отменить изменение" disabled={!undo.current.length}
          onClick={() => setDraft(undo.current.pop()!)}><Undo2/></button>
        <button onClick={controls.cancel} aria-label="Выйти без сохранения" title="Выйти без сохранения"><X/></button>
        <button className="pe-done" onClick={() => run(() => controls.save(draft))}>
          <Check/>{busy ? "Сохранение…" : "Готово"}
        </button>
      </div>
      {expanded && <div className="pe-body">
        <div className="pe-row">
          {(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
            <button key={key} aria-pressed={selected === key} onClick={() => select(key)}>{labels[key]}</button>)}
          {layers.map((key,i) => <button key={key} aria-pressed={selected === key} onClick={() => select(key)}>
            {draft[key]?.image ? "Фото" : "Текст"} {i+1}
          </button>)}
        </div>
        <div className="pe-row">
          <button onClick={() => addLayer({caption:"Текст"})}>+ Текст</button>
          <label className="pe-file">+ Фото / GIF
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run(async () => addLayer({image: await controls.upload(file)}));
            }}/>
          </label>
          {layers.some(key => key === selected) && <button onClick={() => { patch({[selected]: undefined}); select("art"); }}>Удалить слой</button>}
        </div>
        {placement.caption !== undefined && <input type="text" maxLength={120} aria-label="Текст слоя" value={placement.caption}
          onChange={e => patch({[selected]: {...placement, caption:e.target.value}})}/>}
        {selected === "art" && <div className="pe-row">
          <label className="pe-file"><ImagePlus/> Заменить обложку
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run(async () => patch({cover: await controls.upload(file)}));
            }}/>
          </label>
          {layout.cover && <button onClick={() => patch({cover: undefined})}>Вернуть иллюстрацию</button>}
        </div>}
        {(selected === "name" || selected === "bio") && <input type="text" aria-label={labels[selected]}
          placeholder={selected === "name" ? "Имя из профиля" : "Описание из профиля"}
          maxLength={selected === "name" ? 70 : 350}
          value={(selected === "name" ? draft.title : draft.description) ?? ""}
          onChange={e => patch(selected === "name" ? {title: e.target.value} : {description: e.target.value})}/>}
        <div className="pe-ranges">
          {([["x","X",-95,95,0],["y","Y",-95,95,0],["size","Размер",25,200,100],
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
          <select aria-label="Шрифт имени" value={draft.font || fonts[0]} onChange={e => patch({font:e.target.value})}>
            {fonts.map(f => <option key={f}>{f}</option>)}
          </select>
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
