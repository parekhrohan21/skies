// Draws the widgets' weather pictures from the app's own icons. Run after changing weather/js/icons.js (macOS, uses sips).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { weatherIcon, iconName } from '../../weather/js/icons.js';
const out = new URL('../res/drawable-nodpi/', import.meta.url).pathname, tmp = mkdtempSync(join(tmpdir(), 'skies-')), done = new Set();
for (const day of [true, false]) for (const code of [0, 2, 3, 45, 51, 61, 65, 68, 73, 81, 95]) {
  const name = iconName(code, day); if (done.has(name)) continue; done.add(name);
  const svg = join(tmp, `${name}.svg`);
  writeFileSync(svg, weatherIcon(code, day).replace('<svg class="wx" viewBox="0 0 32 32"', '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 32 32"'));
  execFileSync('sips', ['-s', 'format', 'png', svg, '--out', join(out, `wx_${name}.png`)], { stdio: 'ignore' });
}
console.log([...done].join(' '));
