// Единый поиск Chrome/Chromium для build-critical и браузерных тестов.
// Приоритет: CHROME_PATH → CHROME_BIN → CHROME → стандартные пути ОС → PATH.
// Так старая конфигурация с CHROME и новые переменные работают одинаково во всех сценариях.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

export const CHROME_ENV_ORDER = ['CHROME_PATH', 'CHROME_BIN', 'CHROME'];
function isFile(p) { try { return statSync(p).isFile(); } catch { return false; } }

export function findChrome(env = process.env, platform = process.platform) {
  const invalid = [];
  for (const name of CHROME_ENV_ORDER) {
    const value = env[name] && String(env[name]).trim();
    if (!value) continue;
    if (isFile(value)) return value;
    invalid.push(name + '=' + value);
  }
  const candidates = [];
  if (platform === 'win32') {
    const pf = env.ProgramFiles || env.PROGRAMFILES;
    const pf86 = env['ProgramFiles(x86)'] || env.PROGRAMFILES_X86;
    const local = env.LOCALAPPDATA;
    if (pf) candidates.push(path.join(pf, 'Google/Chrome/Application/chrome.exe'), path.join(pf, 'Microsoft/Edge/Application/msedge.exe'));
    if (pf86) candidates.push(path.join(pf86, 'Google/Chrome/Application/chrome.exe'), path.join(pf86, 'Microsoft/Edge/Application/msedge.exe'));
    if (local) candidates.push(path.join(local, 'Google/Chrome/Application/chrome.exe'), path.join(local, 'Chromium/Application/chrome.exe'));
  } else if (platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium');
  }
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const name of platform === 'win32' ? ['chrome.exe', 'chromium.exe', 'msedge.exe'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) candidates.push(path.join(dir, name));
  }
  const found = candidates.find(isFile);
  if (found) return found;
  const lines = ['Chrome/Chromium не найден. Задайте путь одним из способов (по приоритету):', '  CHROME_PATH=C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '  CHROME_BIN=...', '  CHROME=... (старая переменная, поддерживается)'];
  if (invalid.length) lines.push('Переменные заданы, но файл не найден: ' + invalid.join(', '));
  lines.push('Также проверены стандартные пути Chrome/Chromium/Edge и PATH.');
  throw new Error(lines.join('\n'));
}
