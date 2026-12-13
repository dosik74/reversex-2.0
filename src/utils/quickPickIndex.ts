type Saved = {contentType:string;contentId:string;title:string;releaseYear?:string|null};
type Title = {kind:string;id:string;title:string;year:string;original?:string;animation?:boolean};

const normalize = (name:string) => name.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');

export function savedTitles(rows:Saved[]) {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const row of rows) {
    const kind = row.contentType==='tv'?'series':row.contentType;
    if (!['movie','series','anime'].includes(kind)) continue;
    const id=String(row.contentId);
    ids.add(kind+':'+id);
    // Imported titles can have a local imp-… key instead of a TMDB id.
    const name=normalize(row.title);
    const year=row.releaseYear?.slice(0,4) || '';
    if(name && (year || id.startsWith('imp-') || kind==='anime'))
      names.add(kind+':'+name+':'+year);
  }
  return (card:Title)=>{
    if(ids.has(card.kind+':'+card.id)) return true;
    if(card.animation && ids.has('anime:'+card.id)) return true;
    for(const title of [card.title,card.original]){
      if(!title) continue;
      const name=normalize(title);
      for(const type of [card.kind,'anime']){
        const prefix=type+':'+name+':';
        if(names.has(prefix+card.year)||names.has(prefix)) return true;
      }
    }
    return false;
  };
}

export async function collectLibrary<T extends {id:string}>(page:(after:string|undefined)=>Promise<T[]>,size:number) {
  const rows:T[]=[];
  let cursor:string|undefined;
  for(;;){
    const batch=await page(cursor);
    rows.push(...batch);
    if(batch.length<size) return rows;
    cursor=batch[batch.length-1].id;
  }
}
