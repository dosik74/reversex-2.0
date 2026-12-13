import { siteLogo } from '../brand';

export const themes = {
  plum: { label: 'Слива', background: '#191520', accent: '#c5a1ef' },
  ocean: { label: 'Океан', background: '#101c23', accent: '#74cfd8' },
  graphite: { label: 'Графит', background: '#181a1e', accent: '#c5cbd6' },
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
  { min: 10, color: '#ffda76', label: 'Masterpiece', range: '10.0' },
  { min: 9.7, color: '#60d6ff', label: 'Absolute Cinema', range: '9.7–9.9' },
  { min: 9, color: '#168561', label: 'Отлично', range: '9.0–9.6' },
  { min: 8, color: '#50e1a1', label: 'Очень хорошо', range: '8.0–8.9' },
  { min: 7, color: '#c6df73', label: 'Хорошо', range: '7.0–7.9' },
  { min: 6, color: '#ffab68', label: 'Средне', range: '6.0–6.9' },
  { min: 4, color: '#ff7e86', label: 'Слабо', range: '4.0–5.9' },
  { min: 0, color: '#bb98ec', label: 'Плохо', range: '< 4.0' },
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

export async function renderChart(title: string, source: string, settings: Appearance, seasons: SeasonImage[], poster?: string) {
  const [cover, logo, brand] = await Promise.all([artwork(poster), artwork(siteLogo), brandFont()]);
  const palette = themes[settings.theme];
  const scores = (season: SeasonImage) => season.cells.flatMap(c => c.score == null ? [] : [c.score]);
  const values = seasons.flatMap(scores);
  const mean = (vs: number[]) => vs.length ? scoreText(vs.reduce((a,b) => a+b,0)/vs.length) : '—';
  // Keep unrated specials out of the matrix when they only add empty rows.
  const ratedColumns = seasons.filter(s => s.label !== 'Спецвыпуски' || scores(s).length);
  const columns = ratedColumns.length ? ratedColumns : seasons;
  const rows = [...new Set(columns.flatMap(s => s.cells.map(c => c.number)))].sort((a,b) => a-b);
  const margin = 36, axis = 60, gap = settings.compact ? 6 : 9;
  const h = settings.compact ? 39 : 54;
  const width = Math.max(840, 2*margin + axis + columns.length * ((settings.compact ? 108 : 144) + gap));
  const inner = width - margin*2;
  const pitch = (inner - axis) / Math.max(1, columns.length);
  const w = pitch - gap;
  const top = 390;
  const bottom = top + rows.length*(h+gap);
  const height = bottom + (columns.length < seasons.length ? 98 : 66);
  const canvas = document.createElement('canvas');
  const scale = Math.min(2, 8192 / Math.max(width,height), Math.sqrt(12e6 / (width*height)));
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';
  const text = (s:string,x:number,y:number,size:number,color='#fff',weight=600,align:CanvasTextAlign='left',max=width,font='Arial') => {
    ctx.fillStyle=color;
    ctx.font=weight+' '+size+'px "'+font+'", "Segoe UI", sans-serif';
    ctx.textAlign=align;
    ctx.fillText(s,x,y,max);
  };
  const box = (x:number,y:number,bw:number,bh:number,r:number,fill:string|CanvasGradient,edge?:string) => {
    ctx.beginPath(); ctx.roundRect(x,y,bw,bh,r);
    ctx.fillStyle=fill; ctx.fill();
    if (edge) {ctx.strokeStyle=edge; ctx.stroke();}
  };
  const gradient = (x:number,y:number,dx:number,dy:number,...colors:string[]) => {
    const g=ctx.createLinearGradient(x,y,x+dx,y+dy);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  };
  const muted='#bdc5d4', gold=bands[0].color;
  ctx.fillStyle=palette.background;
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle=gradient(0,220,0,480,palette.background,'#ffffff08','#08091277');
  ctx.fillRect(0,0,width,height);
  if (cover) {
    ctx.save();
    ctx.beginPath(); ctx.rect(width-470,0,470,220); ctx.clip();
    ctx.globalAlpha=.38;
    ctx.drawImage(cover,width-470,-100,470,705);
    ctx.globalAlpha=1;
    ctx.fillStyle=gradient(width-470,0,430,0,palette.background,palette.background+'00');
    ctx.fillRect(width-470,0,470,220);
    ctx.fillStyle=gradient(0,60,0,160,palette.background+'00',palette.background);
    ctx.fillRect(width-470,0,470,220);
    ctx.restore();
    ctx.save();
    const x=width-margin-112;
    ctx.shadowColor='#0009'; ctx.shadowBlur=14*scale; ctx.shadowOffsetY=6*scale;
    box(x,25,112,168,12,'#101015');
    ctx.shadowColor='transparent'; ctx.clip();
    ctx.drawImage(cover,x,25,112,168);
    box(x,25,112,168,12,'transparent','#ffffff88');
    ctx.restore();
  }
  if (logo) ctx.drawImage(logo,margin,30,32,35);
  text('ReverseX',margin+(logo?41:0),50,28,'#fff',700,'left',245,brand);
  const titleWidth=inner-(cover?145:0);
  ctx.font='bold 46px Arial';
  const words=title.trim().split(/\s+/);
  let split=words.length;
  if (ctx.measureText(title).width>titleWidth && words.length>1) {
    split=1;
    while(split<words.length-1 && ctx.measureText(words.slice(0,split+1).join(' ')).width<titleWidth) split++;
  }
  const two=split<words.length;
  text(words.slice(0,split).join(' '),margin,two?97:113,two?36:46,'#fff',700,'left',titleWidth);
  if(two) text(words.slice(split).join(' '),margin,136,36,'#fff',700,'left',titleWidth);
  text('Оценки серий  /  '+source+'     ·     Оценено: '+values.length+'     ·     Средняя: '+mean(values),margin,177,18,muted,500,'left',titleWidth);
  box(margin,216,inner,114,16,'#ffffff08','#ffffff19');
  bands.forEach((b,i)=>{
    const x=margin+18+(i%4)*(inner-24)/4, y=240+Math.floor(i/4)*49;
    ctx.save(); ctx.translate(x+6,y);
    if(i===0) ctx.rotate(Math.PI/4);
    box(-6,-6,12,12,i===0?2:6,b.color,'#ffffff33'); ctx.restore();
    text(b.label,x+20,y,14,i===0?gold:'#edf0f5',600,'left',150);
    text(b.range,x+20,y+18,13,muted,500);
  });
  text('Серия',margin+axis/2-5,363,15,muted,500,'center');
  rows.forEach((n,i)=>text(String(n),margin+axis/2-5,top+i*(h+gap)+h/2+1,18,muted,600,'center',axis-10));
  const rowIndex=new Map(rows.map((n,i)=>[n,i]));
  const cell = (x:number,y:number,score:number|null) => {
    const mid=x+w/2, cy=y+h/2;
    const r=settings.compact?9:13;
    if(score==null) {
      box(x,y,w,h,r,'#ffffff07','#ffffff11');
      text('—',mid,cy,18,'#737989',500,'center'); return;
    }
    const band=shade(score), perfect=score===10, tint=settings.tinted;
    const color=band.color;
    const fill=perfect && tint ? gradient(x,y,w,h,'#eda644','#fff3ad','#ffd565','#f3ae38') : tint ? color : '#22252e';
    if(perfect) {
      ctx.save(); ctx.shadowColor='#ffbd4288'; ctx.shadowBlur=12*scale;
      box(x,y,w,h,r,gold); ctx.restore();
    }
    box(x,y+3,w,h,r,'#0008');
    box(x,y,w,h,r,fill);
    box(x,y,w,h,r,gradient(x,y,0,h,'#ffffff32','#ffffff00','#04072125'),perfect?'#fff0b3':tint?'#ffffff32':color+'50');
    box(x+r,y+1,w-r*2,1,0,'#ffffff44');
    const ink=!tint ? (band.min===9?'#37c890':color) : perfect?'#462604':band.min===9?'#ffffff':'#071e26';
    text(scoreText(score),mid,cy+1,settings.compact?23:30,ink,700,'center');
    if(perfect) {
      const dx=mid-(settings.compact?37:46);
      ctx.beginPath(); ctx.moveTo(dx,cy-8); ctx.lineTo(dx+5,cy);
      ctx.lineTo(dx,cy+8); ctx.lineTo(dx-5,cy); ctx.closePath();
      ctx.fillStyle=ink; ctx.fill();
    }
  };
  columns.forEach((s,i)=>{
    const x=margin+axis+i*pitch;
    text(s.label,x+w/2,363,18,'#eef2f8',600,'center',w-4);
    s.cells.forEach(c=>cell(x,top+rowIndex.get(c.number)!*(h+gap),c.score));
    text(mean(scores(s)),x+w/2,bottom+23,21,palette.accent,700,'center');
  });
  text('Сред.',margin+axis/2-5,bottom+23,15,muted,500,'center');
  if(columns.length<seasons.length) text('Спецвыпуски без оценок скрыты',margin,bottom+65,15,muted,400);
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
