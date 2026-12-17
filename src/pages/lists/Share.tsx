import { useEffect, useState } from 'react';
import { Download, Link2, Share2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { ANIME_GENRES, code, countLabel, published, type Row } from './data';
import { Loading } from './Common';
import { siteLogo } from '@/brand';

const GENRE_COLORS: Record<string, string> = {
  romance: '#fb7185',
  thriller: '#fb4d3d',
  shonen: '#38bdf8',
  isekai: '#4ade80',
  action: '#fb923c',
  seinen: '#a78bfa',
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
    // Background: near-black navy, light rays top-left, ember glow bottom-left.
    c.fillStyle = '#05060e';
    c.fillRect(0, 0, W, H);
    const glowTR = c.createRadialGradient(W - 80, 80, 0, W - 80, 80, 760);
    glowTR.addColorStop(0, 'rgba(84,72,220,0.22)');
    glowTR.addColorStop(1, 'rgba(84,72,220,0)');
    c.fillStyle = glowTR;
    c.fillRect(0, 0, W, H);
    c.save();
    c.globalCompositeOperation = 'screen';
    for (const [x2, alpha, wdt] of [
      [420, 0.1, 150],
      [640, 0.07, 90],
      [220, 0.06, 60],
    ] as const) {
      const ray = c.createLinearGradient(0, 0, x2, H * 0.55);
      ray.addColorStop(0, 'rgba(190,214,255,' + alpha + ')');
      ray.addColorStop(1, 'rgba(190,214,255,0)');
      c.fillStyle = ray;
      c.beginPath();
      c.moveTo(-40, -20);
      c.lineTo(wdt, -20);
      c.lineTo(x2 + wdt, H * 0.6);
      c.lineTo(x2 - wdt * 0.4, H * 0.6);
      c.closePath();
      c.fill();
    }
    c.restore();
    const emberGrad = c.createRadialGradient(30, H - 10, 0, 30, H - 10, 540);
    emberGrad.addColorStop(0, 'rgba(255,102,0,0.34)');
    emberGrad.addColorStop(1, 'rgba(255,102,0,0)');
    c.fillStyle = emberGrad;
    c.fillRect(0, H - 560, 660, 560);
    for (let i = 0; i < 70; i++) {
      const ex = (i * 137 + 41) % 380,
        ey = H - ((i * 89 + 13) % 280),
        er = 1 + ((i * 7) % 3);
      c.fillStyle = 'rgba(255,' + (120 + ((i * 37) % 90)) + ',40,' + (0.25 + ((i * 11) % 60) / 100) + ')';
      c.beginPath();
      c.arc(ex, ey, er, 0, Math.PI * 2);
      c.fill();
    }
    // Header: logo + wordmark left, counter pill right.
    if (logo) c.drawImage(logo, M - 2, 44, 50, 50);
    spaced('6px');
    label('REVERSEX', M + 64, 82, 24, 320, '#ffffff');
    spaced('2px');
    c.font = '600 20px "Manrope Variable", Inter, Arial, sans-serif';
    const counterText = entries.length + ' / 6 ЖАНРОВ';
    const pillW = c.measureText(counterText).width + 48;
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.roundRect(W - M - pillW, 50, pillW, 44, 22);
    c.stroke();
    c.fillStyle = '#aebadd';
    c.textAlign = 'center';
    c.fillText(counterText, W - M - pillW / 2, 79, pillW - 24);
    c.textAlign = 'left';
    spaced('0px');
    // Centered serif title with a cyan-to-violet gradient.
    const titleText = list.title.toLocaleUpperCase('ru-RU');
    let titleSize = 94;
    let titleLines: string[] = [];
    while (titleSize >= 42) {
      c.font = '700 ' + titleSize + 'px ' + SERIF;
      titleLines = wrap(titleText, CW, 2);
      if (titleLines.length <= 2) break;
      titleSize -= 5;
    }
    const titleGrad = c.createLinearGradient(M, 0, W - M, 0);
    titleGrad.addColorStop(0, '#a5f3fc');
    titleGrad.addColorStop(0.45, '#93c5fd');
    titleGrad.addColorStop(0.75, '#c4b5fd');
    titleGrad.addColorStop(1, '#e9d5ff');
    c.fillStyle = titleGrad;
    c.textAlign = 'center';
    titleLines.forEach((line, i) => {
      c.font = '700 ' + titleSize + 'px ' + SERIF;
      c.fillText(line, W / 2, i === 0 ? 218 : 218 + titleSize * 1.12, CW);
    });
    c.textAlign = 'left';
    // Tilted neon panels: genre label above, anime name inside bottom-left.
    const gap = 36,
      cols = 2,
      panelW = (CW - gap) / cols,
      panelH = 238,
      labelH = 62,
      gridTop = 218 + (titleLines.length - 1) * titleSize * 1.12 + 74;
    const tilts = [-0.028, 0.018, -0.032, 0.024, -0.045, 0.028];
    const offsets = [-10, 18, 14, -6, -16, 10];
    ANIME_GENRES.forEach((g, idx) => {
      const col = idx % cols,
        row = Math.floor(idx / cols);
      const cx = M + col * (panelW + gap) + panelW / 2,
        cy = gridTop + row * (panelH + labelH + 26) + labelH + panelH / 2 + offsets[idx];
      const e = entries.find((i) => i.genre === g.id);
      const color = GENRE_COLORS[g.id] ?? '#c4b5fd';
      c.save();
      c.translate(cx, cy);
      c.rotate(tilts[idx]);
      // Genre label above the panel (left column left-aligned, right column right-aligned).
      c.save();
      c.shadowColor = color;
      c.shadowBlur = 22;
      c.fillStyle = color;
      c.font = '800 46px "Manrope Variable", Inter, Arial, sans-serif';
      spaced('1px');
      if (col === 0) c.fillText(g.label.toUpperCase(), -panelW / 2 + 8, -panelH / 2 - 18, panelW);
      else {
        c.textAlign = 'right';
        c.fillText(g.label.toUpperCase(), panelW / 2 - 8, -panelH / 2 - 18, panelW);
        c.textAlign = 'left';
      }
      c.restore();
      spaced('0px');
      // Poster.
      c.save();
      c.beginPath();
      c.roundRect(-panelW / 2, -panelH / 2, panelW, panelH, 14);
      c.clip();
      c.fillStyle = '#141126';
      c.fillRect(-panelW / 2, -panelH / 2, panelW, panelH);
      if (e) {
        const im = images[entries.indexOf(e)];
        if (im) {
          const scale = Math.max(panelW / im.width, panelH / im.height);
          c.drawImage(im, -panelW / 2 + (panelW - im.width * scale) / 2, -panelH / 2 + (panelH - im.height * scale) * 0.3, im.width * scale, im.height * scale);
        } else {
          c.font = '700 120px ' + SERIF;
          c.fillStyle = '#c4b5fd';
          c.textAlign = 'center';
          c.fillText(e.name.slice(0, 1), 0, 42, panelW - 24);
          c.textAlign = 'left';
        }
        const scrim = c.createLinearGradient(0, panelH * 0.1, 0, panelH / 2);
        scrim.addColorStop(0, 'rgba(0,0,0,0)');
        scrim.addColorStop(1, 'rgba(0,0,0,0.62)');
        c.fillStyle = scrim;
        c.fillRect(-panelW / 2, panelH * 0.1, panelW, panelH * 0.4);
        // Anime name, bold white, bottom-left inside the panel.
        const nameText = e.name.toLocaleUpperCase('ru-RU');
        let nameSize = 32;
        let nameLines: string[] = [];
        while (nameSize >= 21) {
          c.font = '800 ' + nameSize + 'px "Manrope Variable", Inter, Arial, sans-serif';
          nameLines = wrap(nameText, panelW - 40, 2);
          if (nameLines.length <= 2) break;
          nameSize -= 2;
        }
        c.shadowColor = 'rgba(0,0,0,0.85)';
        c.shadowBlur = 10;
        c.fillStyle = '#ffffff';
        nameLines.forEach((line, i) => {
          c.font = '800 ' + nameSize + 'px "Manrope Variable", Inter, Arial, sans-serif';
          c.fillText(line, -panelW / 2 + 20, panelH / 2 - 18 - (nameLines.length - 1 - i) * (nameSize * 1.15), panelW - 40);
        });
        c.shadowBlur = 0;
      } else {
        c.font = '700 30px ' + SERIF;
        c.fillStyle = '#8d84ad';
        c.textAlign = 'center';
        c.fillText('НЕ ВЫБРАНО', 0, 10, panelW - 40);
        c.textAlign = 'left';
      }
      c.restore();
      // Neon border with glow.
      c.save();
      c.shadowColor = color;
      c.shadowBlur = 26;
      c.strokeStyle = color;
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(-panelW / 2, -panelH / 2, panelW, panelH, 14);
      c.stroke();
      c.restore();
      c.restore();
    });
    // Footer credit, centered.
    spaced('5px');
    c.textAlign = 'center';
    c.font = '600 21px "Manrope Variable", Inter, Arial, sans-serif';
    c.fillStyle = '#aeb6c9';
    c.fillText('DESIGNED BY @' + author.toUpperCase(), W / 2, H - 52, CW);
    spaced('0px');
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
