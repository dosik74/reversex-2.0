import { siteLogo } from "@/brand";
import { Bookmark, Layers, Link } from 'lucide-react';
import './launcher.css';

const home = 'https://reversex-2-0.vercel.app';

export default function Launcher({ language, openUrl, showActions }: {
  language: 'ru' | 'en';
  openUrl: () => void;
  showActions?: boolean;
}) {
  const ru = language === 'ru';
  const bookmarks = ru ? 'Закладки' : 'Bookmarks';
  const lists = ru ? 'Списки' : 'Lists';
  const url = ru ? 'Открыть ссылку' : 'Open URL';

  return (
    <div className="rx-launch mb-8 flex flex-col items-center gap-2">
      {showActions && <div className="rx-shortcuts" role="group" aria-label={ru ? 'Быстрые действия' : 'Quick actions'}>
        <a href={home + '/bookmarks'} aria-label={bookmarks}>
          <Bookmark /><span>{bookmarks}</span>
        </a>
        <button type="button" onClick={openUrl} aria-label={url} aria-haspopup="dialog">
          <Link /><span>{url}</span>
        </button>
        <a href={home + '/lists'} aria-label={lists}>
          <Layers /><span>{lists}</span>
        </a>
      </div>}
      <a className="rx-launch-logo" href={home} title="ReverseX">
        <img src={siteLogo} alt="ReverseX" className="h-24 md:h-28 w-auto" />
      </a>
    </div>
  );
}
