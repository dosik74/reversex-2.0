import { siteLogo } from '../brand';

export const themes = {
  plum: { label: 'Слива', background: '#191520', accent: '#c5a1ef' },
  ocean: { label: 'Океан', background: '#101c23', accent: '#74cfd8' },
  graphite: { label: 'Графит', background: '#000000', accent: '#c5cbd6' },
};
export type Appearance = { theme: keyof typeof themes; compact: boolean; tinted: boolean };
export const defaultAppearance: Appearance = { theme: 'graphite', compact: false, tinted: true };
export function appearance(input: Partial<Appearance> | null): Appearance {
  return {
    theme: input?.theme && Object.prototype.hasOwnProperty.call(themes, input.theme) ? input.theme : defaultAppearance.theme,
    compact: input?.compact === true, tinted: input?.tinted !== false,
  };
}
type SeasonImage = { label: string; cells: { number: number; score: number | null }[] };

export const bands = [
  { min: 10, color: '#ffda76', fill: '#382b0c', label: 'Masterpiece', range: '10.0' },
  { min: 9.7, color: '#60d6ff', fill: '#12688d', label: 'Absolute Cinema', range: '9.7–9.9' },
  { min: 9, color: '#24976a', fill: '#075539', label: 'Отлично', range: '9.0–9.6' },
  { min: 8, color: '#50e1a1', fill: '#237d5b', label: 'Очень хорошо', range: '8.0–8.9' },
  { min: 7, color: '#c6df73', fill: '#65662b', label: 'Хорошо', range: '7.0–7.9' },
  { min: 6, color: '#ffab68', fill: '#8d4d22', label: 'Средне', range: '6.0–6.9' },
  { min: 4, color: '#ff7e86', fill: '#913a42', label: 'Слабо', range: '4.0–5.9' },
  { min: 0, color: '#bb98ec', fill: '#654178', label: 'Плохо', range: '< 4.0' },
];

export function scoreText(score: number) {
  return score === 10 ? '10.0' : Math.min(score, 9.9).toFixed(1);
}
export function shade(score: number) {
  const value = Number(scoreText(score));
  return bands.find(b => value >= b.min) ?? bands[bands.length - 1];
}

async function artwork(src?: string) {
  if (!src) return null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  try {
    await Promise.race([img.decode(), new Promise((_, reject) => setTimeout(reject, 3500))]);
    return img;
  } catch { return null; }
}

async function brandFont() {
  try {
    const face = new FontFace('ChartBrand', 'url(/fonts/benzin-bold.woff2)');
    document.fonts.add(await face.load());
    return 'ChartBrand';
  } catch { return 'Arial'; }
}

export async function renderChart(title: string, source: string, settings: Appearance, seasons: SeasonImage[]) {
  const [logo, brand] = await Promise.all([artwork(siteLogo), brandFont()]);
  const active = seasons.filter(s => s.label !== 'Спецвыпуски' || s.cells.some(c => c.score != null));
  const columns = active.length ? active : seasons;
  const rows = [...new Set(columns.flatMap(s => s.cells.map(c => c.number)))].sort((a,b) => a-b);
  const rowIndex = new Map(rows.map((n,i) => [n,i]));
  const compact = settings.compact;
  const margin = 26, axis = 48, gap = compact ? 4 : 6;
  const h = compact ? 34 : 46;
  const pitch = Math.max(compact ? 90 : 124, Math.ceil(340 / Math.max(columns.length, 1)));
  const w = pitch - gap;
  const width = margin*2 + axis + columns.length*pitch - gap;
  const inner = width - margin*2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Wrap long titles before sizing the canvas. Keep the chart flush with the header.
  const size = width < 500 ? 28 : 34;
  ctx.font = '700 '+size+'px Arial';
  const lines: string[] = [];
  for (const word of title.trim().split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && ctx.measureText(lines[last]+' '+word).width <= inner) lines[last] += ' '+word;
    else lines.push(word);
  }
  const top = margin + lines.length*(size+5) + 52;
  const bottom = top + rows.length*(h+gap) - gap;
  const height = bottom + 78;
  const scale = Math.min(2, 8192 / Math.max(width,height), Math.sqrt(12e6 / (width*height)));
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  ctx.scale(scale,scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0,0,width,height);
  ctx.textBaseline = 'middle';

  const text = (value:string, x:number, y:number, px:number, color:string, weight=600,
                align:CanvasTextAlign='center', max=inner, font='Arial') => {
    ctx.textAlign = align;
    ctx.font = weight+' '+px+'px "'+font+'", Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value,x,y,max);
  };
  lines.forEach((line,i) => text(line, margin, margin+size/2+i*(size+5), size, '#fafafa', 700, 'left'));
  const labelColor = themes[settings.theme].accent;
  const axisX = margin + (axis-gap)/2;
  text('№',axisX,top-22,15,'#808087');
  rows.forEach((n,i) => text(String(n),axisX,top+i*(h+gap)+h/2+1,16,'#99999f',500,'center',axis-gap));

  columns.forEach((season,i) => {
    const x = margin+axis+i*pitch;
    const center = x+w/2;
    text(season.label === 'Спецвыпуски' ? 'Спец.' : season.label,center,top-22,16,labelColor,600,'center',w);
    for (const {number,score} of season.cells) {
      const y = top+rowIndex.get(number)!*(h+gap);
      const perfect = score === 10;
      const band = score == null ? null : shade(score);
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,compact ? 6 : 8);
      ctx.fillStyle = !band ? '#0e0e10' : settings.tinted ? band.fill : '#151518';
      ctx.fill();
      if (band && (perfect || !settings.tinted)) {
        ctx.strokeStyle = perfect ? bands[0].color : band.color+'88';
        ctx.lineWidth = perfect ? 1.6 : 1;
        ctx.stroke();
      }
      text(score == null ? '–' : scoreText(score),center,y+h/2+1,compact?20:25,
        score == null ? '#515159' : perfect ? bands[0].color : '#fff',700);
    }
  });
  const footerY = bottom+39;
  text(source,margin,footerY,15,'#99999f',500,'left',inner-180);
  const brandWidth = 132;
  const brandX = width-margin-brandWidth;
  if (logo) ctx.drawImage(logo,brandX-26,footerY-12,22,24);
  text('ReverseX',brandX,footerY+1,21,'#f4f4f6',700,'left',brandWidth,brand);
  return canvas;
}

export async function downloadChart(...args: Parameters<typeof renderChart>) {
  const [title]=args;
  const canvas=await renderChart(...args);
  const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('PNG unavailable');
  const url = URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url; link.download=title.replace(/[<>:"/\\|?*]/g,'')+' — оценки серий.png';
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
