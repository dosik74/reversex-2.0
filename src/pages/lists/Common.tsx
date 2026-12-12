import { Score } from '@/components/ui/Score';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Heart, Image as ImageIcon, Loader2, FilePen, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { likeList, published, localId, type Item, type Row, type Saved } from './data';

export function Loading() {
  return (
    <span className="line muted loading" role="status">
      <Loader2 className="spin" /> Загрузка…
    </span>
  );
}
export function Cover({ item }: { item: Item }) {
  const [failed, set] = useState('');
  return (
    <span className="art">
      {item.cover && failed !== item.cover ? (
        <img
          src={item.cover}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => set(item.cover)}
        />
      ) : (
        <span>
          <ImageIcon />
          {item.name.slice(0, 32)}
        </span>
      )}
    </span>
  );
}
export function Rating({ item }: { item: Item }) {
  if (!item.rating) return null;
  const source = item.kind === 'character' ? 'Оценка автора' : item.media === 'game' ? 'RAWG' : 'TMDB';
  return <Score value={item.rating} className="rating" source={source} />;
}
export function Visibility({ list }: { list: Saved }) {
  if (published(list)) return null;
  return (
    <span className="privacy">
      {!list.items.length || localId(list.id) ? (
        <>
          <FilePen />
          Черновик
        </>
      ) : (
        <>
          <Lock />
          Приватный
        </>
      )}
    </span>
  );
}
export function Like({ row, uid }: { row: Row; uid: string }) {
  const client = useQueryClient();
  const [pending, set] = useState<boolean | null>(null);
  const liked = pending ?? row.liked;
  const count = row.likes + Number(liked) - Number(row.liked);
  const body = (
    <>
      <Heart fill={liked ? 'currentColor' : 'none'} size={17} />
      {count}
    </>
  );
  if (!published(row.list))
    return (
      <span className="line muted" title="Лайки доступны для публичных списков">
        {body}
      </span>
    );
  if (!uid)
    return (
      <Link className="line like" to="/auth" title="Войти, чтобы поставить лайк">
        {body}
      </Link>
    );
  return (
    <button
      className="line like"
      disabled={pending !== null}
      aria-pressed={liked}
      aria-label={(liked ? 'Убрать лайк' : 'Поставить лайк') + ', ' + count}
      onClick={async () => {
        set(!liked);
        try {
          await likeList(row.list.id, !liked, uid);
          await client.invalidateQueries({ queryKey: ['lists', uid] });
        } catch {
          toast.error('Не удалось изменить лайк');
        } finally {
          set(null);
        }
      }}
    >
      {body}
    </button>
  );
}
export function Montage({ items }: { items: Item[] }) {
  return (
    <div className="montage" data-count={Math.min(items.length, 5)} aria-hidden>
      {items.slice(0, 5).map((item, i) => (
        <div key={i}>
          <Cover item={item} />
          {i === 4 && items.length > 5 && <b>+{items.length - 5}</b>}
        </div>
      ))}
      {!items.length && <FilePen size={44} />}
    </div>
  );
}
export function Miss({ retry }: { retry: () => void }) {
  return (
    <div className="line muted loading" role="alert">
      Не удалось загрузить данные.{' '}
      <button className="btn" onClick={retry}>
        Повторить
      </button>
    </div>
  );
}
