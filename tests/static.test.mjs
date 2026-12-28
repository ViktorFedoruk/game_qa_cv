// Быстрые статические проверки: новый npm test не требует браузера для этой части.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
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

test('слабый GPU-профиль без WebGL: авто по renderer, ?fx=low/?fx=full, лёгкий навбар', () => {
  const gpu = read('src/desktop/gpu-profile.js');
  assert.match(gpu, /var forceLow = hasFlag\('low'\);/);
  assert.match(gpu, /var forceFull = hasFlag\('full'\);/);
  assert.match(gpu, /var WEAK_RE = \/radeon\.\*\(\?:pro\\s\*\[45\]\\d\\d/);
  assert.match(gpu, /info\.weakGpu = true;[\s\S]*?info\.lowMode = 'weak-gpu';/);
  assert.match(gpu, /root\.classList\.add\('fx-low'\);/);
  assert.match(gpu, /window\.__fxLow = true;/);
  const html = read('index.html');
  assert.match(html, /<div class="deck-track" id="deckTrack">/);
  assert.match(html, /<script src="src\/desktop\/gpu-profile\.js" defer><\/script>/);
  assert.doesNotMatch(html, /webgl-fx\.js|id="fxCanvas"|id="fxLight"/);
  assert.equal(existsSync(path.join(ROOT, 'src/desktop/webgl-fx.js')), false);
  const script = read('script.js');
  assert.match(script, /var fxLow = root\.classList\.contains\("fx-low"\);/);
  assert.match(script, /if \(fxLow \|\| fxFull\) return;/);
  assert.match(script, /function isBgFrozen\(\) \{\s*return root\.classList\.contains\('fx-low'\) && root\.classList\.contains\('deck-tween'\);/);
  assert.match(script, /if \(dustStopped \|\| REDUCED \|\| isBgFrozen\(\)\) return;/);
  assert.doesNotMatch(script, /__CV_WEBGL_FX/);
  const drum = read('src/desktop/drum.js');
  assert.match(drum, /function fxLow\(\) \{ return root\.classList\.contains\('fx-low'\); \}/);
  assert.match(drum, /var lowFx = fxLow\(\);/);
  assert.match(drum, /var incomingBlur = !lowFx && !far && from !== i;/);
  assert.match(drum, /if \(!lowFx && from !== i\) \{\s*\/\/ 2\) Уходящая секция/);
  assert.match(drum, /if \(!lowFx && from !== i\) \{[\s\S]*?var scaleKF = \[\];/);
  assert.doesNotMatch(drum, /lowFx \? 'transform, opacity'/);
  assert.match(drum, /if \(!tw\.lowFx && ts - tw\.lastBlur >= blurGap\)/);
  assert.match(drum, /lowFx: lowFx, incomingBlur: incomingBlur/);
  // в main нет WebGL-слоя — мёртвый хелпер setFxSuspended из эксперимента не нужен
  assert.doesNotMatch(drum, /__CV_WEBGL_FX|setFxSuspended/);
  const css = read('src/styles/70-lite.css');
  assert.match(css, /html\.fx-low \.nav-menu\{[^}]*mask-image:none !important/);
  assert.match(css, /html\.fx-low \.nav-track\{ will-change:auto !important; \}/);
  assert.match(css, /html\.fx-low\.nav-syncing \.nav-track\{ will-change:transform !important; \}/);
  assert.match(css, /html\.fx-low\.deck-tween \.aurora\{ animation-play-state:paused; \}/);
  assert.match(css, /html\.fx-low \.nav-link,[\s\S]*?transition:none !important; animation:none !important;/);
  assert.match(css, /html\.fx-low \.vpn-banner \.vpn-inline-frame\{ display:none; \}/);
  assert.match(css, /html\.fx-low #work \.vpn-banner\{ background:#0f1923; \}/);
  assert.match(css, /html\.fx-low #work \.vpn-banner \.vpn-poster\{[^}]*display:block[^}]*object-fit:contain/);
  assert.match(css, /html\.fx-low #work \.case-card:focus-within:not\(\.is-focus-return\) \.vpn-poster\{ transform:scale\(1\.04\); \}/);
  assert.doesNotMatch(css, /\.fx-light/);
  assert.doesNotMatch(read('src/styles/20-layout.css'), /\.fx-light/);
});

test('fx-low: постер вместо inline-iframe с переключением языка; vd-lite и warmWave учитывают fx-low', () => {
  const script = read('script.js');
  assert.match(script, /function vpnPosterPreview\(\) \{[\s\S]*?max-width: 600px[\s\S]*?contains\('fx-low'\)/);
  assert.match(script, /if \(el\.id === 'vpnInlinePhone' && vpnPosterPreview\(\)\) return;/);
  assert.match(script, /if \(vpnPosterPreview\(\)\) \{[\s\S]*?posterImg\.loading = 'eager';[\s\S]*?setAttribute\('src', 'about:blank'\)/);
  const demo = read('vpn-demo.html');
  assert.match(demo, /pcls\.contains\('perf-lite'\) \|\| pcls\.contains\('fx-low'\)/);
  assert.match(demo, /document\.documentElement\.classList\.contains\('vd-lite'\)\) return;/);
  // Этап 2 (предвычисленные остановки масок): значения строк должны совпадать с исходным циклом 1:1.
  const oldMatch = demo.match(/var WAVE_OLD_STOPS = '([^']+)'/);
  const bandMatch = demo.match(/var WAVE_BAND_STOPS = '([^']+)'/);
  assert.ok(oldMatch && bandMatch, 'не найдены WAVE_OLD_STOPS / WAVE_BAND_STOPS');
  assert.doesNotMatch(demo, /WAVE_STEPS/);
  const stopsFor = (kind, n) => {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n; let al = 0;
      if (kind === 'old') {
        const t = Math.max(0, Math.min(1, (u - 0.70) / 0.30));
        al = t * t * (3 - 2 * t);
      } else if (u > 0.66 && u < 1) {
        const x = (u - 0.66) / 0.34, bell = Math.sin(Math.PI * x);
        al = bell * bell * 0.68;
      }
      out.push('rgba(0,0,0,' + al.toFixed(4) + ') ' + (u * 100).toFixed(2) + '%');
    }
    return out.join(',');
  };
  assert.equal(oldMatch[1], stopsFor('old', 48));
  assert.equal(bandMatch[1], stopsFor('band', 12));
});

test('переход разделов: виртуальный скролл, viewport-блюр и WAAPI', () => {
  const drum = read('src/desktop/drum.js');
  assert.match(drum, /var deckTrack = document\.getElementById\('deckTrack'\)/);
  assert.match(drum, /deckTrack\.animate\(trackKF,/);
  assert.match(drum, /TWEEN_BLUR_INTERVAL/);
  assert.match(drum, /Math\.round\(12 \* Math\.pow\(p, 0\.55\)\)/);
  assert.match(drum, /lastFromBlur/);
  assert.match(drum, /root\.classList\.add\('deck-tween'\)/);
  assert.match(drum, /fromEl\.id !== 'work' && toEl\.id !== 'work'/);
  assert.match(drum, /root\.classList\.add\('deck-skip-work'\)/);
  assert.match(drum, /root\.classList\.remove\('deck-skip-work'\)/);
  assert.match(drum, /window\.scrollTo\(0, tw\.target\)/);
  // мёртвый путь перехода с клонированием секции удалён; ?blur=step|off отклонены замерами
  assert.doesNotMatch(drum, /cloneNode|BLUR_STEP|BLUR_OFF|get\('blur'\)/);
  assert.match(read('src/desktop/effects.js'), /window\.__deckVirtualY/);
  const html = read('index.html');
  assert.match(html, /<div class="deck-track" id="deckTrack">/);
  assert.match(html, /<\/div>\s*<\/main>/);
  const css = read('src/styles/40-deck.css');
  assert.match(css, /\.landing-section/);
  assert.match(css, /\.deck-track\{ display:contents; \}/);
  assert.match(css, /html\.deck-tween \.main-content\{[^}]*position:fixed/);
  assert.match(css, /html\.deck-tween \.main-content\{[^}]*contain:paint/);
  assert.match(css, /html\.deck-skip-work #vpnInlinePhone\{ visibility:hidden; \}/);
});
