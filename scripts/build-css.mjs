import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Сборка style.css из слоёв src/styles (порядок = порядок каскада).
 *
 *   00-tokens      — :root-токены
 *   10-base        — reset, html/body, фокус, скроллбар, утилиты
 *   20-layout      — фоновая сцена, хедер, язык, навигация, сетка, заголовки, фонарик
 *   30-components  — glass, hero, секции, контакты, аватар-оверлей, reveal, reduced-motion
 *   40-deck        — десктопный дек/барабан и десктопные правила (min-width:1081px), короткие экраны
 *   effects.css    — СЛОТ ДЛЯ ЭФФЕКТОВ (designer, task-7): подключается после components/deck
 *                    и до mobile/overrides/lite/print; если файла ещё нет — тихо пропускается
 *   50-mobile      — мобильная версия (max-width:1080 / 768 / 420)
 *   60-overrides   — поздние глобальные доводки (сохранён исходный порядок каскада)
 *   70-lite        — html.perf-lite, ?fx=none, ?bg=baked, ?scroll=native
 *   80-print       — печать/PDF (последний слой)
 *
 * Запуск: node scripts/build-css.mjs             → style.css
 *         node scripts/build-css.mjs --check     → read-only сверка style.css (exit 1 при расхождении)
 *         node scripts/build-css.mjs <out.css>   → альтернативный путь (для стенда/проверок)
 * Руками style.css не править.
 */

// Windows-checkout с core.autocrlf=true отдаёт CRLF. Переводы строк — не контент:
// все источники и фактический файл для сравнения приводим к LF.
const toLF = (s) => s.replace(/\r\n?/g, '\n');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stylesDir = process.env.CSS_SRC_DIR ? resolve(process.env.CSS_SRC_DIR) : resolve(root, 'src/styles');
const MODULES = [
  '00-tokens.css',
  '10-base.css',
  '20-layout.css',
  '30-components.css',
  '40-deck.css',
  { file: 'effects.css', optional: true }, // слот designer (task-7)
  '50-mobile.css',
  '60-overrides.css',
  '70-lite.css',
  '80-print.css',
];

const args = process.argv.slice(2);
let check = false;
let outArg = null;
function usage() { console.log('Использование: node scripts/build-css.mjs [--check | <out.css>]'); }
function fail(message) { console.error('build-css: ' + message); usage(); process.exit(1); }
for (const arg of args) {
  if (arg === '--check') { if (check) fail('--check указан дважды'); check = true; }
  else if (arg === '--help' || arg === '-h') { usage(); process.exit(0); }
  else if (arg.startsWith('-')) fail('неизвестный аргумент: ' + arg);
  else if (outArg === null) outArg = arg;
  else fail('лишний аргумент: ' + arg);
}
if (check && outArg !== null) fail('--check не сочетается с путём выходного файла');
const outPath = outArg !== null ? resolve(process.cwd(), outArg) : resolve(root, 'style.css');

const parts = [];
const included = [];
for (const mod of MODULES) {
  const file = typeof mod === 'string' ? mod : mod.file;
  const optional = typeof mod === 'object' && mod.optional;
  const p = resolve(stylesDir, file);
  if (!existsSync(p)) {
    if (optional) { console.log('· ' + file + ': слота пока нет — пропущено'); continue; }
    throw new Error('Не найден модуль стилей: ' + p);
  }
  const css = toLF(readFileSync(p, 'utf8').replace(/^\uFEFF/, '')).trimEnd();
  if (!css.trim()) { if (optional) console.log('· ' + file + ': пустой слот — пропущено'); continue; }
  parts.push(css);
  included.push(file);
}

const banner = '/* style.css — СГЕНЕРИРОВАННЫЙ ФАЙЛ. Не править руками: правки — в src/styles/*.css, затем node scripts/build-css.mjs.\n' +
  '   Слои: ' + included.join(' → ') + ' */';
const out = banner + '\n\n' + parts.join('\n\n') + '\n';

if (check) {
  // Read-only: весь ожидаемый текст уже посчитан в памяти; на диск ничего не пишем.
  const target = resolve(root, 'style.css');
  const actual = existsSync(target) ? toLF(readFileSync(target, 'utf8')) : null;
  if (actual === out) {
    console.log('style.css: OK (актуален, ' + out.length + ' bytes)');
  } else {
    console.error('style.css: MISMATCH — не совпадает со сборкой из src/styles.');
    if (actual === null) console.error('  файл отсутствует: ' + target);
    else {
      const al = actual.split(/\r?\n/), el = out.split(/\n/);
      let i = 0; while (i < al.length && i < el.length && al[i] === el[i]) i++;
      console.error('  первое отличие: строка ' + (i + 1));
      console.error('  ожидалось: ' + JSON.stringify((el[i] || '').slice(0, 180)));
      console.error('  сейчас:   ' + JSON.stringify((al[i] || '').slice(0, 180)));
    }
    console.error('  Запустите: node scripts/build-css.mjs (или npm run build:css)');
    process.exitCode = 1;
  }
} else {
  writeFileSync(outPath, out, 'utf8');
  console.log('style.css written:', outPath, '|', out.length, 'bytes |', included.length, 'модулей');
}
