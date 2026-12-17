import { useEffect, useState } from 'react';
import { Download, Link2, Share2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { ANIME_GENRES, code, countLabel, published, type Row } from './data';
import { Loading } from './Common';
import { siteLogo } from '@/brand';

const GENRE_COLORS: Record<string, string> = {
  romance: '#fb7185',
  thriller: '#c4b5fd',
  shonen: '#7dd3fc',
  isekai: '#6ee7b7',
  action: '#fdba74',
  seinen: '#f0abfc',
};

function image(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    // Keep the CORS image separate from the browser cache of ordinary <img> requests.
    const source = new URL(url);
    source.searchParams.set('rx-card', '1');
    img.src = source.href;
  });
}

async function render({ list, author }: Row) {
  const canvas = document.createElement('canvas');
  const template = list.kind === 'anime_genres';
  canvas.width = 1200;
  canvas.height = template ? 1240 : 900;
  const c = canvas.getContext('2d');
  const entries = template
    ? ANIME_GENRES.flatMap((g) => {
        const e = list.items.find((i) => i.genre === g.id);
        return e ? [e] : [];
      })
    : list.items.slice(0, 5);
  const images = await Promise.all(entries.map((e) => image(e.cover)));
  const logo = template ? await image(new URL(siteLogo, location.origin).href) : null;
  await document.fonts.ready;
  const bg = c.createLinearGradient(0, 0, 1040, 900);
  bg.addColorStop(0, '#283d74');
  bg.addColorStop(0.5, '#11121f');
  bg.addColorStop(1, '#381e53');
  c.fillStyle = bg;
  c.fillRect(0, 0, 1200, 900);
  function label(text: string, x: number, y: number, size: number, width: number, color = '#fff') {
    c.fillStyle = color;
    c.font = '700 ' + size + 'px "Manrope Variable", Inter, Arial, sans-serif';
    c.fillText(text, x, y, width);
  }
  if (template) {
    const W = 1200,
      H = 1240,
      M = 56,
      CW = W - M * 2;
    const wrap = (text: string, maxW: number, maxLines: number) => {
      const lines: string[] = [];
      let line = '';
      for (const word of text.split(/\s+/).filter(Boolean)) {
        const test = line ? line + ' ' + word : word;
        if (!line || c.measureText(test).width <= maxW) line = test;
        else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
      if (lines.length > maxLines) {
        const kept = lines.slice(0, maxLines);
        let last = kept[maxLines - 1];
        while (last.length > 1 && c.measureText(last + '…').width > maxW) last = last.slice(0, -1);
        kept[maxLines - 1] = last.trimEnd() + '…';
        return kept;
      }
      return lines;
    };
    const divider = (y: number) => {
      const grad = c.createLinearGradient(M, 0, W - M, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.fillRect(M, y, CW, 2);
    };
    // Header: site logo + name, genre counter on the right.
    if (logo) c.drawImage(logo, M - 4, 34, 62, 62);
    label('ReverseX', M + 72, 80, 36, 320, '#ffffff');
    label('списки · аниме по жанрам', M + 74, 106, 19, 340, '#aebbe0');
    c.textAlign = 'right';
    label(entries.length + ' из 6 жанров', W - M, 72, 28, 340, '#c0cdff');
    c.textAlign = 'left';
    divider(122);
    // Title (shrinks to stay within two lines).
    let titleSize = 58;
    let titleLines: string[] = [];
    while (titleSize >= 34) {
      c.font = '700 ' + titleSize + 'px "Manrope Variable", Inter, Arial, sans-serif';
      titleLines = wrap(list.title, CW, 2);
      if (titleLines.length <= 2) break;
      titleSize -= 4;
    }
    const lh = titleSize * 1.14;
    titleLines.forEach((line, i) => label(line, M, 192 + i * lh, titleSize, CW));
    // Genre grid: 3 x 2, one anime per genre, separated by gaps and chips.
    const gap = 22,
      cellW = (CW - gap * 2) / 3,
      posterH = titleLines.length > 1 ? 256 : 300,
      gridTop = 192 + (titleLines.length - 1) * lh + 52;
    ANIME_GENRES.forEach((g, idx) => {
      const col = idx % 3,
        row = Math.floor(idx / 3);
      const x = M + col * (cellW + gap),
        y = gridTop + row * (posterH + 96 + gap);
      const e = entries.find((i) => i.genre === g.id);
      const color = GENRE_COLORS[g.id] ?? '#c0cdff';
      c.save();
      c.beginPath();
      c.roundRect(x, y, cellW, posterH, 18);
      if (e) {
        c.clip();
        c.fillStyle = '#343961';
        c.fillRect(x, y, cellW, posterH);
        const im = images[entries.indexOf(e)];
        if (im) {
          const scale = Math.max(cellW / im.width, posterH / im.height);
          c.drawImage(im, x + (cellW - im.width * scale) / 2, y + (posterH - im.height * scale) * 0.3, im.width * scale, im.height * scale);
        } else {
          c.textAlign = 'center';
          label(e.name.slice(0, 1), x + cellW / 2, y + posterH / 2 + 40, 110, cellW - 24, '#b8c8ff');
          c.textAlign = 'left';
        }
      } else {
        c.fillStyle = 'rgba(255,255,255,0.04)';
        c.fill();
        c.setLineDash([12, 9]);
        c.strokeStyle = 'rgba(255,255,255,0.28)';
        c.lineWidth = 2;
        c.stroke();
        c.setLineDash([]);
        c.textAlign = 'center';
        label(g.label, x + cellW / 2, y + posterH / 2, 32, cellW - 32, color);
        label('не выбрано', x + cellW / 2, y + posterH / 2 + 36, 20, cellW - 32, '#8d97b0');
        c.textAlign = 'left';
      }
      c.restore();
      // Genre chip on the poster corner.
      c.font = '700 19px "Manrope Variable", Inter, Arial, sans-serif';
      const chipText = g.label.toUpperCase();
      const chipW = c.measureText(chipText).width + 48;
      c.fillStyle = 'rgba(6,10,24,0.78)';
      c.beginPath();
      c.roundRect(x + 12, y + 12, chipW, 38, 19);
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.arc(x + 32, y + 31, 7, 0, Math.PI * 2);
      c.fill();
      label(chipText, x + 48, y + 38, 19, chipW - 40, '#ffffff');
      // Anime name under the poster, then rating/year.
      if (e) {
        c.font = '700 26px "Manrope Variable", Inter, Arial, sans-serif';
        wrap(e.name, cellW - 4, 2).forEach((line, i) => label(line, x + 2, y + posterH + 40 + i * 32, 26, cellW - 4));
        const meta = [
          e.rating ? 'TMDB ' + e.rating.toFixed(1) : '',
          (e as { year?: string }).year ?? '',
        ]
          .filter(Boolean)
          .join('  ·  ');
        if (meta) label(meta, x + 2, y + posterH + 40 + 64 + 4, 20, cellW - 4, '#91d6fd');
      }
    });
    // Footer: divider, username pill on the left, tags on the right.
    divider(H - 108);
    c.font = '700 30px "Manrope Variable", Inter, Arial, sans-serif';
    const userText = '@' + author;
    const pillW = c.measureText(userText).width + 52;
    c.fillStyle = 'rgba(255,255,255,0.09)';
    c.beginPath();
    c.roundRect(M, H - 88, pillW, 56, 28);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1.5;
    c.stroke();
    label(userText, M + 26, H - 51, 30, pillW - 40, '#ffffff');
    c.textAlign = 'right';
    label(
      list.tags.length ? list.tags.slice(0, 3).map((t) => '#' + t).join('  ') : 'ReverseX · Lists',
      W - M,
      H - 51,
      24,
      480,
      '#b9b5fe',
    );
    c.textAlign = 'left';
    return new Promise<File>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(new File([blob], 'ReverseX-Lists.png', { type: 'image/png' })) : reject(new Error()),
        'image/png',
      ),
    );
  }
  label('ReverseX   /   Lists', 62, 86, 30, 550, '#c0cdff');
  c.textAlign = 'right';
  label(countLabel(list), 1138, 86, 30, 360, '#c0cdff');
  c.textAlign = 'left';
  const w = (1076 - (entries.length - 1) * 12) / Math.max(entries.length, 1);
  entries.forEach((e, i) => {
    const x = 62 + i * (w + 12),
      y = 146,
      h = 350;
    c.save();
    c.beginPath();
    c.roundRect(x, y, w, h, 18);
    c.clip();
    c.fillStyle = '#343961';
    c.fillRect(x, y, w, h);
    const im = images[i];
    if (!im) {
      c.textAlign = 'center';
      label(e.name.slice(0, 1), x + w / 2, y + 200, 108, w - 12, '#b8c8ff');
      c.textAlign = 'left';
    } else {
      const scale = Math.max(w / im.width, h / im.height);
      c.drawImage(
        im,
        x + (w - im.width * scale) / 2,
        y + (h - im.height * scale) * 0.34,
        im.width * scale,
        im.height * scale,
      );
    }
    const shadow = c.createLinearGradient(0, y + 160, 0, y + h);
    shadow.addColorStop(0, 'transparent');
    shadow.addColorStop(1, '#050611ee');
    c.fillStyle = shadow;
    c.fillRect(x, y, w, h);
    if (e.kind === 'episode') {
      c.fillStyle = '#070917cc';
      c.fillRect(x + 14, y + 14, 116, 38);
      label(code(e), x + 24, y + 41, 22, 96);
    }
    if (list.ranked) label('#' + (i + 1), x + 18, y + h - 58, 42, w - 36);
    label(e.name, x + 18, y + h - 23, 21, w - 36);
    c.restore();
  });
  if (!entries.length) label('Черновик', 62, 340, 60, 1050, '#abb7db');
  let size = 80,
    lines: string[];
  do {
    lines = [''];
    c.font = '700 ' + size + 'px "Manrope Variable", Inter, Arial, sans-serif';
    for (const word of list.title.split(/\s+/)) {
      const idx = lines.length - 1;
      const next = lines[idx] ? lines[idx] + ' ' + word : word;
      if (lines[idx] && c.measureText(next).width > 1076) lines.push(word);
      else lines[idx] = next;
    }
    if (lines.length <= 3) break;
    size -= 4;
  } while (size >= 32);
  lines.forEach((line, i) => label(line, 62, 553 + size * 0.76 + i * size, size, 1076));
  label(author, 62, 844, 32, 650, '#d5ddff');
  c.textAlign = 'right';
  label(
    list.tags
      .slice(0, 2)
      .map((t) => '#' + t)
      .join('  '),
    1138,
    844,
    26,
    380,
    '#b9b5fe',
  );
  return new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(new File([blob], 'ReverseX-Lists.png', { type: 'image/png' })) : reject(new Error()),
      'image/png',
    ),
  );
}

function Preview({ row }: { row: Row }) {
  const [file, set] = useState<File>();
  const [url, preview] = useState('');
  const [failed, fail] = useState(false);
  const link = new URL('/lists/' + row.list.id, location.origin).href;
  const [manual, show] = useState(false);
  useEffect(() => {
    let active = true,
      src = '';
    render(row)
      .then((f) => {
        if (active) {
          src = URL.createObjectURL(f);
          preview(src);
          set(f);
        }
      })
      .catch(() => fail(true));
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [row]);
  return (
    <>
      {failed ? (
        <p>Не удалось создать изображение</p>
      ) : url ? (
        <img src={url} alt="Карточка списка" className="rounded-xl" />
      ) : (
        <Loading />
      )}
      <div className="actions">
        {published(row.list) && (
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                toast.success('Ссылка скопирована');
              } catch {
                show(true);
              }
            }}
          >
            <Link2 />
            Скопировать ссылку
          </button>
        )}
        {url && (
          <a className="btn primary" download={file.name} href={url}>
            <Download />
            Скачать PNG
          </a>
        )}
        {file && navigator.canShare?.({ files: [file] }) && (
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.share({ files: [file], title: row.list.title });
              } catch (e) {
                if ((e as Error).name !== 'AbortError') toast.error('Не удалось поделиться карточкой');
              }
            }}
          >
            <Share2 />
            Отправить
          </button>
        )}
      </div>
      {manual && <input readOnly autoFocus onFocus={(e) => e.target.select()} value={link} />}
    </>
  );
}

export default function Share({ row }: { row: Row }) {
  return (
    <Dialog>
      <DialogTrigger className="btn">
        <Share2 />
        Share
      </DialogTrigger>
      <DialogContent className="rxl share">
        <DialogTitle>Поделиться списком</DialogTitle>
        <DialogDescription>
          {published(row.list)
            ? 'Список доступен по ссылке.'
            : 'Ссылка появится после публикации. Карточку можно сохранить сейчас.'}
        </DialogDescription>
        <Preview row={row} />
      </DialogContent>
    </Dialog>
  );
}
