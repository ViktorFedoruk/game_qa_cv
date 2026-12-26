// Минимальный CDP-харнесс без npm-зависимостей: Node 22+ (встроенный WebSocket) + локальный Chrome.
// Используется только smoke-тестами; рабочие файлы сайта он не меняет.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn, { timeout = 12000, interval = 100, message = 'condition' } = {}) {
  const until = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < until) {
    try { const value = await fn(); if (value) return value; } catch (e) { lastError = e; }
    await sleep(interval);
  }
  throw new Error('timeout waiting for ' + message + (lastError ? ': ' + lastError.message : ''));
}

async function freePort() {
  const srv = net.createServer();
  await new Promise((res, rej) => { srv.once('error', rej); srv.listen(0, '127.0.0.1', res); });
  const port = srv.address().port;
  await new Promise((res) => srv.close(res));
  return port;
}

export async function startSite() {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), String(port)], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += String(d); });
  const base = 'http://127.0.0.1:' + port;
  try {
    await waitFor(async () => {
      if (child.exitCode !== null) throw new Error('server exited: ' + stderr);
      const r = await fetch(base + '/index.html');
      return r.ok;
    }, { timeout: 10000, message: 'local static server' });
  } catch (e) { try { child.kill(); } catch {} throw e; }
  return { base, stop() { try { child.kill(); } catch {} } };
}

export function findChrome() {
  const candidates = [process.env.CHROME_PATH, process.env.CHROME_BIN];
  if (process.platform === 'win32') {
    const p = process.env;
    candidates.push(
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      p.LOCALAPPDATA && path.join(p.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  const found = candidates.find((x) => x && existsSync(x));
  if (!found) throw new Error('Chrome not found; set CHROME_PATH to a Chrome/Chromium executable');
  return found;
}

export async function launchBrowser({ width = 1440, height = 900 } = {}) {
  const port = await freePort();
  const profile = await mkdtemp(path.join(tmpdir(), 'cv-smoke-'));
  const child = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
    '--no-first-run', '--hide-scrollbars', '--window-size=' + width + ',' + height,
    '--force-device-scale-factor=1', 'about:blank'
  ], { stdio: 'ignore', windowsHide: true });

  let target = null;
  try {
    await waitFor(async () => {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = list.find((t) => t.type === 'page');
      return target;
    }, { timeout: 15000, interval: 150, message: 'Chrome DevTools target' });
  } catch (e) { try { child.kill(); } catch {} throw e; }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('CDP WebSocket failed')); });
  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      exceptions.push((d.exception && d.exception.description) || d.text || 'exception');
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('evaluate failed: ' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result ? r.result.value : undefined;
  };
  const evj = async (expression) => JSON.parse(await ev(expression));
  const navigate = async (url) => {
    await send('Page.navigate', { url });
    await sleep(700);
    await waitFor(async () => (await ev('document.readyState')) === 'complete', { message: 'document ready: ' + url });
  };
  const key = async (name) => {
    const spec = name === 'Enter' ? { key: 'Enter', code: 'Enter', vk: 13, text: '\r' } : { key: 'Escape', code: 'Escape', vk: 27 };
    const p = { key: spec.key, code: spec.code, windowsVirtualKeyCode: spec.vk, nativeVirtualKeyCode: spec.vk };
    if (spec.text) p.text = spec.text;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p, text: undefined });
  };
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const close = async () => {
    try { ws.close(); } catch {}
    try { child.kill(); } catch {}
    await sleep(200);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  };
  return { send, ev, evj, navigate, key, clickAt, close, exceptions, consoleErrors, width, height };
}
