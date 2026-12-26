// Браузерный smoke: реальный Chrome по CDP, без npm-зависимостей.
// Требуется Node 22+ (глобальный WebSocket) и локальный Chrome/Chromium (CHROME_PATH для нестандартного пути).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, launchBrowser, sleep, waitFor } from './helpers/cdp.mjs';

let site, page, url;
before(async () => {
  site = await startSite();
  page = await launchBrowser({ width: 1440, height: 900 });
  url = site.base + '/?lang=ru';
});
beforeEach(async () => {
  await page.navigate(url);
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader' });
  await sleep(150);
});
after(async () => { if (page) await page.close(); if (site) site.stop(); });

async function startHunt() {
  await waitFor(async () => page.ev('typeof window.__deckGoTo === "function"'), { message: 'deck API' });
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'bug trigger' });
  await page.ev('document.querySelector(".bug-trigger.show").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive && !!document.querySelector(".bug-layer")'), { message: 'bug layer' });
  await waitFor(async () => page.ev('!!document.querySelector(".bug-intro-start")'), { message: 'intro start button' });
  await page.ev('document.querySelector(".bug-intro-start").click()');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.intro'), { message: 'hunt started' });
  await sleep(150);
}

const candidateExpr = 'JSON.stringify(Array.from(document.querySelectorAll(".bug")).map(function(b){var r=b.getBoundingClientRect();var x=r.left+r.width/2,y=r.top+r.height/2;var e=document.elementFromPoint(x,y);return {id:b.dataset.id,role:b.dataset.role||"normal",boss:b.classList.contains("bug-boss"),vul:b.classList.contains("is-vulnerable"),x:x,y:y,pe:getComputedStyle(b).pointerEvents,op:getComputedStyle(b).opacity,top:!!(e&&(e===b||b.contains(e))),caught:window.BUGS.state.runtime.caught.has(b.dataset.id)};}))';
const snapshotExpr = 'JSON.stringify((function(){var r=window.BUGS.state.runtime;return {size:r.caught.size,completed:!!r.completed,layerActive:r.layerActive};})())';

test('smoke: лендинг, навигация и переключение языка работают', async () => {
  assert.equal(await page.ev('document.documentElement.lang'), 'ru');
  assert.ok(await page.ev('document.querySelectorAll("section.landing-section").length') >= 8);
  assert.equal(await page.ev('document.querySelectorAll("[role=button]").length'), 0, 'в DOM остался role=button');
  assert.equal(await page.ev('document.querySelectorAll(".avatar-button").length'), 1);
  await page.ev('document.querySelector(".lang-option[data-lang=en]").click()');
  await waitFor(async () => page.ev('document.documentElement.lang === "en"'), { message: 'EN language' });
  assert.equal(await page.ev('document.querySelector(".lang-option[data-lang=en]").getAttribute("aria-pressed")'), 'true');
  await page.ev('document.querySelector(".lang-option[data-lang=ru]").click()');
  await waitFor(async () => page.ev('document.documentElement.lang === "ru"'), { message: 'RU language' });
});

test('smoke: аватар — настоящая кнопка, Enter/Escape и возврат overflow', async () => {
  await page.ev('window.scrollTo(0, 0)');
  const a = await page.evj('JSON.stringify((function(){var b=document.querySelector(".avatar-button"),i=b&&b.querySelector("img.avatar-image");return b?{tag:b.tagName,type:b.type,label:b.getAttribute("aria-label"),tab:b.tabIndex,imgRole:i.getAttribute("role"),imgTab:i.getAttribute("tabindex")}:null;})())');
  assert.equal(a.tag, 'BUTTON'); assert.equal(a.type, 'button'); assert.ok(a.label); assert.equal(a.tab, 0);
  assert.equal(a.imgRole, null); assert.equal(a.imgTab, null);
  await page.ev('document.body.style.setProperty("overflow","clip","important")');
  await page.ev('document.querySelector(".avatar-button").focus()');
  await page.key('Enter');
  await waitFor(async () => page.ev('document.getElementById("avatarOverlay").classList.contains("active")'), { message: 'avatar opened by Enter' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "hidden"'), { message: 'avatar scroll lock applied after image starts' });
  await page.key('Escape');
  await waitFor(async () => page.ev('!document.getElementById("avatarOverlay").classList.contains("active")'), { message: 'avatar closed by Escape' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "clip"'), { message: 'avatar overflow restored' });
  assert.equal(await page.ev('document.body.style.getPropertyPriority("overflow")'), 'important');
  assert.equal(await page.ev('document.activeElement === document.querySelector(".avatar-button")'), true);
  await page.ev('document.body.style.removeProperty("overflow")');
});

test('smoke: VPN-диалог открывается и также возвращает исходный overflow', async () => {
  await page.ev('document.body.style.setProperty("overflow","clip","important")');
  await page.ev('document.querySelector("#vpnExpand").click()');
  await waitFor(async () => page.ev('document.getElementById("vpnOverlay").classList.contains("active")'), { message: 'VPN dialog open' });
  assert.equal(await page.ev('document.body.style.getPropertyValue("overflow")'), 'hidden');
  await page.ev('document.getElementById("vpnOverlayClose").click()');
  await waitFor(async () => page.ev('!document.getElementById("vpnOverlay").classList.contains("active")'), { message: 'VPN dialog closed' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "clip"'), { message: 'VPN overflow restored' });
  assert.equal(await page.ev('document.body.style.getPropertyPriority("overflow")'), 'important');
  await page.ev('document.body.style.removeProperty("overflow")');
});

test('smoke: мобильный viewport 390px без горизонтального overflow', async () => {
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(350);
    const d = await page.evj('JSON.stringify({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,bw:document.body.scrollWidth})');
    assert.equal(d.w, 390);
    assert.ok(d.sw <= d.w + 1, JSON.stringify(d));
    await page.ev('window.scrollTo(100, 0)');
    assert.equal(await page.ev('window.scrollX'), 0, 'страница не должна скроллиться вбок');
  } finally {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
  }
});

test('smoke: кнопки игры — реальные <button>, клавиатура работает, overflow восстанавливается', async () => {
  await page.ev('document.body.style.setProperty("overflow","clip","important")');
  await startHunt();
  assert.equal(await page.ev('getComputedStyle(document.querySelector(".bug")).transformOrigin'), '0px 0px');
  const r = await page.evj('JSON.stringify((function(){var q=function(s){var e=document.querySelector(s);return e?e.tagName+"/"+e.type:null};return {roles:document.querySelectorAll("[role=button]").length,help:q(".bug-note-help-btn"),fold:q(".bug-note-tool--fold"),exit:q(".bug-exit"),overflow:document.body.style.overflow};})())');
  assert.equal(r.roles, 0); assert.equal(r.help, 'BUTTON/button'); assert.equal(r.fold, 'BUTTON/button'); assert.equal(r.exit, 'BUTTON/button'); assert.equal(r.overflow, 'hidden');
  await page.ev('document.querySelector(".bug-note-help-btn").focus()');
  await page.key('Enter');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.paused && document.querySelector(".bug-hud-bottom").classList.contains("is-help-open")'), { message: 'help opened by keyboard' });
  assert.equal(await page.ev('document.querySelector(".bug-note-help-btn").getAttribute("aria-expanded")'), 'true');
  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.paused && window.BUGS.state.runtime.layerActive'), { message: 'help closed by Escape, game stays' });
  await page.ev('document.querySelector(".bug-note-tool--fold").focus()');
  await page.key('Enter');
  await waitFor(async () => page.ev('document.querySelector(".bug-hud-bottom").classList.contains("is-folded")'), { message: 'note folded by keyboard' });
  await page.key('Enter');
  await waitFor(async () => page.ev('!document.querySelector(".bug-hud-bottom").classList.contains("is-folded")'), { message: 'note unfolded by keyboard' });
  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { message: 'game exited' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "clip"'), { message: 'game overflow restored' });
  assert.equal(await page.ev('document.body.style.getPropertyPriority("overflow")'), 'important');
  assert.equal(await page.ev('!document.querySelector(".bug-layer") && !document.body.classList.contains("bugs-active") && document.getElementById("mainContent").inert === false'), true);
  await page.ev('document.body.style.removeProperty("overflow")');
});

test('smoke: полный проход 10/10, «Ещё раз» и повторный выход без утечки стилей', async () => {
  await page.ev('document.body.style.setProperty("overflow","clip","important")');
  await startHunt();
  let s = await page.evj(snapshotExpr);
  let clicks = 0;
  for (let it = 0; it < 1200 && s.size < 10 && !s.completed; it++) {
    // Обновляем снимок на КАЖДОЙ итерации: после последнего удара босс исчезает,
    // кандидатов 0, а финальный resolve приходит по таймеру.
    s = await page.evj(snapshotExpr);
    if (s.size >= 10 || s.completed) break;
    let cs = await page.evj(candidateExpr);
    cs = cs.filter((c) => c.top && c.pe !== 'none' && c.op !== '0' && !(c.boss && !c.vul));
    if (!cs.length) { await sleep(80); continue; }
    cs.sort((a, b) => (a.role === 'half' ? -1 : 0) - (b.role === 'half' ? -1 : 0) || (a.role === 'extra' ? 1 : 0) - (b.role === 'extra' ? 1 : 0));
    const c = cs[0];
    await page.clickAt(c.x, c.y); clicks++;
    await sleep(150);
    s = await page.evj(snapshotExpr);
    if (s.size >= 10 || s.completed) break;
    await sleep(30);
  }
  assert.equal(s.size, 10, 'поймано не 10');
  assert.equal(s.completed, true, 'не завершилось');
  assert.ok(clicks >= 10 && clicks < 100, 'clicks=' + clicks);
  assert.equal(await page.ev('document.querySelector(".bug-timer").textContent.length > 0'), true);
  await page.ev('document.querySelector(".bug-again").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive && !window.BUGS.state.runtime.completed && window.BUGS.state.runtime.caught.size === 0 && window.BUGS.overlay.getBugs().length > 0'), { timeout: 8000, message: 'Play again restarted hunt' });
  assert.equal(await page.ev('document.body.style.overflow'), 'hidden', 'после рестарта фон снова заблокирован');
  assert.equal(await page.ev('window.BUGS.state.runtime.intro'), false, 'рестарт без интро');
  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { message: 'exit after replay' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "clip"'), { message: 'overflow restored after replay' });
  assert.equal(await page.ev('document.body.style.getPropertyPriority("overflow")'), 'important');
  await page.ev('document.body.style.removeProperty("overflow")');
  assert.deepEqual(page.exceptions, [], 'JS exceptions: ' + page.exceptions.join(' | '));
  assert.deepEqual(page.consoleErrors, [], 'console errors: ' + page.consoleErrors.join(' | '));
});
