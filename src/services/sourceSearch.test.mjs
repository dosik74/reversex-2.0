import assert from 'node:assert/strict';
import test from 'node:test';
import { createSourceSearch } from './sourceSearch.ts';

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
