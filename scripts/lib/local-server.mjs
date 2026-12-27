// Единый локальный статический сервер для тестов и генератора critical CSS.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function freePort() {
  const srv = net.createServer();
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  const port = srv.address().port;
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

export async function startSiteServer({ root = ROOT, timeoutMs = 10000 } = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'serve.mjs'), String(port)], {
    cwd: root, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += String(d); });
  const url = 'http://127.0.0.1:' + port;
  const until = Date.now() + timeoutMs;
  let ok = false;
  while (Date.now() < until) {
    if (child.exitCode !== null) break;
    try { const r = await fetch(url + '/index.html'); if (r.ok) { ok = true; break; } } catch {}
    await sleep(100);
  }
  if (!ok) { try { child.kill(); } catch {} throw new Error('Local server did not start on ' + url + (stderr ? ': ' + stderr : '')); }
  let stopped = false;
  const stop = () => { if (stopped) return; stopped = true; try { child.kill(); } catch {} };
  return { url, port, stop };
}
