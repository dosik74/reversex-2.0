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
  { min: 10, color: '#c4a3ff', fill: '#923bea', label: 'Masterpiece', range: '10.0' },
  { min: 9.7, color: '#60d6ff', fill: '#12688d', label: 'Absolute Cinema', range: '9.7–9.9' },
  { min: 9, color: '#24976a', fill: '#075539', label: 'Отлично', range: '9.0–9.6' },
  { min: 8, color: '#50e1a1', fill: '#237d5b', label: 'Очень хорошо', range: '8.0–8.9' },
  { min: 7, color: '#c6df73', fill: '#65662b', label: 'Хорошо', range: '7.0–7.9' },
  { min: 6, color: '#ffab68', fill: '#8d4d22', label: 'Средне', range: '6.0–6.9' },
  { min: 4, color: '#ff7e86', fill: '#913a42', label: 'Слабо', range: '4.0–5.9' },
  { min: 0, color: '#bb98ec', fill: '#654178', label: 'Плохо', range: '< 4.0' },
];

export function seasonAverage(cells: SeasonImage['cells']) {
  const scores = cells.flatMap(c => c.score == null ? [] : [c.score]);
  if (!scores.length) return '–';
  const sum = scores.reduce((total, n) => total + Math.round(n * 10), 0);
  const hundredths = Math.round(sum * 10 / scores.length);
  return scores.every(n => n === 10) ? '10.00' : (Math.min(hundredths, 999) / 100).toFixed(2);
}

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

async function chartPoster(src?: string) {
  if (!src) return null;
  const large = src.replace('/t/p/w342/', '/t/p/w780/');
  const image = await artwork(large);
  if (image || large === src) return image;
  return artwork(src);
}

async function brandFont() {
  try {
    const face = new FontFace('ChartBrand', 'url(/fonts/benzin-bold.woff2)');
    document.fonts.add(await face.load());
    return 'ChartBrand';
  } catch { return 'Arial'; }
}

export async function renderChart(title: string, source: string, settings: Appearance, seasons: SeasonImage[], poster?: string) {
  const [logo, brand, cover] = await Promise.all([
    artwork(siteLogo), brandFont(),
    chartPoster(poster),
    document.fonts.load('600 26px "Chart Digits"', '0123456789.').catch(() => []),
    document.fonts.load('800 42px "Manrope Variable"', title).catch(() => []),
    document.fonts.load('600 16px "Manrope Variable"', 'Сезон Спец. № ' + source).catch(() => []),
  ]);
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

  const size = Math.max(28, Math.min(44, width * .053));
  const titleWidth = cover ? inner * .51 : inner;
  ctx.font = '800 '+size+'px "Manrope Variable", Arial, sans-serif';
  const lines: string[] = [];
  for (const word of title.trim().split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && ctx.measureText(lines[last]+' '+word).width <= titleWidth) lines[last] += ' '+word;
    else lines.push(word);
  }
  const leading = size * 1.12;
  const hero = Math.ceil(Math.max(cover ? Math.min(255,width*.32) : 0, lines.length*leading + 2*margin));
  const top = hero + 42;
  const bottom = top + rows.length*(h+gap) - gap;
  const avgY = bottom + (compact ? 31 : 39);
  const height = avgY + 80;
  const scale = Math.min(2, 8192 / Math.max(width,height), Math.sqrt(12e6 / (width*height)));
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  ctx.scale(scale,scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0,0,width,height);
  ctx.textBaseline = 'middle';

  if (cover) {
    // Crop the middle of the poster and feather both edges into the black canvas.
    const span = Math.min(width*.57, hero*2);
    const x = width-span;
    const end = hero+38;
    const zoom = Math.max(span/cover.width, end/cover.height);
    const cropH = end/zoom;
    const cropW = span/zoom;
    ctx.drawImage(cover,(cover.width-cropW)/2,(cover.height-cropH)*.5,cropW,cropH,x,0,span,end);
    const shadeX = ctx.createLinearGradient(x,0,width,0);
    shadeX.addColorStop(0,'#000');
    shadeX.addColorStop(.08,'rgba(0,0,0,.88)');
    shadeX.addColorStop(.28,'rgba(0,0,0,.12)');
    shadeX.addColorStop(1,'rgba(0,0,0,.26)');
    ctx.fillStyle=shadeX;
    ctx.fillRect(x,0,span,end);
    const shadeY=ctx.createLinearGradient(0,0,0,end);
    shadeY.addColorStop(0,'rgba(0,0,0,.25)');
    shadeY.addColorStop(.5,'rgba(0,0,0,0)');
    shadeY.addColorStop(.92,'rgba(0,0,0,.98)');
    shadeY.addColorStop(1,'#000');
    ctx.fillStyle=shadeY;
    ctx.fillRect(x,0,span,end);
  }

  const text = (value:string, x:number, y:number, px:number, color:string, weight=600,
                align:CanvasTextAlign='center', max=inner, font='Manrope Variable') => {
    ctx.textAlign = align;
    ctx.font = weight+' '+px+'px "'+font+'", Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value,x,y,max);
  };
  const firstLine = (hero - (lines.length-1)*leading)/2;
  lines.forEach((line,i) => text(line, margin, firstLine+i*leading, size, '#fafafa', 800, 'left', titleWidth));
  const labelColor = themes[settings.theme].accent;
  const axisX = margin + (axis-gap)/2;
  text('№',axisX,top-22,15,'#808087');
  rows.forEach((n,i) => text(String(n),axisX,top+i*(h+gap)+h/2+1,15,'#99999f',600,'center',axis-gap,'Chart Digits'));

  ctx.fillStyle = '#29292f';
  ctx.fillRect(margin,bottom+(compact ? 9 : 13),inner,1);
  text('AVG',axisX,avgY,14,labelColor,800,'center',axis-gap);
  columns.forEach((season,i) => {
    const x = margin+axis+i*pitch;
    const center = x+w/2;
    text(season.label === 'Спецвыпуски' ? 'Спец.' : season.label,center,top-22,16,labelColor,600,'center',w);
    const average = seasonAverage(season.cells);
    text(average,center,avgY,compact?19:23,average === '–' ? '#515159' : '#eeeef4',600,'center',w,'Chart Digits');
    for (const {number,score} of season.cells) {
      const y = top+rowIndex.get(number)!*(h+gap);
      const perfect = score === 10;
      const band = score == null ? null : shade(score);
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,compact ? 6 : 8);
      ctx.fillStyle = !band ? '#0e0e10' : settings.tinted ? band.fill : '#151518';
      if (perfect) {
        const violet = ctx.createLinearGradient(x,y,x+w,y+h);
        violet.addColorStop(0,'#6530da');
        violet.addColorStop(.54,'#923bea');
        violet.addColorStop(1,'#bd3acb');
        ctx.fillStyle = violet;
      }
      ctx.fill();
      if (perfect) {
        // A four-point glint distinguishes a perfect score even in grayscale.
        ctx.save();
        ctx.translate(x+w-12,y+11);
        ctx.fillStyle='#fff';
        ctx.beginPath();
        ctx.moveTo(0,-6);
        for (let i=0;i<4;i++) {
          ctx.quadraticCurveTo(0,0,6,0);
          ctx.rotate(Math.PI/2);
        }
        ctx.fill();
        ctx.restore();
      }
      if (band && !perfect && !settings.tinted) {
        ctx.strokeStyle = band.color+'88';
        ctx.stroke();
      }
      text(score == null ? '–' : scoreText(score),center,y+h/2,compact?21:27,
        score == null ? '#515159' : '#fff',600,'center',w-8,'Chart Digits');
    }
  });
  const footerY = avgY+46;
  text(source,margin,footerY,15,'#99999f',600,'left',inner-180);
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
