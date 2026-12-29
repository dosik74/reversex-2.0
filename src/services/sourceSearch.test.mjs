import assert from 'node:assert/strict';
import test from 'node:test';
import { createSourceSearch, streamChoices, mbps } from './sourceSearch.ts';

const ru = { value: 'r', label: 'Russian' };
const en = { value: 'e', label: 'English' };
const hd = { value: 'h', label: '1080p' };
const sd = { value: 'l', label: '720p' };
const servers = ['a', 'b', 'c'].map(value => ({ value, label: value }));

test('continues past 1080p English and 720p Russian, waits for both acknowledgements', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const commands = [], matches = [];
  const search = createSourceSearch((...command) => commands.push(command), match => matches.push(match), () => assert.fail(), 10);
  search.update({ server: 'a', servers, audios: [en], audio: 'e', qualities: [hd], quality: 'h' });
  t.mock.timers.tick(11);
  search.update({ server: 'b', servers, audios: [ru], audio: 'r', qualities: [sd], quality: 'l' });
  t.mock.timers.tick(11);
  const last = { server: 'c', servers, audios: [ru, en], qualities: [hd, sd] };
  search.update({ ...last, audio: 'e', quality: 'l' });
  search.update({ ...last, audio: 'r', quality: 'l' });
  assert.deepEqual(commands, [['server','b'], ['server','c'], ['audio','r'], ['quality','h']]);
  assert.deepEqual(matches, []);
  search.update({ ...last, audio: 'r', quality: 'h' });
  assert.deepEqual(matches, [{ audio: 'Russian', quality: '1080p' }]);
  search.stop();
});

test('unresponsive player exhausts once, stopped search never calls back', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const make = () => createSourceSearch(() => assert.fail(), () => assert.fail(), () => calls++, 10);
  const first = make();
  make().stop();
  t.mock.timers.tick(20);
  first.failed();
  assert.equal(calls, 1);
});

test('only Russian audio, not subtitles or commentary; dub over voiceover', () => {
  const tracks = [
    {value:'a',label:'Многоголосый'}, {value:'b',label:'Дубляж 5.1',lang:'ru-RU'},
    {value:'c',label:'Russian subtitles'}, {value:'d',label:'RU комментарии'},
    {value:'e',label:'Дубляж',lang:'en'}, {value:'f',label:'Studio',lang:'rus'}
  ];
  assert.deepEqual(streamChoices({audios:tracks}).audio.map(t=>t.value), ['b','a','f']);
});

test('HD floor and declared bitrate, rejecting auto and failed streams', () => {
  const choices = streamChoices({qualities:[
    {value:'a',label:'1080p',bitrateBps:4999999}, {value:'b',label:'Full HD · 5,5 Мбит/с'},
    {value:'c',label:'1920x1080 · 8000 kbps'}, {value:'d',label:'4K',state:'failed'},
    {value:'e',label:'Auto (1080p)'}, {value:'f',label:'2160p',bitrateMbps:16}, sd, hd,
  ]});
  assert.deepEqual(choices.quality.map(q=>q.value),['f','c','b','h']);
  assert.deepEqual(choices.quality.map(mbps),[16,8,5.5,0]);
});

test('manual voice and quality changes survive player updates; no English or SD', () => {
  const commands = [], matches = [];
  const search = createSourceSearch((...cmd)=>commands.push(cmd),m=>matches.push(m),()=>assert.fail());
  const state = { audios:[ru,en,{value:'dub',label:'Дубляж'}],audio:'r',
    qualities:[sd,hd,{value:'4',label:'4K'}],quality:'h' };
  search.update(state);
  search.update({...state,audio:'dub'});
  search.choose('audio','e');
  search.choose('quality','l');
  search.choose('audio','r');
  search.update(state);
  search.choose('quality','4');
  search.update({...state,quality:'4'});
  assert.deepEqual(commands,[['audio','dub'],['audio','r'],['quality','4']]);
  assert.deepEqual(matches.at(-1),{audio:'Russian',quality:'4K'});
  search.stop();
});

test('picks higher bitrate at the same resolution and waits for acknowledgment', () => {
  const commands = [], matches = [];
  const search = createSourceSearch((...cmd)=>commands.push(cmd),m=>matches.push(m),()=>assert.fail());
  const state = { audios:[ru], audio:'r', quality:'h', qualities:[hd,{...hd,value:'high',bitrateMbps:9}] };
  search.update(state);
  assert.deepEqual(commands,[['quality','high']]);
  assert.equal(matches.length,0);
  search.update({...state,quality:'high'});
  assert.equal(matches.length,1);
  search.stop();
});

test('prefers a stereo dub over surround or a cinema recording', () => {
  const audio = [
    {value:'hall',label:'Дубляж · звук из зала'},
    {value:'surround',label:'Дубляж 5.1'},
    {value:'stereo',label:'Дубляж',channels:'2'},
  ];
  assert.deepEqual(streamChoices({audios:audio}).audio.map(a=>a.value),['stereo','surround','hall']);
});

test('skips confirmed SD within 750 ms, accepts delayed HD metadata', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const commands=[], results=[];
  const search=createSourceSearch((...args)=>commands.push(args),m=>results.push(m),()=>assert.fail());
  const state={servers,server:'a',audios:[ru],audio:'r',qualities:[sd],quality:'l'};
  search.update(state);
  t.mock.timers.tick(500);
  search.update(state);
  t.mock.timers.tick(250);
  assert.deepEqual(commands,[['server','b']]);
  search.update({...state,server:'b'});
  t.mock.timers.tick(400);
  search.update({...state,server:'b',qualities:[hd],quality:'h'});
  t.mock.timers.tick(6000);
  assert.equal(commands.length,1);
  assert.equal(results[0].quality,'1080p');
  search.stop();
});

test('deadline keeps whatever track the player already has instead of cycling on', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let exhaustedCalls = 0;
  const matches = [];
  const search = createSourceSearch(
    () => assert.fail('must not switch after the deadline'),
    (match) => matches.push(match),
    () => exhaustedCalls++,
    3500,
    100,
  );
  search.update({ server: 'a', servers, audios: [en], audio: 'e', qualities: [sd], quality: 'l' });
  t.mock.timers.tick(100);
  assert.deepEqual(matches, [{ audio: 'English', quality: '720p' }]);
  assert.equal(exhaustedCalls, 0);
  t.mock.timers.tick(60000);
  assert.equal(exhaustedCalls, 0);
  assert.equal(matches.length, 1);
  search.stop();
});

test('deadline with no player state exhausts exactly once', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let exhaustedCalls = 0;
  const search = createSourceSearch(
    () => assert.fail(),
    () => assert.fail(),
    () => exhaustedCalls++,
    3500,
    50,
  );
  t.mock.timers.tick(50);
  assert.equal(exhaustedCalls, 1);
  t.mock.timers.tick(60000);
  assert.equal(exhaustedCalls, 1);
  search.stop();
});

test('exhausted servers settle on already-loaded Russian track below 1080p', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let exhaustedCalls = 0;
  const matches = [];
  const search = createSourceSearch(
    () => assert.fail('no further server to switch to'),
    (match) => matches.push(match),
    () => exhaustedCalls++,
  );
  search.update({ server: 'a', servers: [servers[0]], audios: [ru], audio: 'r', qualities: [sd], quality: 'l' });
  t.mock.timers.tick(750);
  assert.deepEqual(matches, [{ audio: 'Russian', quality: '720p' }]);
  assert.equal(exhaustedCalls, 0);
  search.stop();
});

test('exhausted servers still fall back when only original audio was loaded', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let exhaustedCalls = 0;
  const matches = [];
  const search = createSourceSearch(
    () => assert.fail('no further server to switch to'),
    (match) => matches.push(match),
    () => exhaustedCalls++,
  );
  search.update({ server: 'a', servers: [servers[0]], audios: [en], audio: 'e', qualities: [hd], quality: 'h' });
  t.mock.timers.tick(750);
  assert.deepEqual(matches, []);
  assert.equal(exhaustedCalls, 1);
  search.stop();
});
