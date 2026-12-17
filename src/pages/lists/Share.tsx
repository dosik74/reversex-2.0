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
  canvas.height = template ? 1500 : 900;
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
  c.fillRect(0, 0, 1200, canvas.height);
  function label(text: string, x: number, y: number, size: number, width: number, color = '#fff') {
    c.fillStyle = color;
    c.font = '700 ' + size + 'px "Manrope Variable", Inter, Arial, sans-serif';
    c.fillText(text, x, y, width);
  }
  if (template) {
    const W = 1200,
      H = 1500,
      M = 56,
      CW = W - M * 2;
    const SERIF = 'Georgia, "Times New Roman", serif';
    const spaced = (px: string) => {
      (c as unknown as { letterSpacing?: string }).letterSpacing = px;
    };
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
    const sparkle = (x: number, y: number, r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 ? r * 0.22 : r;
        const a = -Math.PI / 2 + (i * Math.PI) / 4;
        const px = x + Math.cos(a) * rad,
          py = y + Math.sin(a) * rad;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.closePath();
      c.fill();
    };
    const divider = (y: number) => {
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(M, y, CW / 2 - 90, 2);
      c.fillRect(M + CW / 2 + 90, y, CW / 2 - 90, 2);
      sparkle(W / 2, y + 1, 17, '#ffffff');
      sparkle(W / 2 - 70, y + 1, 9, 'rgba(255,255,255,0.75)');
      sparkle(W / 2 + 70, y + 1, 9, 'rgba(255,255,255,0.75)');
    };
    // Near-black background with a faint purple glow (reference style).
    c.fillStyle = '#07040a';
    c.fillRect(0, 0, W, H);
    for (const [gx, gy, alpha] of [
      [1080, 120, 0.2],
      [120, 1380, 0.13],
    ] as const) {
      const glow = c.createRadialGradient(gx, gy, 0, gx, gy, 720);
      glow.addColorStop(0, 'rgba(120,72,255,' + alpha + ')');
      glow.addColorStop(1, 'rgba(120,72,255,0)');
      c.fillStyle = glow;
      c.fillRect(0, 0, W, H);
    }
    // Header: site logo + wordmark, counter on the right.
    if (logo) c.drawImage(logo, M - 2, 46, 54, 54);
    spaced('6px');
    label('REVERSEX', M + 68, 86, 25, 340, '#ffffff');
    spaced('3px');
    c.textAlign = 'right';
    label(entries.length + ' / 6 ЖАНРОВ', W - M, 86, 21, 300, '#b9a8e8');
    c.textAlign = 'left';
    spaced('0px');
    divider(132);
    // Big serif title, like the reference poster headline.
    const titleText = list.title.toLocaleUpperCase('ru-RU');
    let titleSize = 78;
    let titleLines: string[] = [];
    while (titleSize >= 40) {
      c.font = '700 ' + titleSize + 'px ' + SERIF;
      titleLines = wrap(titleText, CW, 2);
      if (titleLines.length <= 2) break;
      titleSize -= 5;
    }
    const titleLh = titleSize * 1.08;
    c.fillStyle = '#ffffff';
    titleLines.forEach((line, i) => {
      c.font = '700 ' + titleSize + 'px ' + SERIF;
      c.fillText(line, M, 232 + i * titleLh, CW);
    });
    // Intro paragraph under the title.
    const intro =
      list.description.trim() ||
      'Шесть жанров — шесть аниме: одно лучшее в каждом. Романтика, триллер, сёнэн, иссэкай, экшн и сэйнэн в одной подборке.';
    c.font = '500 25px "Manrope Variable", Inter, Arial, sans-serif';
    const introLines = wrap(intro, CW - 180, 4);
    introLines.forEach((line, i) => label(line, M, 232 + (titleLines.length - 1) * titleLh + 58 + i * 34, 25, CW - 180, '#d8d0f2'));
    const gridTop = 232 + (titleLines.length - 1) * titleLh + 58 + (introLines.length - 1) * 34 + 56;
    divider(gridTop - 34);
    // Genre panels: 2 columns x 3 rows, white borders, purple-duotone posters.
    const gap = 20,
      cols = 2,
      rows = 3,
      panelW = (CW - gap * (cols - 1)) / cols,
      footerY = H - 116,
      panelH = (footerY - gridTop - gap * (rows - 1)) / rows;
    ANIME_GENRES.forEach((g, idx) => {
      const col = idx % cols,
        row = Math.floor(idx / cols);
      const x = M + col * (panelW + gap),
        y = gridTop + row * (panelH + gap);
      const e = entries.find((i) => i.genre === g.id);
      const color = GENRE_COLORS[g.id] ?? '#c4b5fd';
      c.save();
      c.beginPath();
      c.roundRect(x, y, panelW, panelH, 4);
      c.clip();
      if (e) {
        c.fillStyle = '#17102a';
        c.fillRect(x, y, panelW, panelH);
        const im = images[entries.indexOf(e)];
        if (im) {
          // Purple duotone like the reference artwork.
          try {
            c.filter = 'grayscale(1) contrast(1.1) brightness(0.98)';
          } catch {
            c.filter = 'none';
          }
          const scale = Math.max(panelW / im.width, panelH / im.height);
          c.drawImage(im, x + (panelW - im.width * scale) / 2, y + (panelH - im.height * scale) * 0.3, im.width * scale, im.height * scale);
          c.filter = 'none';
          c.globalCompositeOperation = 'multiply';
          c.fillStyle = '#b3a1ff';
          c.fillRect(x, y, panelW, panelH);
          c.globalCompositeOperation = 'screen';
          c.fillStyle = 'rgba(76,44,180,0.38)';
          c.fillRect(x, y, panelW, panelH);
          c.globalCompositeOperation = 'source-over';
        } else {
          c.font = '700 110px ' + SERIF;
          c.fillStyle = '#b9a8e8';
          c.textAlign = 'center';
          c.fillText(e.name.slice(0, 1), x + panelW / 2, y + panelH / 2 + 40, panelW - 24);
          c.textAlign = 'left';
        }
        // Scrims for the genre tag (top) and the title (bottom).
        const topScrim = c.createLinearGradient(0, y, 0, y + panelH * 0.34);
        topScrim.addColorStop(0, 'rgba(0,0,0,0.55)');
        topScrim.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = topScrim;
        c.fillRect(x, y, panelW, panelH * 0.34);
        const bottomScrim = c.createLinearGradient(0, y + panelH * 0.52, 0, y + panelH);
        bottomScrim.addColorStop(0, 'rgba(0,0,0,0)');
        bottomScrim.addColorStop(1, 'rgba(0,0,0,0.88)');
        c.fillStyle = bottomScrim;
        c.fillRect(x, y + panelH * 0.52, panelW, panelH * 0.48);
      } else {
        c.fillStyle = '#0b0813';
        c.fillRect(x, y, panelW, panelH);
        c.font = '700 36px ' + SERIF;
        c.fillStyle = color;
        c.textAlign = 'center';
        c.fillText(g.label.toUpperCase(), x + panelW / 2, y + panelH / 2, panelW - 40);
        spaced('4px');
        label('НЕ ВЫБРАНО', x + panelW / 2, y + panelH / 2 + 38, 17, panelW - 40, '#8d84ad');
        spaced('0px');
        c.textAlign = 'left';
      }
      c.restore();
      // White panel border (reference framing).
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(x, y, panelW, panelH, 4);
      c.stroke();
      // Genre tag.
      spaced('3px');
      c.fillStyle = color;
      c.beginPath();
      c.arc(x + 26, y + 31, 6, 0, Math.PI * 2);
      c.fill();
      label(g.label.toUpperCase(), x + 42, y + 38, 20, panelW - 60, e ? '#ffffff' : color);
      spaced('0px');
      if (e) {
        // Anime title in big serif caps inside the panel, rating below.
        const nameText = e.name.toLocaleUpperCase('ru-RU');
        let nameSize = 34;
        let nameLines: string[] = [];
        while (nameSize >= 22) {
          c.font = '700 ' + nameSize + 'px ' + SERIF;
          nameLines = wrap(nameText, panelW - 40, 2);
          if (nameLines.length <= 2) break;
          nameSize -= 2;
        }
        c.fillStyle = '#ffffff';
        nameLines.forEach((line, i) => {
          c.font = '700 ' + nameSize + 'px ' + SERIF;
          c.fillText(line, x + 20, y + panelH - 58 - (nameLines.length - 1 - i) * (nameSize * 1.12), panelW - 40);
        });
        const meta = [
          e.rating ? 'TMDB ' + e.rating.toFixed(1) : '',
          (e as { year?: string }).year ?? '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (meta) {
          spaced('2px');
          label(meta.toUpperCase(), x + 20, y + panelH - 24, 18, panelW - 40, '#cdbcfd');
          spaced('0px');
        }
      }
    });
    // Footer credit, centered like the reference.
    divider(H - 104);
    const now = new Date();
    const stamp =
      String(now.getDate()).padStart(2, '0') +
      '.' +
      String(now.getMonth() + 1).padStart(2, '0') +
      '.' +
      now.getFullYear() +
      ' ' +
      String(now.getHours()).padStart(2, '0') +
      ':' +
      String(now.getMinutes()).padStart(2, '0');
    spaced('4px');
    c.textAlign = 'center';
    c.font = '700 21px "Manrope Variable", Inter, Arial, sans-serif';
    c.fillStyle = '#e9e3ff';
    c.fillText('DESIGNED BY @' + author.toUpperCase() + '  ·  ' + stamp, W / 2, H - 58, CW);
    spaced('0px');
    c.textAlign = 'left';
    // Outer frame over everything.
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 2;
    c.strokeRect(24, 24, W - 48, H - 48);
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
