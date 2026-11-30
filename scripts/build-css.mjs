import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = readFileSync(resolve(root, 'src/styles/base.css'), 'utf8').trimEnd();
const layer = readFileSync(resolve(root, 'src/styles/layer.css'), 'utf8').trimEnd();

const banner = '/* style.css — СГЕНЕРИРОВАННЫЙ ФАЙЛ. Правки: src/styles/layer.css → node scripts/build-css.mjs */\n';
const out = banner + base + '\n\n' + layer + '\n';
writeFileSync(resolve(root, 'style.css'), out, 'utf8');
console.log('style.css written:', out.length, 'bytes');
