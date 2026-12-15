import assert from 'node:assert/strict';
import {savedTitles,collectLibrary,localPlayback} from '../src/utils/quickPickIndex.ts';
const data = Array.from({length:1351},(_,i)=>({id:String(i+1),contentType:'movie',contentId:String(i+1),title:'Фильм '+i}));
const all=await collectLibrary(async cursor=>data.slice(Number(cursor||0),Number(cursor||0)+500),500);
assert.equal(all.length,1351);
const saved=savedTitles([...all,
  {contentType:'anime',contentId:'789',title:'Тетрадь смерти',releaseYear:'2006'},
  {contentType:'movie',contentId:'imp-dune',title:'Дюна: Часть вторая',releaseYear:'2024'},
  {contentType:'series',contentId:'imp-show',title:'Breaking Bad'}
]);
const card={kind:'movie',id:'1351',title:'Другой',year:'2001'};
assert(saved(card));
assert(!saved({...card,kind:'series'}));
assert(saved({...card,kind:'series',id:'789',animation:true}));
assert(saved({...card,kind:'series',title:'Тетрадь смерти',year:'2006'}));
assert(saved({...card,id:'2000',title:'Дюна — часть вторая',year:'2024'}));
assert(!saved({...card,id:'2000',title:'Дюна — часть вторая',year:'1984'}));
assert(saved({...card,kind:'series',original:'Breaking Bad'}));
// A server cap smaller than the client limit must not stop the scan.
const capped=await collectLibrary(async (after,limit)=>{
  const start=Number(after||0);
  return {rows:data.slice(start,start+Math.min(limit,100)),count:after?null:data.length};
},500);
assert.deepEqual(capped,data);
await assert.rejects(collectLibrary(async ()=>[{id:'1'}],500),/cursor/);
await assert.rejects(collectLibrary(async after=>{
  if(after) throw Error('page failed');
  return [{id:'1'}];
},500),/page failed/);

const statuses=['favorite','planned','watching','postponed','watched','dropped'];
const library=savedTitles([
  ...statuses.map((status,i)=>({status,contentType:'series',contentId:'tmdb:tv:00'+(i+1)})),
  {contentType:'series',contentId:'imp-1',title:'Другая локализация',notes:'Заметка\nOrig: Dark (Season 2)',releaseYear:'2017'},
  {contentType:'movie',contentId:'imp-2',title:'Ёлки (2010)'},
  {contentType:'movie',contentId:'11',title:'Дюна'},
  {contentType:'game',contentId:'12',title:'Другой',releaseYear:'2001'},
]);
statuses.forEach((status,i)=>assert(library({...card,kind:'series',id:String(i+1)}),status));
assert(library({...card,kind:'series',original:'Dark',year:'2017'}));
assert(library({...card,title:'Елки',year:'2010'}));
assert(!library({...card,title:'Елки',year:'2011'}));
assert(!library({...card,id:'12'}));
assert(!library({...card,title:'Дюна',year:'1984'}));

const progress={
  'rx-playback-progress:me':JSON.stringify({
    episode:{kind:'tv',tmdbId:27,seconds:21},done:{kind:'movie',tmdbId:28,seconds:0,finished:true},
    opened:{kind:'movie',tmdbId:29,seconds:0}
  }),
  'rx-playback-progress:guest':JSON.stringify({other:{kind:'movie',tmdbId:30,seconds:42}}),
  'rx-playback-progress:invalid':'{'
};
Object.defineProperty(globalThis,'localStorage',{value:{getItem:key=>progress[key]}});
const played=savedTitles(localPlayback('me'));
assert(played({...card,kind:'series',id:'27'}));
assert(!played({...card,id:'27'}));
assert(played({...card,id:'28'}));
assert(!played({...card,id:'29'}));
assert(!played({...card,id:'30'}));
assert(savedTitles(localPlayback(null))({...card,id:'30'}));
assert.deepEqual(localPlayback('invalid'),[]);
console.log('Quick Pick passed: complete scan, statuses, imports, anime, remakes, account-specific playback');
