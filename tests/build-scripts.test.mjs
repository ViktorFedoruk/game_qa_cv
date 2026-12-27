// Проверки режима --check сборочных скриптов на одноразовой копии проекта.
// Все сценарии работают вне D:\cv: оригинальные файлы не трогаются.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers/cdp.mjs';
import { findChrome } from '../scripts/lib/chrome-path.mjs';

const SKIP = new Set(['perf', 'docs', 'concepts', 'archives', '.git', '.idea', 'tests', 'node_modules']);
function copyProject() {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv-buildcheck-'));
  cpSync(ROOT, dir, { recursive: true, filter(src) { return !String(src).split(/[\\/]/).some((part) => SKIP.has(part)); } });
  return dir;
}
function manifest(dir) {
  const out = {};
  (function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const st = statSync(p); out[path.relative(dir, p)] = st.size + '|' + st.mtimeMs + '|' + createHash('sha256').update(readFileSync(p)).digest('hex'); }
    }
  })(dir);
  return out;
}
const run = (dir, args) => spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
function toCRLFAt(p) {
  const text = readFileSync(p, 'utf8').replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n');
  writeFileSync(p, text, 'utf8');
}
function allStylesCRLF(dir) {
  for (const f of readdirSync(path.join(dir, 'src/styles'))) if (f.endsWith('.css')) toCRLFAt(path.join(dir, 'src/styles', f));
  toCRLFAt(path.join(dir, 'style.css'));
  toCRLFAt(path.join(dir, 'index.html'));
  toCRLFAt(path.join(dir, 'assets/translations.js'));
}

test('build-css --check: актуальный CSS — PASS, содержимое и mtime всех файлов не меняются', () => {
  const dir = copyProject(); try {
    const before = manifest(dir);
    const r = run(dir, ['scripts/build-css.mjs', '--check']);
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /style\.css: OK/);
    assert.deepEqual(manifest(dir), before);
    assert.equal(readdirSync(dir).includes('--check'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-css --check: устаревший CSS — FAIL, файл не перезаписывается; обычная сборка его обновляет', () => {
  const dir = copyProject(); try {
    appendFileSync(path.join(dir, 'style.css'), '\n/* stale-test */\n');
    const before = manifest(dir); const stale = readFileSync(path.join(dir, 'style.css'), 'utf8');
    const r = run(dir, ['scripts/build-css.mjs', '--check']);
    assert.equal(r.status, 1); assert.match(r.stderr, /MISMATCH/);
    assert.deepEqual(manifest(dir), before); assert.equal(readFileSync(path.join(dir, 'style.css'), 'utf8'), stale);
    const b = run(dir, ['scripts/build-css.mjs']);
    assert.equal(b.status, 0, b.stdout + b.stderr);
    assert.equal(readFileSync(path.join(dir, 'style.css'), 'utf8'), readFileSync(path.join(ROOT, 'style.css'), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-css: CRLF из Windows-checkout не ложный MISMATCH; сборка нормализует style.css в LF', () => {
  const dir = copyProject(); try {
    allStylesCRLF(dir);
    assert.ok(readFileSync(path.join(dir, 'style.css'), 'utf8').includes('\r\n'));
    assert.ok(readFileSync(path.join(dir, 'src/styles/60-overrides.css'), 'utf8').includes('\r\n'));
    const before = manifest(dir);
    const r = run(dir, ['scripts/build-css.mjs', '--check']);
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /style\.css: OK/);
    assert.deepEqual(manifest(dir), before);
    const b = run(dir, ['scripts/build-css.mjs']);
    assert.equal(b.status, 0, b.stdout + b.stderr);
    const built = readFileSync(path.join(dir, 'style.css'), 'utf8');
    assert.equal(built.includes('\r'), false, 'build-css пишет только LF');
    assert.equal(built, readFileSync(path.join(ROOT, 'style.css'), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-css: неизвестный аргумент даёт понятную ошибку и не создаёт файл с таким именем', () => {
  const dir = copyProject(); try {
    const before = manifest(dir);
    for (const arg of ['--unknown', '--check=oops']) {
      const r = run(dir, ['scripts/build-css.mjs', arg]);
      assert.equal(r.status, 1); assert.match(r.stderr, /неизвестный аргумент/);
      assert.equal(readdirSync(dir).includes(arg), false);
    }
    assert.deepEqual(manifest(dir), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-critical --check: актуальный Critical — PASS, авто-сервер живёт внутри вызова, все файлы не меняются', () => {
  const dir = copyProject(); try {
    const before = manifest(dir);
    const r = run(dir, ['scripts/build-critical.mjs', '--check']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /build-critical --check: OK/); assert.match(r.stdout, /auto local server/);
    assert.match(r.stdout, /\.mtr-inner at 390: [1-9]/);
    assert.deepEqual(manifest(dir), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-critical --check: устаревший Critical — FAIL, файлы остаются побайтно и по mtime нетронуты', () => {
  const dir = copyProject(); try {
    appendFileSync(path.join(dir, 'src/styles/critical.css'), '/* stale-critical-test */');
    const before = manifest(dir);
    const r = run(dir, ['scripts/build-critical.mjs', '--check']);
    assert.equal(r.status, 1); assert.match(r.stderr, /MISMATCH: src\/styles\/critical\.css/);
    assert.deepEqual(manifest(dir), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-critical: CRLF в style/index/critical/extra не ложный MISMATCH; --apply нормализует вывод в LF', () => {
  const dir = copyProject(); try {
    allStylesCRLF(dir);
    const before = manifest(dir);
    const r = run(dir, ['scripts/build-critical.mjs', '--check']);
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /build-critical --check: OK/);
    assert.deepEqual(manifest(dir), before);
    const a = run(dir, ['scripts/build-critical.mjs', '--apply']);
    assert.equal(a.status, 0, a.stdout + a.stderr);
    assert.equal(readFileSync(path.join(dir, 'src/styles/critical.css'), 'utf8').includes('\r'), false);
    assert.equal(readFileSync(path.join(dir, 'index.html'), 'utf8').includes('\r'), false);
    const c = run(dir, ['scripts/build-critical.mjs', '--check']);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-critical: неизвестный аргумент отклоняется до запуска Chrome/сервера', () => {
  const r = spawnSync(process.execPath, ['scripts/build-critical.mjs', '--nope'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /неизвестный аргумент/);
});

test('findChrome: документированный приоритет CHROME_PATH → CHROME_BIN → CHROME и понятная ошибка без браузера', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv-chrome-test-'));
  try {
    const a = path.join(dir, 'a-chrome.exe'), b = path.join(dir, 'b-chrome.exe'), c = path.join(dir, 'c-chrome.exe');
    writeFileSync(a, ''); writeFileSync(b, ''); writeFileSync(c, '');
    assert.equal(findChrome({ CHROME_PATH: a, CHROME_BIN: b, CHROME: c, PATH: '' }, 'win32'), a);
    assert.equal(findChrome({ CHROME_BIN: b, CHROME: c, PATH: '' }, 'win32'), b);
    assert.equal(findChrome({ CHROME: c, PATH: '' }, 'win32'), c);
    assert.throws(() => findChrome({ CHROME_PATH: path.join(dir, 'missing.exe'), PATH: '' }, 'win32'), /CHROME_PATH|CHROME_BIN|CHROME/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('build-critical: неисполняемый Chrome — понятная ошибка, ненулевой exit и без unhandled spawn error', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv-fake-chrome-'));
  try {
    const fake = path.join(dir, 'fake-chrome.exe'); writeFileSync(fake, 'not executable');
    const r = spawnSync(process.execPath, ['scripts/build-critical.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: { ...process.env, CHROME_PATH: fake, CHROME_BIN: '', CHROME: '' } });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /Chrome\/Chromium не запустился/); assert.match(r.stderr, /CHROME_PATH/);
    assert.doesNotMatch(r.stderr, /Unhandled 'error' event/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
