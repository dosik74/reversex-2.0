import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookmarkPlus, Check, SkipForward, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useBookmarks } from "@/context/BookmarkContext";
import type { ContentBookmark } from "@/types/anime";
import type { GameItem } from "@/utils/gameItem";

type Choice = "planned" | "watched" | "skip";

export default function GameQuickPick({games,close,more,busy}:{
  games:GameItem[];close:()=>void;more?:()=>void;busy:boolean;
}) {
  const {userId,loading,getBookmark,addNewBookmarks,undoNewBookmark}=useBookmarks();
  const [history,setHistory]=useState<{id:number;row?:ContentBookmark}[]>([]);
  const [saving,setSaving]=useState(false);
  const start=useRef<{x:number;y:number}>();
  const queue=games.filter(g=>!getBookmark("game",String(g.id))&&!history.some(h=>h.id===g.id));
  const game=queue[0];
  async function choose(choice:Choice) {
    if (!game || saving || !userId || loading) return;
    setSaving(true);
    try {
      const row=choice==="skip"?undefined:(await addNewBookmarks([{
        content_type:"game",content_id:String(game.id),title:game.name,status:choice,
        poster_url:game.background_image||"",external_rating:game.rating||0,release_year:game.released?.slice(0,4)||null,
        synopsis:"",genre:game.genres?.map(g=>g.name).join(", "),
      }]))[0];
      setHistory(prev=>[...prev,{id:game.id,row}]);
    } catch {toast.error("Не удалось сохранить игру");}
    finally {setSaving(false);}
  }
  async function undo(){
    const last=history.at(-1);
    if(!last||saving)return;
    setSaving(true);
    try {
      if(last.row)await undoNewBookmark(last.row);
      setHistory(prev=>prev.slice(0,-1));
    } catch {toast.error("Не удалось отменить действие");}
    finally {setSaving(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open)close()}}>
    <DialogContent aria-describedby={undefined} className="gx-quick" onKeyDown={e=>{
      if(e.repeat)return;
      if(e.key==="ArrowLeft")void choose("skip");
      if(e.key==="ArrowRight")void choose("watched");
      if(e.key==="ArrowUp"){e.preventDefault();void choose("planned");}
    }}>
      <DialogTitle>Быстрый разбор игр</DialogTitle>
      {!userId?<Link to="/auth">Войти, чтобы добавить игры</Link>:loading?<p>Проверяем закладки…</p>:game?<div key={game.id} className="gx-deck"
        onTouchStart={e=>{start.current={x:e.touches[0].clientX,y:e.touches[0].clientY};}}
        onTouchEnd={e=>{
          const point=start.current;if(!point)return;
          const dx=e.changedTouches[0].clientX-point.x,dy=e.changedTouches[0].clientY-point.y;
          if(Math.max(Math.abs(dx),Math.abs(dy))<55)return;
          if(Math.abs(dx)>Math.abs(dy))void choose(dx>0?"watched":"skip");
          else if(dy<0)void choose("planned");
        }}>
        {game.background_image&&<img src={game.background_image} alt=""/>}
        <h3>{game.name}</h3>
        <div>
          <button disabled={saving} title="Стрелка влево" onClick={()=>choose("skip")}><SkipForward/>Пропустить</button>
          <button disabled={saving} title="Стрелка вверх" onClick={()=>choose("planned")}><BookmarkPlus/>В планах</button>
          <button disabled={saving} title="Стрелка вправо" onClick={()=>choose("watched")}><Check/>Пройдено</button>
        </div>
      </div>:busy?<p>Загружаем игры…</p>:more?<button onClick={more}>Загрузить ещё игры</button>:<p>Все игры в этой подборке разобраны</p>}
      {userId&&<button disabled={!history.length||saving} onClick={undo}><Undo2 size={16}/>Отменить последнее</button>}
    </DialogContent>
  </Dialog>;
}
