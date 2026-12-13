import { writeFileSync } from 'node:fs';

const variant = process.argv[2];
if (variant !== 'classic' && variant !== 'gold') throw new Error('Choose classic or gold');
const path = variant === 'classic' ? '/logo.png' : '/logo-mark.png';
writeFileSync(new URL('../src/brand.ts', import.meta.url), 'export const siteLogo = "' + path + '";\n');
console.log('Site logo:', path);
