// Быстрые статические проверки: новый npm test не требует браузера для этой части.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers/cdp.mjs';

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });

test('role=button заменён нативными кнопками в разметке и оверлее', () => {
  const html = read('index.html');
  assert.equal(/\brole\s*=\s*["']button["']/i.test(html), false, 'в index.html остался role=button');
  const avatarButton = html.match(/<button\b[^>]*class="avatar-button"[^>]*>/i);
  assert.ok(avatarButton, 'нет button.avatar-button');
  assert.match(avatarButton[0], /type="button"/i);
  assert.match(html.slice(html.indexOf('class="avatar-button"'), html.indexOf('</button>', html.indexOf('class="avatar-button"'))), /<picture>/);
  const avatarImg = html.match(/<img\b[^>]*class="avatar-image"[^>]*>/i);
  assert.ok(avatarImg, 'нет img.avatar-image');
  assert.equal(/\brole=/.test(avatarImg[0]), false, 'у img остался role');
  assert.equal(/\btabindex=/.test(avatarImg[0]), false, 'у img остался tabindex');
  const ov = read('src/bugs/overlay.js');
  assert.equal(ov.includes("setAttribute('role', 'button')"), false, 'в overlay.js остался div role=button');
  for (const cls of ['bug-note-help-btn', 'bug-note-tool--fold', 'bug-exit']) assert.ok(ov.includes(cls));
  assert.match(ov, /var helpBtnEl = document\.createElement\('button'\);/);
  assert.match(ov, /var foldBtnEl = document\.createElement\('button'\);/);
  assert.match(ov, /exitEl = document\.createElement\('button'\);/);
});

test('build-critical актуален и style.css совпадает со сборкой из src/styles', () => {
  const crit = run(['scripts/build-critical.mjs', '--check']);
  assert.equal(crit.status, 0, (crit.stdout || '') + (crit.stderr || ''));
  const dir = mkdtempSync(path.join(tmpdir(), 'cv-style-check-'));
  try {
    const out = path.join(dir, 'style.css');
    const css = run(['scripts/build-css.mjs', out]);
    assert.equal(css.status, 0, (css.stdout || '') + (css.stderr || ''));
    assert.equal(readFileSync(out, 'utf8'), read('style.css'), 'style.css не совпадает со сборкой src/styles');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('все runtime-скрипты сайта синтаксически валидны', () => {
  const files = ['script.js'];
  for (const dir of ['assets', 'src']) {
    const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) files.push(path.relative(ROOT, p)); } };
    walk(path.join(ROOT, dir));
  }
  for (const f of files) { const r = run(['--check', f]); assert.equal(r.status, 0, f + ': ' + r.stderr.slice(0, 500)); }
});

test('RU/EN словари совпадают по ключам, включая подписи кнопок игры', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read('assets/translations.js'), sandbox, { filename: 'translations.js' });
  const i18n = sandbox.window.__I18N__;
  assert.ok(i18n && i18n.ru && i18n.en);
  const flat = (o, prefix = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? flat(v, prefix + k + '.') : [prefix + k]);
  assert.deepEqual(flat(i18n.ru).sort(), flat(i18n.en).sort());
  for (const k of ['bugs.journal.help', 'bugs.journal.fold', 'bugs.exitLabel', 'a11y.avatar_open']) assert.ok(flat(i18n.ru).includes(k), k);
});

test('масштабируемый .bug центрируется на своей физической точке (transform-origin 0 0)', () => {
  const css = read('src/bugs/bugs.css');
  assert.match(css, /\.bug\s*\{[^}]*transform-origin:\s*0 0\s*;/);
});
