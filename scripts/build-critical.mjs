#!/usr/bin/env node
// scripts/build-critical.mjs — сборка critical CSS первого экрана из style.css.
//  1) парсит style.css (brace/string/comment-aware, порядок каскада и @media сохраняются);
//  2) в headless Chrome (desktop 1440 + mobile 390; состояния loaded/pre-js/lite) определяет,
//     какие селекторы матчат элементы первого экрана (hero, шапка, навигация, фон, m-slit, skip-link);
//  3) оставляет только эти правила; @media print/@keyframes/@font-face отбрасывает; animation* вырезает
//     (первый кадр статичный, анимации включает полный style.css);
//  4) дописывает src/styles/critical-extra.css (курируемые доводки: спейсеры барабана, LQIP, загрузка);
//  5) пишет src/styles/critical.css; --apply вставляет в index.html между маркерами; --check сверяет.
//
// Chrome ищется общим scripts/lib/chrome-path.mjs: CHROME_PATH → CHROME_BIN → CHROME → OS → PATH.
// Без --url скрипт сам запускает scripts/serve.mjs на свободном порту и останавливает его в finally.
// --check read-only: ожидаемый CSS строится в памяти, файлы не перезаписываются.
// Условия генерации детерминированы: ждём DOM/fonts, для mobile ждём .mtr-inner после wrap(),
// эмулируем no-preference reduced-motion и не-weak hardware (hardwareConcurrency/deviceMemory=8),
// а fx-hero/fx-entered/fx-ready выставляем явно (класс ставится анимацией по таймеру).
//
// Запуск:
//   node scripts/build-critical.mjs [--apply | --check] [--verbose] [--url URL] [--html FILE]
//
// После правок CSS: node scripts/build-css.mjs && node scripts/build-critical.mjs --apply
// Проверка: npm run check:css; npm run check:critical (старый алиас build:critical:check сохранён).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { findChrome } from './lib/chrome-path.mjs';
import { startSiteServer, freePort, sleep } from './lib/local-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
let DO_APPLY = false, DO_CHECK = false, VERBOSE = false, urlArg = null, htmlArg = null;
function usage() {
  console.log('Использование: node scripts/build-critical.mjs [--apply | --check] [--verbose] [--url URL] [--html FILE]');
  console.log('Без --url скрипт сам поднимает локальный сервер на свободном порту и останавливает его в finally.');
}
function fail(message) { console.error('build-critical: ' + message); usage(); process.exit(1); }
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--apply') DO_APPLY = true;
  else if (a === '--check') DO_CHECK = true;
  else if (a === '--verbose') VERBOSE = true;
  else if (a === '--help' || a === '-h') { usage(); process.exit(0); }
  else if (a === '--url' || a === '--html') {
    const v = args[++i];
    if (!v || v.startsWith('--')) fail(a + ' требует значение');
    if (a === '--url') urlArg = v; else htmlArg = v;
  } else if (a.startsWith('--url=')) urlArg = a.slice(6);
  else if (a.startsWith('--html=')) htmlArg = a.slice(7);
  else fail('неизвестный аргумент: ' + a);
}
if (DO_APPLY && DO_CHECK) fail('--apply и --check нельзя использовать вместе');
if (urlArg === '') fail('--url не может быть пустым');
const URL_ARG = urlArg;
const INDEX = path.resolve(ROOT, htmlArg || 'index.html');
const CRITICAL = path.resolve(ROOT, 'src/styles/critical.css');
const EXTRA = path.resolve(ROOT, 'src/styles/critical-extra.css');
const STYLE = path.resolve(ROOT, 'style.css');
const STATS = path.resolve(ROOT, 'perf/out/fixes/critical-build.stats.json');

// Windows-checkout с core.autocrlf=true отдаёт CRLF. Сборка и сравнение должны
// видеть одинаковый текст независимо от EOL: читаем исходники уже как LF.
const toLF = (s) => s.replace(/\r\n?/g, '\n');

function parseCss(src) {
  let i = 0; const n = src.length;
  function skipWsComments() {
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++;
      if (src[i] === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      break;
    }
  }
  function readString() { const q = src[i]; let out = q; i++; while (i < n) { const c = src[i]; out += c; if (c === '\\') { i++; if (i < n) { out += src[i]; i++; } continue; } i++; if (c === q) break; } return out; }
  function readBlock() {
    if (src[i] === '{') i++;
    let depth = 1; let out = '';
    while (i < n) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const ed = e < 0 ? n : e + 2; out += src.slice(i, ed); i = ed; continue; }
      if (c === '"' || c === "'") { out += readString(); continue; }
      if (c === '{') { depth++; out += c; i++; continue; }
      if (c === '}') { depth--; if (depth === 0) { i++; return out; } out += c; i++; continue; }
      out += c; i++;
    }
    return out;
  }
  function readPrelude(stops) {
    let out = '';
    while (i < n) {
      const c = src[i];
      if (src[i] === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { out += readString(); continue; }
      if (stops.includes(c)) break;
      out += c; i++;
    }
    return out;
  }
  function parseNodes() {
    const nodes = [];
    for (;;) {
      skipWsComments();
      if (i >= n) break;
      if (src[i] === '}') { i++; break; }
      const prelude = readPrelude(['{', ';', '}']).trim();
      if (src[i] === ';' || src[i] === '}') { if (src[i] === ';') i++; if (prelude) nodes.push({ type: 'at', name: prelude.split(/[\s(]/)[0].toLowerCase(), prelude, rules: null, raw: prelude + ';' }); continue; }
      if (src[i] !== '{') break;
      const name = prelude.split(/[\s(]/)[0].toLowerCase();
      if (prelude.startsWith('@')) {
        const inner = readBlock();
        const node = { type: 'at', name, prelude, raw: prelude + '{' + inner + '}' };
        if (name === '@media' || name === '@supports' || name === '@layer') node.rules = parseCss(inner);
        nodes.push(node);
      } else {
        const inner = readBlock();
        nodes.push({ type: 'style', prelude, body: inner });
      }
    }
    return nodes;
  }
  return parseNodes();
}

function splitTopLevel(str, ch) {
  const out = []; let cur = ''; let par = 0, br = 0, q = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) { cur += c; if (c === '\\') { cur += str[++i] || ''; continue; } if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(') par++; else if (c === ')') par--; else if (c === '[') br++; else if (c === ']') br--;
    if (c === ch && par === 0 && br === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
const isPrintMedia = (prelude) => /^@media\b/.test(prelude) && /\bprint\b/.test(prelude) && !/\bscreen\b/.test(prelude);

function collectSelectors(nodes, outSelectors, inPrint) {
  for (const node of nodes) {
    if (node.type === 'style') { if (!inPrint) outSelectors.add(node.prelude); }
    else if ((node.name === '@media' || node.name === '@supports' || node.name === '@layer') && node.rules) {
      collectSelectors(node.rules, outSelectors, inPrint || isPrintMedia(node.prelude));
    }
  }
}
function stripAnimations(body) {
  const keep = [];
  for (const d of splitTopLevel(body, ';')) {
    const t = d.trim(); if (!t) continue;
    const prop = t.split(':')[0].trim().toLowerCase();
    if (/^(-webkit-)?animation(-|$)/.test(prop)) continue;
    keep.push(t);
  }
  return keep.join(';');
}
const __ruleSizes = [];
function buildCriticalCss(nodes, matched, inPrint) {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'style') {
      if (inPrint) continue;
      if (!matched.has(node.prelude.trim())) continue;
      const body = stripAnimations(node.body);
      if (body) { out += node.prelude + '{' + body + '}\n'; __ruleSizes.push({ sel: node.prelude.replace(/\s+/g, ' ').slice(0, 110), len: body.length }); }
    } else if ((node.name === '@media' || node.name === '@supports' || node.name === '@layer') && node.rules) {
      if (inPrint || isPrintMedia(node.prelude)) continue;
      const inner = buildCriticalCss(node.rules, matched, false);
      if (inner) out += node.prelude + '{\n' + inner + '}\n';
    }
  }
  return out;
}
function minifyCss(css) {
  let s = '', q = '', i = 0; const n = css.length;
  while (i < n) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') { const e = css.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (q) { s += c; if (c === '\\') { s += css[++i] || ''; i++; continue; } if (c === q) q = ''; i++; continue; }
    if (c === '"' || c === "'") { q = c; s += c; i++; continue; }
    s += c; i++;
  }
  let out = ''; q = '';
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (q) { out += c; if (c === '\\') { out += s[++j] || ''; continue; } if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; out += c; continue; }
    if (/\s/.test(c)) { if (out && !/[\s{:;,(]$/.test(out)) out += ' '; continue; }
    if (/[{};:,>~]/.test(c)) { out = out.replace(/\s+$/, ''); out += c; continue; }
    out += c;
  }
  return out.replace(/\s*!important/g, '!important').replace(/;}/g, '}').trim();
}

const MATCH_FN = String.raw`(function(sels){
  var ROOTS = ['.bg-scene','.language-switcher','.main-nav','.site-header','.m-slit','#hero','#dustCanvas','.skip-link'];
  var set = new Set();
  ROOTS.forEach(function(sel){
    var els = document.querySelectorAll(sel);
    for (var i = 0; i < els.length; i++) {
      var root = els[i]; set.add(root);
      var kids = root.querySelectorAll('*');
      for (var k = 0; k < kids.length; k++) set.add(kids[k]);
      var p = root.parentElement; while (p && p.nodeType === 1) { set.add(p); p = p.parentElement; }
    }
  });
  set.add(document.documentElement); set.add(document.body);
  var html = document.documentElement;
  var orig = html.className;
  var states = [orig, orig.replace(/\b(fx-ready|fx-hero|fx-entered|fx-reveal|has-js|i18n-ready|perf-lite|snap-off)\b/g, ' '), orig + ' perf-lite', 'lang-ru'];
  function strip(sel){
    return sel
      .replace(/::?(before|after|first-line|first-letter|placeholder|selection|marker|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)\b/g, '')
      .replace(/:(hover|active|focus-visible|focus-within|focus|visited|link|target|any-link)\b/g, '')
      .trim();
  }
  var res = [];
  for (var si = 0; si < sels.length; si++) {
    var sel = sels[si]; var parts = sel.split(','); var ok = false;
    for (var pi = 0; pi < parts.length && !ok; pi++) {
      var base = strip(parts[pi].trim());
      if (!base) { ok = true; break; }
      for (var st = 0; st < states.length && !ok; st++) {
        html.className = states[st];
        try {
          var els2 = document.querySelectorAll(base);
          for (var e = 0; e < els2.length; e++) { if (set.has(els2[e])) { ok = true; break; } }
        } catch (err) {}
      }
    }
    html.className = orig;
    res.push(ok);
  }
  return res;
})`;

async function matchInBrowser(selectors, url) {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-critbuild-'));
  let ch = null, spawnError = null;
  try { ch = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--window-size=1440,900', '--force-device-scale-factor=1', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' }); ch.on('error', (e) => { spawnError = e; }); }
  catch (e) { spawnError = e; }
  if (spawnError) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} throw new Error('Chrome/Chromium не запустился: ' + spawnError.message + '. Проверьте CHROME_PATH / CHROME_BIN / CHROME.'); }
  let ws, nextId = 1; const pending = new Map();
  const send = (m, a) => { const id = nextId++; ws.send(JSON.stringify({ id, method: m, params: a || {} })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text); return r.result && r.result.value; };
  const waitForEval = async (expression, ms, label) => {
    const until = Date.now() + ms; let last = null;
    while (Date.now() < until) { try { const v = await ev(expression); if (v) return v; } catch (e) { last = e; } await sleep(100); }
    throw new Error('timeout waiting for ' + label + (last ? ': ' + last.message : ''));
  };
  try {
    let t;
    for (let i = 0; i < 150; i++) { try { const l = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); t = l.find((x) => x.type === 'page'); if (t) break; } catch (e) {} if (spawnError) break; await sleep(200); }
    if (!t) throw new Error('Chrome/Chromium не запустился' + (spawnError ? ': ' + spawnError.message : ': DevTools endpoint не отвечает') + '. Проверьте CHROME_PATH / CHROME_BIN / CHROME.');
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const d = pending.get(m.id); pending.delete(m.id); m.error ? d.rej(new Error(JSON.stringify(m.error))) : d.res(m.result); } };
    await send('Page.enable'); await send('Runtime.enable');
    // Генерация не должна зависеть от системных настроек анимаций и числа ядер:
    // mobileTransitions.wrap() на слабом устройстве иначе не создал бы .mtr-inner.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "(function(){try{Object.defineProperty(navigator,'deviceMemory',{configurable:true,get:function(){return 8;}});}catch(e){}try{Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,get:function(){return 8;}});}catch(e){}})();" });
    const matched = new Set();
    let browserInfo = '';
    for (const vp of [{ w: 1440, h: 900, dpr: 2, mobile: false }, { w: 390, h: 844, dpr: 2, mobile: true }]) {
      await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
      const nav = await send('Page.navigate', { url });
      if (nav.errorText) throw new Error('Page.navigate failed: ' + nav.errorText);
      await waitForEval('document.readyState === "complete"', 15000, 'document complete at ' + vp.w);
      try { await ev('document.fonts.ready.then(function(){return 1})'); } catch (e) {}
      await sleep(450); // отложенный wrap() второго прохода уже позади
      if (vp.mobile) {
        const n = await waitForEval('document.querySelectorAll(".mtr-inner").length', 8000, 'mobile .mtr-inner wrapper');
        console.log('  .mtr-inner at ' + vp.w + ': ' + n);
      }
      // Класс fx-entered ставится анимацией героя по таймеру; в headless он появлялся не
      // к фиксированному моменту. Для сопоставления явно фиксируем те же классы, что
      // были при прежней генерации (иначе набор правил зависел от гонки шрифтов/rAF).
      if (!vp.mobile) await ev('document.documentElement.classList.add("fx-hero","fx-entered","fx-ready")');
      if (!browserInfo) browserInfo = await ev('navigator.userAgent + " | hardwareConcurrency=" + navigator.hardwareConcurrency + " | deviceMemory=" + navigator.deviceMemory + " | prefers-reduced-motion=" + matchMedia("(prefers-reduced-motion: reduce)").matches');
      const res = await ev(MATCH_FN + '(' + JSON.stringify(selectors) + ')');
      selectors.forEach((s, i) => { if (res[i]) matched.add(s.trim()); });
      console.log('  matched at ' + vp.w + ': ' + res.filter(Boolean).length + ' / ' + selectors.length);
    }
    console.log('  browser: ' + browserInfo);
    return { matched, browser: browserInfo };
  } finally {
    try { ws && ws.close(); } catch (e) {}
    try { ch.kill(); } catch (e) {}
    await sleep(250);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

const EARLY_KEYS = [
  'meta.title', 'a11y.skip', 'a11y.nav_label', 'a11y.lang_label', 'a11y.lang_en', 'a11y.lang_ru',
  'nav.title', 'nav.profile', 'nav.advantages', 'nav.work', 'nav.projects', 'nav.skills', 'nav.experience', 'nav.education', 'nav.contacts',
  'a11y.avatar_alt', 'a11y.avatar_open', 'hero.badge', 'hero.title', 'hero.subtitle', 'hero.description',
  'hero.exp_label', 'hero.projects_label', 'hero.platforms_label', 'hero.cta_work', 'hero.download_pdf', 'contact.location'
];
function pick(obj, keyPath) { return keyPath.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), obj); }
function buildEarlyI18n() {
  const src = toLF(fs.readFileSync(path.resolve(ROOT, 'assets/translations.js'), 'utf8'));
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { timeout: 2000 });
  const I18N = sandbox.window.__I18N__;
  if (!I18N || !I18N.ru || !I18N.en) throw new Error('translations.js: __I18N__ not found');
  const out = { ru: {}, en: {} };
  for (const lang of ['ru', 'en']) for (const k of EARLY_KEYS) { const v = pick(I18N[lang], k); if (v === undefined) throw new Error('missing i18n key ' + lang + '.' + k); out[lang][k] = v; }
  return out;
}
function injectBetween(html, startMarker, endMarker, payload) {
  const a = html.indexOf(startMarker), b = html.indexOf(endMarker);
  if (a < 0 || b < 0 || b < a) throw new Error('markers not found: ' + startMarker + ' / ' + endMarker);
  return html.slice(0, a + startMarker.length) + '\n' + payload + '\n' + html.slice(b);
}
function extractBetween(html, startMarker, endMarker) {
  const a = html.indexOf(startMarker), b = html.indexOf(endMarker);
  if (a < 0 || b < 0 || b < a) return null;
  return html.slice(a + startMarker.length, b).trim();
}

async function main() {
  const styleSrc = toLF(fs.readFileSync(STYLE, 'utf8'));
  const tree = parseCss(styleSrc);
  const selSet = new Set();
  collectSelectors(tree, selSet, false);
  const selectors = [...selSet];
  console.log('selectors in style.css: ' + selectors.length);
  const htmlBefore = toLF(fs.readFileSync(INDEX, 'utf8'));
  const earlyJson = JSON.stringify(buildEarlyI18n());
  let server = null;
  let activeUrl = URL_ARG;
  try {
    if (!activeUrl) {
      server = await startSiteServer({ root: ROOT });
      activeUrl = server.url + '/?lang=ru';
      console.log('build-critical: auto local server ' + activeUrl);
    }
    const result = await matchInBrowser(selectors, activeUrl);
    const matched = result.matched;
    __ruleSizes.length = 0;
    const base = buildCriticalCss(tree, matched, false);
    if (VERBOSE) { const top = __ruleSizes.slice().sort((a, b) => b.len - a.len).slice(0, 18); console.log('top rules by decl size:'); top.forEach((t) => console.log('  ' + String(t.len).padStart(5) + '  ' + t.sel)); }
    const extra = fs.existsSync(EXTRA) ? toLF(fs.readFileSync(EXTRA, 'utf8')) : '';
    const combined = minifyCss(base) + (extra ? '\n' + extra.trim() + '\n' : '');
    const stats = {
      url: activeUrl, browser: result.browser, selectors: selectors.length, matchedSelectors: matched.size,
      bytes: Buffer.byteLength(combined), gzipBytes: zlib.gzipSync(Buffer.from(combined)).length,
      baseBytes: Buffer.byteLength(minifyCss(base)), extraBytes: Buffer.byteLength(extra || ''), at: new Date().toISOString()
    };

    if (DO_CHECK) {
      // Важно: ни одна ветка --check не вызывает writeFileSync/mkdirSync. Весь ожидаемый
      // результат уже посчитан в памяти выше; сравниваем его с файлами как есть.
      const mismatches = [];
      const critNow = fs.existsSync(CRITICAL) ? toLF(fs.readFileSync(CRITICAL, 'utf8')) : null;
      if (critNow !== combined) mismatches.push('src/styles/critical.css');
      const haveCrit = extractBetween(htmlBefore, '/* CRITICAL_CSS:START */', '/* CRITICAL_CSS:END */');
      const haveEarly = extractBetween(htmlBefore, '// EARLY_I18N:START', '// EARLY_I18N:END');
      const okCrit = haveCrit !== null && haveCrit === combined.trim();
      const okEarly = haveEarly !== null && haveEarly === earlyJson;
      if (!okCrit) mismatches.push('index.html:critical-css');
      if (!okEarly) mismatches.push('index.html:early-i18n');
      console.log('check critical.css: ' + (critNow === combined ? 'OK' : 'MISMATCH') + ' | index critical: ' + (okCrit ? 'OK' : 'MISMATCH') + ' | early-i18n: ' + (okEarly ? 'OK' : 'MISMATCH'));
      if (fs.existsSync(STATS)) {
        try {
          const old = JSON.parse(fs.readFileSync(STATS, 'utf8'));
          const fields = ['selectors', 'matchedSelectors', 'bytes', 'gzipBytes', 'baseBytes', 'extraBytes'];
          const staleFields = fields.filter((k) => old[k] !== stats[k]);
          console.log('check diagnostics/stats: ' + (staleFields.length ? 'MISMATCH (' + staleFields.join(', ') + ')' : 'OK (timestamp/url не сравниваются)'));
          if (staleFields.length) mismatches.push('perf/out/fixes/critical-build.stats.json:' + staleFields.join(','));
        } catch (e) { console.log('check diagnostics/stats: MISMATCH (unreadable: ' + e.message + ')'); mismatches.push('perf/out/fixes/critical-build.stats.json:unreadable'); }
      } else console.log('check diagnostics/stats: skipped (локальный файл отсутствует)');
      if (mismatches.length) { console.error('MISMATCH: ' + mismatches.join(', ')); console.error('Запустите: node scripts/build-critical.mjs --apply'); process.exitCode = 1; }
      else console.log('build-critical --check: OK — файлы актуальны, ничего не записано');
      return;
    }

    // Обычная сборка: пишем только после того, как весь расчёт успешно выполнен.
    fs.mkdirSync(path.dirname(CRITICAL), { recursive: true });
    fs.writeFileSync(CRITICAL, combined, 'utf8');
    fs.mkdirSync(path.dirname(STATS), { recursive: true });
    fs.writeFileSync(STATS, JSON.stringify(stats, null, 1), 'utf8');
    console.log('critical.css: ' + stats.bytes + ' B raw / ' + stats.gzipBytes + ' B gzip (base ' + stats.baseBytes + ' + extra ' + stats.extraBytes + ')');
    if (DO_APPLY) {
      let html = injectBetween(htmlBefore, '/* CRITICAL_CSS:START */', '/* CRITICAL_CSS:END */', combined.trim());
      html = injectBetween(html, '// EARLY_I18N:START', '// EARLY_I18N:END', earlyJson);
      fs.writeFileSync(INDEX, html, 'utf8');
      console.log('index.html updated (critical + early i18n)');
    }
  } finally {
    if (server) server.stop();
  }
}
main().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
