import assert from 'node:assert/strict';
import { emptyData, normalizeData } from '../src/components/studio/defaults.ts';
import { profileView } from '../src/components/studio/profileView.ts';

const template = emptyData();
const saved = normalizeData(emptyData());
const stats = saved.blocks.find(b => b.id === 'blk_stat_2');
const filters = saved.blocks.find(b => b.id === 'blk_filters');
stats.x += 2;
stats.y += 4;
filters.x += 2;
filters.y += 2;
saved.texts.blk_stat_2_val = '12';
const before = structuredClone(saved);
assert.equal(profileView(saved, template), 'poster');
assert.equal(profileView(saved, template, 'studio'), 'studio');
assert.deepEqual(saved, before);

for (const customize of [
  s => s.blocks[0].x += 50,
  s => s.blocks[1].hidden = true,
  s => s.blocks[1].bg.color = '#000',
  s => s.trash.push(s.blocks.pop()),
  s => s.pageBg.mode = 'image',
  s => s.texts.blk_bio_bio = 'Авторский текст',
  s => s.parts.blk_avatar = { icon: { hidden: true } },
  s => s.globalFont = 'Oswald',
]) {
  const custom = structuredClone(saved);
  customize(custom);
  assert.equal(profileView(custom, template), 'studio');
  assert.equal(profileView(custom, template, 'poster'), 'poster');
  assert.equal(profileView(custom.mobile, template.mobile), 'poster');
}
console.log('OK: legacy autosave, custom designs, device independence, explicit choices');
