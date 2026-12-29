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

test('классификация Intel GPU: UHD 7xx и Iris Xe в полном профиле, HD и UHD 5xx/6xx в fx-low', () => {
  const code = read('src/desktop/gpu-profile.js');
  function runGpu(renderer, search = '') {
    const classes = new Set();
    const gl = {
      RENDERER: 1,
      getExtension: (name) => name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 99 }
        : (name === 'WEBGL_lose_context' ? { loseContext() {} } : null),
      getParameter: (p) => p === 99 ? renderer : renderer
    };
    const sandbox = {
      URLSearchParams,
      location: { search },
      document: {
        documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } },
        createElement: () => ({ width: 0, height: 0, getContext: () => (renderer ? gl : null) })
      },
      window: {}
    };
    vm.runInNewContext(code, sandbox, { filename: 'gpu-profile.js' });
    return { weak: classes.has('fx-low'), info: sandbox.window.__CV_GPU };
  }
  const weakRenderers = [
    'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Intel(R) HD Graphics 4000',
    'ANGLE (Intel, Intel(R) HD Graphics 4600 Direct3D11 vs_4_0 ps_4_0, D3D11)',
    'AMD Radeon RX 580'
  ];
  const fullRenderers = [
    'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 730 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Intel(R) UHD Graphics',
    'ANGLE (Intel, Intel(R) UHD Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Intel(R) Iris(R) Xe Graphics',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'
  ];
  for (const r of weakRenderers) assert.equal(runGpu(r).weak, true, r + ' должен получать fx-low');
  for (const r of fullRenderers) assert.equal(runGpu(r).weak, false, r + ' не должен получать fx-low');
  assert.equal(runGpu('Intel(R) UHD Graphics 620', '?fx=full').weak, false, '?fx=full отключает авто-профиль');
  assert.equal(runGpu('Intel(R) UHD Graphics 770', '?fx=low').weak, true, '?fx=low включает профиль принудительно');
});

test('obstacles: рост радиуса босса у мебели выводит босса из предметов без прыжков за кадр', () => {
  const code = read('src/bugs/obstacles.js');
  const listeners = {};
  const win = { innerWidth: 1440, innerHeight: 900, addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); } };
  const sandbox = { window: win, document: { querySelector: () => null }, console };
  vm.runInNewContext(code, sandbox, { filename: 'obstacles.js' });
  const ob = win.BUGS.obstacles;
  let seed = 987654321;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (const [w, h] of [[1440, 900], [390, 844], [1920, 1080]]) {
    win.innerWidth = w; win.innerHeight = h;
    (listeners.resize || []).forEach((f) => f());
    let cases = 0, over16 = 0, steps = 0, badFinal = 0;
    for (let i = 0; i < 6000; i++) {
      const x = 40 + rnd() * (w - 80), y = 80 + rnd() * (h - 160);
      if (ob.hits(x, y, 24) || !ob.hits(x, y, 38)) continue;
      cases++;
      const b = { x, y, vx: 0, vy: 0, boss: true };
      for (let k = 0; k < 36; k++) {
        const r = 24 + 14 * ((k + 1) / 36);
        const px = b.x, py = b.y;
        ob.resolve(b, px, py, r);
        if (Math.hypot(b.x - px, b.y - py) > 16.1) over16++;
        steps++;
      }
      for (let k = 0; k < 12; k++) { const px = b.x, py = b.y; ob.resolve(b, px, py, 38); }
      if (ob.hits(b.x, b.y, 38)) badFinal++;
    }
    assert.ok(cases > 150, 'найдены стартовые точки у мебели для ' + w + 'x' + h);
    assert.equal(badFinal, 0, w + 'x' + h + ': босс остался в мебели после роста');
    assert.ok(over16 / steps < 0.005, w + 'x' + h + ': доля прыжков >16px = ' + (over16 / steps).toFixed(4));
  }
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

test('пасхалка в fx-low: лёгкий CSS-рендер с циклом 60 Гц, фон на паузе и кэш measure без layout thrashing', () => {
  const bugs = read('src/bugs/bugs.js');
  assert.match(bugs, /function isLite\(\) \{ return document\.documentElement\.classList\.contains\('perf-lite'\) \|\| document\.documentElement\.classList\.contains\('fx-low'\); \}/);
  assert.match(bugs, /function scheduleLoopNext\(\) \{\s*if \(document\.documentElement\.classList\.contains\('perf-lite'\)\)/);
  const ov = read('src/bugs/overlay.js');
  assert.match(ov, /function isLite\(\) \{ return document\.documentElement\.classList\.contains\('perf-lite'\) \|\| document\.documentElement\.classList\.contains\('fx-low'\); \}/);
  const css = read('src/bugs/bugs.css');
  assert.match(css, /html\.fx-low \.bug-layer \.bug-body,[\s\S]*?animation: none !important;/);
  assert.match(css, /html\.fx-low \.bug-layer \.bug\.is-moving \.bug-inner \{/);
  assert.match(css, /html\.fx-low \.bug-particle/);
  const layout = read('src/styles/20-layout.css');
  assert.match(layout, /html\.fx-low \.bugs-active \.cursor-glow\{ display:none !important; \}/);
  const script = read('script.js');
  assert.match(script, /function gameLite\(\) \{\s*var root = document\.documentElement;\s*return \(root\.classList\.contains\('perf-lite'\) \|\| root\.classList\.contains\('fx-low'\)\)/);
  assert.match(script, /root\.classList\.contains\('fx-low'\) && document\.body\.classList\.contains\('bugs-active'\)/);
  const liteCss = read('src/styles/70-lite.css');
  assert.match(liteCss, /html\.fx-low body\.bugs-active \.aurora\{ animation-play-state:paused; \}/);
  // measure() не должен читать clientWidth вне грязного кэша (иначе layout thrashing в цикле жуков)
  const obs = read('src/bugs/obstacles.js');
  assert.match(obs, /function measure\(\) \{\s*syncLayerEl\(\);\s*if \(!view\.dirty && view\.w > 0\) return;/);
  assert.match(obs, /window\.addEventListener\('resize', invalidateMeasure/);
  assert.match(obs, /new ResizeObserver\(invalidateMeasure\)/);
});

test('пасхалка в fx-low: композитные эффекты блокнота, удара и клонирования без перерисовок и reflow', () => {
  const ov = read('src/bugs/overlay.js');
  assert.match(ov, /function isFxLow\(\) \{ var c = document\.documentElement\.classList; return c\.contains\('fx-low'\) && !c\.contains\('perf-lite'\); \}/);
  // дуга LED: троттлинг ~18 Гц, но мгновенное обновление при смене состояния (syncChargeUI)
  assert.match(ov, /function updateChargeFill\(force\) \{[\s\S]*?now - chargeRingLastAt < 55/);
  assert.match(ov, /function syncChargeUI\(\) \{[\s\S]*?updateChargeFill\(true\);/);
  // удар в fx-low: лёгкая однокомпонентная вспышка-молния без stroke-dashoffset и фильтров на путях
  assert.match(ov, /ring\.style\.setProperty\('--ix', Math\.round\(x\) \+ 'px'\)/);
  assert.match(ov, /lshock\.className = 'bug-shock bug-shock--lite';/);
  // частицы из пула в fx-low вставляются без принудительного reflow на каждую частицу
  assert.match(ov, /if \(isFxLow\(\)\) \{\s*p\.style\.animation = '';\s*document\.body\.appendChild\(p\);\s*\}/);
  // подсветка пойманной строки без offsetWidth и перезапуска класса
  assert.match(ov, /if \(isFxLow\(\)\) \{\s*nr\.el\.classList\.add\('is-fresh'\);\s*\}/);
  // тень и свет жука: квантование + троттлинг записи CSS-переменных в fx-low
  assert.match(ov, /bug\._shadowAt < 120|now - bug\._shadowAt < 120/);
  // кэш HP-баров босса (без повторной записи одинаковых строк)
  assert.match(ov, /bug\._barsW !== bw/);

  const css = read('src/bugs/bugs-visual-refresh.css');
  assert.match(css, /html\.fx-low \.bug-finale-veil,[\s\S]*?backdrop-filter: blur\(4px\) saturate\(\.85\) !important;[\s\S]*?transition: opacity \.34s ease, visibility 0s linear \.34s !important;/);
  assert.match(css, /html\.fx-low body\.bugs-help \.bug-finale-veil \{[\s\S]*?background: rgba\(4, 9, 18, \.52\)/);
  assert.match(css, /html\.fx-low \.bug-note-line\.is-fresh \{ animation: none !important; \}/);
  assert.match(css, /html\.fx-low \.bug-note-line\.is-fresh::after \{[\s\S]*?animation: bug-note-flash-lite 420ms ease-out both;/);
  assert.match(css, /html\.fx-low \.bug-shock\.bug-shock--lite path \{[\s\S]*?stroke-dashoffset: 0 !important;[\s\S]*?filter: none !important;[\s\S]*?animation: none !important;/);
  assert.match(css, /html\.fx-low \.bug-impact \{[\s\S]*?animation: bug-impact-fxlow 320ms ease-out forwards !important;/);
  assert.match(css, /html\.fx-low \.bug-swatter\.is-charging svg,[\s\S]*?animation: none !important;/);
  assert.match(css, /html\.fx-low \.bug-layer \.bug-inner \{ transition: none !important; \}/);
  assert.match(css, /html\.fx-low \.bug-layer \.bug\.is-boss-clone \{[\s\S]*?filter: drop-shadow\(0 0 5px rgba\(239, 68, 68, \.5\)\) !important;/);
  assert.match(css, /html\.fx-low \.bug-screenflash \{ animation: none !important; \}/);
});

test('мухобойка: графитовая сетка без постоянной тени, дуги только при зарядке', () => {
  const ov = read('src/bugs/overlay.js');
  assert.match(ov, /<g class=\\"bug-swatter-arc\\"/);
  assert.doesNotMatch(ov, /id=\\"swatArcGlow\\"/);

  const base = read('src/bugs/bugs.css');
  assert.match(base, /\.bug-swatter \{[^}]*filter: none;/);

  const css = read('src/bugs/bugs-visual-refresh.css');
  assert.match(css, /\.bug-swatter \.bug-swatter-arc \{[^}]*opacity: 0;/);
  assert.match(css, /html:not\(\.perf-lite\):not\(\.fx-low\) \.bug-swatter\.is-charging \.bug-swatter-arc \{[^}]*animation: bug-swatter-arc/);
  assert.match(css, /@keyframes bug-swatter-arc \{\s*from \{ opacity: 0; \}\s*to \{ opacity: \.9; \}\s*\}/);
  assert.match(css, /html\.fx-low \.bug-swatter\.is-charging:not\(\.is-denied\) \{ filter: none !important; \}/);
  assert.match(css, /html\.perf-lite \.bug-swatter \.bug-swatter-arc,[\s\S]*?html\.fx-low \.bug-swatter \.bug-swatter-arc \{[^}]*animation: none !important;[^}]*opacity: 0 !important;/);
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

test('VPN-оверлей: скрытый под непрозрачной сценой backdrop-filter отключён', () => {
  const css = read('src/styles/40-deck.css');
  const built = read('style.css');
  assert.match(css, /\.vpn-overlay \.overlay-backdrop\{ display:none; \}/);
  assert.match(built, /\.vpn-overlay \.overlay-backdrop\{ display:none; \}/);
  const avBd = built.match(/\.avatar-overlay \.overlay-backdrop\s*\{([^}]*)\}/);
  assert.ok(avBd && !/blur\(/.test(avBd[1]));
});

test('Аватар-оверлей: фокус при открытии ограничен и не перетягивает фокус внутри диалога', () => {
  const script = read('script.js');
  assert.match(script, /if \(overlay\.contains\(document\.activeElement\)\) return;/);
  assert.match(script, /if \(\+\+focusTries > 25\) return;/);
  assert.match(script, /clearTimeout\(focusTimer\);/);
});

test('Аватар-оверлей: у полупрозрачной подложки снят backdrop-filter и лишний will-change', () => {
  for (const css of [read('src/styles/40-deck.css'), read('style.css')]) {
    const bd = css.match(/\.avatar-overlay \.overlay-backdrop\s*\{([^}]*)\}/);
    assert.ok(bd, 'правило .avatar-overlay .overlay-backdrop не найдено');
    assert.match(bd[1], /background:\s*rgba\(4,6,10,\.93\)/);
    assert.match(bd[1], /backdrop-filter:\s*none/);
    assert.doesNotMatch(bd[1], /blur\(/);
    assert.doesNotMatch(bd[1], /display\s*:\s*none/);
    assert.doesNotMatch(bd[1], /will-change/);
    const im = css.match(/\.avatar-overlay \.overlay-image\s*\{([^}]*will-change[^}]*)\}/);
    assert.ok(im, 'правило .avatar-overlay .overlay-image с will-change не найдено');
    assert.match(im[1], /will-change:\s*opacity\s*;/);
    assert.doesNotMatch(im[1], /width/);
  }
});
