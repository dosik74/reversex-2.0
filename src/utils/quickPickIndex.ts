type Saved = {
  contentType: string;
  contentId: string;
  title?: string;
  releaseYear?: string | null;
  notes?: string | null;
  genre?: string | null;
};
type Title = {kind:string;id:string;title:string;year:string;original?:string;animation?:boolean;anime?:boolean};

const normalize = (name:string) => name.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');
const kindOf = (type:string) => type === 'tv' ? 'series' : type;
const yearOf = (value?:string|null) => String(value || '').match(/(?:19|20)\d{2}/)?.[0] || '';
const idOf = (value:string) => String(value).trim().replace(/^(?:tmdb[:/-])?(?:movie|tv|series)[:/-](?=\d+$)|^tmdb[:/-](?=\d+$)/i,'').replace(/^0+(?=\d+$)/,'');

export function savedTitles(rows:Saved[]) {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const row of rows) {
    const kind = kindOf(row.contentType);
    if (!['movie','series','anime'].includes(kind)) continue;
    const id = idOf(row.contentId);
    if (id) ids.add(kind+':'+id);
    // Imports can lack a TMDB id and keep the original title in an Orig: line.
    const imported = !/^\d+$/.test(id);
    const anime = kind === 'anime' || /(?:^|[,;|/])\s*(?:аниме|anime)\s*(?:$|[,;|/])/i.test(row.genre || '');
    const titles = [row.title, row.notes?.match(/^Orig:[ \t]*(.+)$/im)?.[1]];
    for (const title of titles) {
      if (!title) continue;
      const suffix = title.match(/\s*[([]((?:19|20)\d{2})[)\]]\s*$/);
      const year = yearOf(row.releaseYear) || suffix?.[1] || '';
      const base = suffix ? title.slice(0,suffix.index) : title;
      const variants = [base];
      if (imported && (kind === 'series' || anime)) {
        variants.push(base.replace(/\s*[([]?(?:сезон|season)\s*\d+[)\]]?\s*$/i,''));
      }
      for (const variant of variants) {
        const name = normalize(variant);
        if (!name || (!year && !imported && !anime)) continue;
        names.add(kind+':'+name+':'+year);
        if (anime) names.add('anime:'+name+':'+year);
      }
    }
  }
  return (card:Title)=>{
    const kind = kindOf(card.kind);
    const id = idOf(card.id);
    if(ids.has(kind+':'+id)) return true;
    if((card.animation || card.anime) && ids.has('anime:'+id)) return true;
    for(const title of [card.title,card.original]){
      if(!title) continue;
      const name=normalize(title);
      for(const type of [kind,'anime']){
        const prefix=type+':'+name+':';
        if(names.has(prefix+yearOf(card.year))||names.has(prefix)) return true;
      }
    }
    return false;
  };
}

export function localPlayback(userId:string|null):Saved[] {
  try {
    const key = 'rx-playback-progress:'+(userId || 'guest');
    const entries:Record<string,{kind:string;tmdbId:number;seconds:number;finished?:boolean}> = JSON.parse(localStorage.getItem(key) || '{}');
    return Object.values(entries).filter(p=>p?.tmdbId>0 && (p.finished || p.seconds>0))
      .map(p=>({contentType:p.kind,contentId:String(p.tmdbId)}));
  } catch { return []; }
}

// A Supabase response can be capped below the requested page size.
export async function collectLibrary<T extends {id:string}>(
  page:(after:string|undefined,limit:number)=>Promise<T[] | {rows:T[];count:number|null}>,
  size:number
) {
  const rows:T[]=[];
  let cursor:string|undefined;
  let total:number|null=null;
  for(;;){
    const result=await page(cursor,size);
    const batch=Array.isArray(result)?result:result.rows;
    if (!Array.isArray(result) && result.count !== null && !cursor) total=result.count;
    if (!batch.length) return rows;
    const last=batch[batch.length-1].id;
    if (!last || last===cursor) throw Error('Library cursor did not advance');
    rows.push(...batch);
    if (total !== null && rows.length>=total) return rows;
    cursor=last;
  }
}
