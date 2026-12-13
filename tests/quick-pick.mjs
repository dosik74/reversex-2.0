import assert from 'node:assert/strict';
import {savedTitles,collectLibrary} from '../src/utils/quickPickIndex.ts';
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
console.log('Quick Pick: pagination, type collisions, imports, anime, remakes passed');
