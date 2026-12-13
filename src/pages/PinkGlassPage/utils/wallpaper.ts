const formats: Record<string,string> = {
  mp4:'video/mp4', webm:'video/webm', m4v:'video/mp4', mov:'video/quicktime',
  gif:'image/gif', webp:'image/webp', apng:'image/apng', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg'
};
const limit = 256 * 1024 * 1024;
const ext = (path:string) => path.split('.').pop()!.toLowerCase();

export async function extractWallpaper(file: File, ru: boolean) {
  if (ext(file.name) !== 'zip') return file;
  if (file.size > limit) throw Error(ru ? 'Архив больше 256 МБ' : 'Archive exceeds 256 MB');
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const candidates: {name:string; score:number; size:number}[] = [];
  // First pass reads the directory only. Never extract scripts, shaders or scene packages.
  const read = (name?:string) => new Promise<Uint8Array | undefined>((resolve,reject) => {
    let selected = false;
    unzip(bytes, { filter(entry) {
      if (name) {
        if (selected || entry.name !== name || entry.originalSize > limit) return false;
        selected = true;
        return true;
      }
      const type = formats[ext(entry.name)];
      if (typeof type !== 'string' || !entry.originalSize || entry.originalSize > limit ||
          /(^|\/)(__MACOSX|\.)/i.test(entry.name)) return false;
      const score = type.startsWith('video/') ? 4 :
        /(^|\/)preview\.(gif|webp|apng)$/i.test(entry.name) ? 3 :
        /gif|webp|apng/.test(type) ? 2 : 1;
      candidates.push({name:entry.name,score,size:entry.originalSize});
      return false;
    }}, (error,data) => {
      if (error) reject(Error(ru ? 'Не удалось распаковать ZIP' : 'Could not read ZIP'));
      else resolve(name ? data[name] : undefined);
    });
  });
  await read();
  const best = candidates.sort((a,b)=>b.score-a.score || b.size-a.size)[0];
  if (!best) throw Error(ru ? 'В ZIP нет видео или изображения до 256 МБ. Для scene.pkg нужен preview.gif.' : 'No supported media up to 256 MB. Include preview.gif for scene.pkg.');
  const data = await read(best.name);
  if (!data?.length) throw Error(ru ? 'Пустой файл' : 'Empty file');
  return new File([data.buffer as ArrayBuffer],best.name.split('/').pop()!,{type:formats[ext(best.name)]});
}

export const streamType = "application/x-motionbg";
export function streamUrl(id:string) {
  if (!/^\d{1,7}$/.test(id)) throw Error("Invalid wallpaper ID");
  return "https://motionbgs.com/dl/4k/"+id+"/";
}

export async function validateWallpaper(file:File, ru:boolean, requireQhd=false) {
  const remote = file.type === streamType;
  const url = remote ? streamUrl(await file.text()) : URL.createObjectURL(file);
  const media = document.createElement(file.type.startsWith('image/') ? 'img' : 'video');
  try {
    await new Promise<void>((resolve,reject)=>{
      const fail = () => reject(Error(ru ? 'Формат не воспроизводится в браузере' : 'Unsupported media format'));
      const timer = window.setTimeout(fail,15000);
      media.onerror = () => { clearTimeout(timer); fail(); };
      const ready = () => {
        clearTimeout(timer);
        if (media instanceof HTMLVideoElement && !media.videoWidth) fail();
        else if (requireQhd && (!(media instanceof HTMLVideoElement) || media.videoWidth < 2560 || media.videoHeight < 1440))
          reject(Error(ru ? 'Разрешение ниже 2560×1440. Фон не изменён.' : 'Below 2560×1440. Wallpaper unchanged.'));
        else resolve();
      };
      if (media instanceof HTMLVideoElement) media.onloadeddata = ready;
      else media.onload = ready;
      media.src = url;
    });
  } finally {
    media.removeAttribute('src');
    if (!remote) URL.revokeObjectURL(url);
  }
}
