import { Link } from 'react-router-dom';
import { Ellipsis, FileJson, FileSpreadsheet, Film, Gauge, Import, Upload, User } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { downloadBookmarks } from '@/utils/exportBookmarks';
import type { ContentBookmark } from '@/types/anime';

interface Props {
  items: ContentBookmark[];
  userId?: string | null;
  loading: boolean;
  onImport: (source: 'auto' | 'letterboxd') => void;
}

export default function BookmarkActions({ items, userId, loading, onImport }: Props) {
  const save = (format: 'json' | 'csv') => {
    try {
      downloadBookmarks(items, format);
    } catch {
      toast.error('Не удалось скачать коллекцию. Попробуйте ещё раз.');
    }
  };
  const row = 'min-h-11 cursor-pointer gap-3 rounded-lg px-3 font-medium [&_svg]:size-4 [&_svg]:text-amber-400';
  const disabled = loading || !items.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Действия с коллекцией" title="Действия с коллекцией"
          className="relative grid size-11 shrink-0 place-items-center rounded-full border border-white/20 bg-black/40 text-white transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-amber-300 data-[state=open]:bg-amber-300 data-[state=open]:text-black">
          <Ellipsis size={22} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12}
        className="z-[120] w-64 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-2xl p-1.5">
        <DropdownMenuItem asChild className={row}><Link to="/rated"><Gauge/>Оценённые</Link></DropdownMenuItem>
        {userId && <DropdownMenuItem asChild className={row}>
          <Link to={`/profile/${userId}`}><User/>Мой профиль</Link>
        </DropdownMenuItem>}
        <DropdownMenuItem asChild className={row}><Link to="/quick-pick"><Film/>Быстрый разбор</Link></DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuItem className={row} onSelect={() => onImport('letterboxd')}><Import/>Импорт из Letterboxd</DropdownMenuItem>
        <DropdownMenuItem className={row} onSelect={() => onImport('auto')}><Upload/>Импорт из файла</DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuLabel className="flex justify-between px-3 text-xs opacity-70">
          Экспорт всей коллекции <span className="font-mono tabular-nums">{loading ? '…' : items.length}</span>
        </DropdownMenuLabel>
        <DropdownMenuItem className={row} disabled={disabled} onSelect={() => save('json')}><FileJson/>Скачать JSON</DropdownMenuItem>
        <DropdownMenuItem className={row} disabled={disabled} onSelect={() => save('csv')}><FileSpreadsheet/>Скачать CSV</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
