import { gameStatuses, type GameItem } from "@/utils/gameItem";
import { Bookmark, BookmarkCheck, Check, Trash2, Trophy } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useBookmarks } from "@/context/BookmarkContext";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ContentStatus } from "@/types/anime";

export function GameTop({game, compact}: {game: GameItem; compact?: boolean}) {
  const {userId, isInTop50, toggleTop50} = useBookmarks();
  const navigate = useNavigate();
  const id = String(game.id);
  const active = isInTop50("game", id);
  const label = active ? "Убрать из Топ-50" : "Добавить в Топ-50";
  return <button type="button" className="gx-top" aria-pressed={active} aria-label={label+" · "+game.name} title={label}
    onClick={() => userId ? toggleTop50("game",{id,title:game.name,posterUrl:game.background_image}) : navigate("/auth")}>
    <Trophy size={17} fill={active?"currentColor":"none"}/>{!compact && (active?"В моём Топ-50":"В Топ-50")}
  </button>;
}

export function GameSave({game, compact}: {game:GameItem; compact?:boolean}) {
  const {userId,getBookmark,setStatus,removeBookmark} = useBookmarks();
  const navigate = useNavigate();
  const id = String(game.id);
  const saved = getBookmark("game",id);
  const label = saved ? gameStatuses[saved.status] : "В закладки";
  return <DropdownMenu>
    <DropdownMenuTrigger className="gx-save" aria-label={"Закладки · "+game.name} title={label} data-saved={!!saved}>
      {saved?<BookmarkCheck size={18}/>:<Bookmark size={18}/>}{!compact && label}
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="z-[200] min-w-48">
      {!userId ? <DropdownMenuItem onSelect={()=>navigate("/auth")}>Войти для сохранения</DropdownMenuItem> :
      (Object.keys(gameStatuses) as ContentStatus[]).map(status=>
        <DropdownMenuItem key={status} onSelect={()=>setStatus({contentType:"game", contentId:id, title:game.name,
          posterUrl:game.background_image, externalRating:game.rating, releaseYear:game.released?.slice(0,4),
          genre:game.genres?.map(g=>g.name).join(", "), status})}>
          {gameStatuses[status]} {saved?.status===status && <Check className="ml-auto" size={15}/>}
        </DropdownMenuItem>)}
      {saved && <DropdownMenuItem onSelect={()=>removeBookmark("game",id)}><Trash2 size={14} className="mr-2"/>Убрать из закладок</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>;
}
