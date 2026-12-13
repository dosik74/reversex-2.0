import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const tags = ['minecraft','anime','nature','games','car','space','fantasy','tv','animal','superhero','cyberpunk','rain','japan','sunset','winter','forest','night','samurai','landscape','dragon','ocean','naruto','one-piece','solo-leveling','demon-slayer','bleach','attack-on-titan','star-wars','marvel','batman','genshin-impact','wuthering-waves','valorant','league-of-legends','bmw','porsche','mountain','cat','snow','minecraft','anime','games','nature','car','space','fantasy','tv','animal','superhero','cyberpunk','rain','japan','sunset','winter','forest','night','landscape','dragon','naruto','one-piece','solo-leveling','demon-slayer','bleach','star-wars','marvel','batman','genshin-impact','wuthering-waves','valorant','league-of-legends','bmw','porsche','mountain','cat','snow'];
const pages = new Map();
const cards = new Map();
for (const tag of tags) {
  const page = (pages.get(tag) || 0) + 1;
  pages.set(tag,page);
  const path = 'https://motionbgs.com/tag:' + tag + '/' + (page > 1 ? page+'/' : '');
  await pause(350);
  try {
    const result = await fetch(path,{signal:AbortSignal.timeout(10000)});
    if (!result.ok) { console.log(result.status, path); if (result.status === 429) break; continue; }
    const html = (await result.text()).split('class=tmb>')[1] || '';
    for (const block of html.split('</a>')) {
      if (!block.includes('class=frm> 4K ')) continue;
      const slug = block.match(/href=\/([a-z0-9-]+)>/)?.[1];
      const media = block.match(/src=\/i\/c\/364x205\/media\/(\d+)\/([\w.-]+\.jpg) /);
      const title = block.match(/class=ttl>([^<]+)/)?.[1].replaceAll('&amp;', '&').replaceAll('&#39;',"'");
      if (!slug || !title || !media) continue;
      const [,id,poster] = media;
      if (!cards.has(id)) cards.set(id,{id,slug,title,poster,tags:[]});
      cards.get(id).tags.push(tag);
    }
    console.log(tag,page,cards.size);
    if (cards.size>=1250) break;
  } catch (e) {console.warn(path,e.message);}
}
if (cards.size<1000) throw Error('Not enough results');
await writeFile('public/wallpapers-4k.json',JSON.stringify([...cards.values()]));
