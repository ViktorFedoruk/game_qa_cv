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
const imageEntries = 'JSON.stringify(performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("bugs-game-")>=0}).map(function(e){return e.name.split("/").pop()}))';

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
  await waitFor(async () => page.ev('document.getElementById("avatarOverlay").contains(document.activeElement)'), { message: 'focus inside overlay' });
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

test('smoke: без взаимодействия игровые webp не грузятся; приближение карточки запускает preload один раз', async () => {
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.state'), 'idle');
  assert.deepEqual(await page.evj(imageEntries), []);
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 12000, message: 'preload after approaching game card' });
  const first = await page.evj(imageEntries);
  assert.equal(first.length, 3); assert.equal(new Set(first).size, 3);
  for (const n of ['bugs-game-notebook-devdesk.webp', 'bugs-game-backdrop-devdesk-empty.webp', 'bugs-game-foreground-devdesk-empty.webp']) assert.ok(first.includes(n), n);
  const started = await page.ev('window.__BUGS_PRELOAD__.startedAt');
  await page.ev('window.__deckGoTo(0)'); await sleep(150); await page.ev('window.__deckGoTo(5)'); await sleep(500);
  assert.equal((await page.evj(imageEntries)).length, 3, 'повторные IO не создают дубли запросов');
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.startedAt'), started);
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.loaded'), 3);
});

test('smoke: hover/focus игровой карточки запускают подготовку изображений без клика', async () => {
  await page.ev('document.getElementById("siteCard").dispatchEvent(new PointerEvent("pointerenter",{bubbles:false}))');
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 12000, message: 'hover preload' });
  assert.equal((await page.evj(imageEntries)).length, 3);
  await page.navigate(url); await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000 }); await sleep(150);
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.state'), 'idle');
  await page.ev('document.getElementById("siteCard").dispatchEvent(new FocusEvent("focusin",{bubbles:true}))');
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 12000, message: 'focus preload' });
  assert.equal((await page.evj(imageEntries)).length, 3);
});

test('smoke: Save-Data не прелоадит webp, но обязательный запуск игры их загружает', async () => {
  await page.ev('Object.defineProperty(navigator.connection,"saveData",{configurable:true,value:true})');
  assert.equal(await page.ev('navigator.connection.saveData'), true);
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "skipped"'), { timeout: 8000, message: 'Save-Data prefetch skipped' });
  await sleep(250);
  assert.deepEqual(await page.evj(imageEntries), []);
  await page.ev('document.querySelector(".bug-trigger").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 12000, message: 'game starts after Save-Data skipped preload' });
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 8000, message: 'Save-Data required load done' });
  assert.equal((await page.evj(imageEntries)).length, 3);
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.loaded'), 3);
});

test('smoke: медленная загрузка и ошибка сети не дедлочат запуск игры и не дублируют запросы', async () => {
  await page.send('Network.enable');
  try {
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 500, downloadThroughput: -1, uploadThroughput: -1 });
    await page.ev('window.__deckGoTo(5)');
    await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "loading"'), { timeout: 5000, message: 'slow preload loading' });
    await page.ev('document.querySelector(".bug-trigger").click()');
    assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), false, 'игра ждёт завершения уже идущего preload');
    await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 12000, message: 'game opens after slow preload' });
    assert.equal((await page.evj(imageEntries)).length, 3);
  } finally {
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  await page.navigate(url); await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000 }); await sleep(150);
  try {
    await page.send('Network.setBlockedURLs', { urls: ['*bugs-game-notebook*'] });
    await page.ev('document.getElementById("siteCard").dispatchEvent(new PointerEvent("pointerenter",{bubbles:false}))');
    await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "error"'), { timeout: 8000, message: 'blocked image -> error state' });
    assert.equal(await page.ev('window.__BUGS_PRELOAD__.failed'), 1);
    await page.ev('document.querySelector(".bug-trigger").click()');
    await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 8000, message: 'game still opens after image network error' });
    assert.equal(await page.ev('window.__BUGS_PRELOAD__.failed'), 1);
  } finally {
    await page.send('Network.setBlockedURLs', { urls: [] });
  }
});

test('smoke: увеличенный текст RU/EN читается целиком (блокнот, подсказки, интро) без переполнения', async () => {
  for (const lang of ['ru', 'en']) {
    await page.navigate(site.base + '/?lang=' + lang);
    await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000 });
    await sleep(150);
    await page.ev('window.__deckGoTo(5)');
    await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000 });
    await page.ev('document.querySelector(".bug-trigger.show").click()');
    await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive && !!document.querySelector(".bug-intro-start")'));
    const intro = await page.evj('JSON.stringify({p:parseFloat(getComputedStyle(document.querySelector(".bug-intro-p")).fontSize),t:parseFloat(getComputedStyle(document.querySelector(".bug-intro-title")).fontSize)})');
    assert.ok(intro.p >= 13.5, lang + ' intro paragraph ' + intro.p); assert.ok(intro.t >= 21.5, lang + ' intro title ' + intro.t);
    await page.ev('document.querySelector(".bug-intro-start").click()');
    await waitFor(async () => page.ev('!window.BUGS.state.runtime.intro')); await sleep(200);
    const hunt = await page.evj('JSON.stringify({line:parseFloat(getComputedStyle(document.querySelector(".bug-note-line")).fontSize),obj:parseFloat(getComputedStyle(document.querySelector(".bug-objective")).fontSize),hud:document.querySelector(".bug-hud-bottom").scrollWidth,names:[].map.call(document.querySelectorAll(".bug-note-name"),function(n){return {t:n.textContent,cw:n.clientWidth,sw:n.scrollWidth}})})');
    assert.ok(hunt.line >= 14, lang + ' notebook row ' + hunt.line); assert.ok(hunt.obj >= 12, lang + ' objective ' + hunt.obj);
    assert.equal(hunt.names.length, 10); assert.equal(hunt.hud, await page.ev('document.querySelector(".bug-hud-bottom").clientWidth'));
    for (const n of hunt.names) assert.ok(n.sw <= n.cw, lang + ' clipped bug name: ' + n.t);
    await page.ev('document.querySelector(".bug-note-help-btn").click()');
    await waitFor(async () => page.ev('document.body.classList.contains("bugs-help")'));
    const help = await page.evj('JSON.stringify({text:parseFloat(getComputedStyle(document.querySelector(".bug-note-help-text")).fontSize),title:parseFloat(getComputedStyle(document.querySelector(".bug-note-help-title")).fontSize)})');
    assert.ok(help.text >= 11.4, lang + ' help text ' + help.text); assert.ok(help.title >= 12.8, lang + ' help title ' + help.title);
    await page.ev('document.querySelector(".bug-note-help-btn").click()');
  }
});

test('smoke: ассеты дольше 4 с — таймаут возвращает жука; старый Promise не открывает игру; клик после загрузки открывает', async () => {
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'trigger before timeout test' });
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 8000, message: 'prefetched assets before gated timeout test' });
  await page.ev('(function(){var oc=window.BUGS.overlay.create;window.__ocCount=0;window.BUGS.overlay.create=function(){window.__ocCount++;return oc.apply(this,arguments)};var real=window.BUGS_ASSETS.ensureReady();window.__gateResolved=false;window.__gate=new Promise(function(resolve){window.__gateResolve=function(){window.__gateResolved=true;resolve()}});window.__gated=window.__gate.then(function(){return real});window.__ensureCalls=0;window.BUGS_ASSETS.ensureReady=function(){window.__ensureCalls++;return window.__gated};window.__t0=performance.now();var t=document.querySelector(".bug-trigger.show");t.click();t.click();})()');
  await waitFor(async () => page.ev('window.__ensureCalls === 1 && !window.BUGS.state.runtime.layerActive'), { timeout: 1000, message: 'gated ensureReady called once' });
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive && !!document.querySelector(".bug-trigger.show")'), { timeout: 10000, message: 'trigger reappears after 4s timeout' });
  const elapsed = await page.ev('Math.round(performance.now()-window.__t0)');
  assert.ok(elapsed >= 4000, 'таймаут не раньше 4 с: ' + elapsed);
  assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), false);
  assert.equal(await page.ev('window.__gateResolved'), false, 'старый Promise ещё не завершён');
  assert.equal(await page.ev('window.__ocCount'), 0);
  await page.ev('window.__gateResolve()'); // старый (уже expired) Promise завершается после таймаута
  await waitFor(async () => page.ev('window.__gateResolved === true'));
  await sleep(200);
  assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), false, 'старый Promise после таймаута не открывает игру');
  assert.equal(await page.ev('window.__ocCount'), 0);
  assert.equal(await page.ev('!!document.querySelector(".bug-trigger.show")'), true);
  await page.ev('document.querySelector(".bug-trigger.show").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 3000, message: 'retry after assets already loaded' });
  await sleep(100);
  assert.equal(await page.ev('window.__ocCount'), 1);
  assert.equal(await page.ev('window.__ensureCalls'), 2);
  assert.equal(await page.ev('document.querySelectorAll(".bug-layer").length'), 1);
  assert.equal((await page.evj(imageEntries)).length, 3);
});

test('smoke: повторный клик до завершения старого Promise — одна игра, те же три запроса, без дублей', async () => {
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'trigger before retry test' });
  await waitFor(async () => page.ev('window.__BUGS_PRELOAD__.state === "done"'), { timeout: 8000, message: 'prefetched assets before gated retry test' });
  await page.ev('(function(){var oc=window.BUGS.overlay.create;window.__ocCount=0;window.BUGS.overlay.create=function(){window.__ocCount++;return oc.apply(this,arguments)};var real=window.BUGS_ASSETS.ensureReady();window.__gateResolved=false;window.__gate=new Promise(function(resolve){window.__gateResolve=function(){window.__gateResolved=true;resolve()}});window.__gated=window.__gate.then(function(){return real});window.__ensureCalls=0;window.BUGS_ASSETS.ensureReady=function(){window.__ensureCalls++;return window.__gated};window.__t0=performance.now();document.querySelector(".bug-trigger.show").click();})()');
  await waitFor(async () => page.ev('window.__ensureCalls === 1 && !window.BUGS.state.runtime.layerActive'), { timeout: 1000, message: 'gated ensureReady called once before retry' });
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive && !!document.querySelector(".bug-trigger.show")'), { timeout: 10000, message: 'trigger after timeout before old promise' });
  assert.equal(await page.ev('window.__gateResolved'), false, 'старый Promise ещё не завершён');
  assert.equal(await page.ev('window.__ensureCalls'), 1);
  await page.ev('(function(){var t=document.querySelector(".bug-trigger.show");t.click();t.click();})()');
  await sleep(100);
  assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), false, 'новая попытка ждёт тот же Promise');
  assert.equal(await page.ev('window.__ensureCalls'), 2);
  await page.ev('document.querySelector(".bug-trigger").click()'); // ещё клик во время ожидания — должен игнорироваться
  await sleep(100);
  assert.equal(await page.ev('window.__ensureCalls'), 2, 'повторный клик во время ожидания не начинает третью попытку');
  await page.ev('window.__gateResolve()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 3000, message: 'second attempt opens after the pending promise' });
  await sleep(200);
  assert.equal(await page.ev('window.__ocCount'), 1, 'overlay.create вызван один раз');
  assert.equal(await page.ev('document.querySelectorAll(".bug-layer").length'), 1);
  const imgs = await page.evj(imageEntries);
  assert.equal(imgs.length, 3); assert.equal(new Set(imgs).size, 3);
  assert.equal(await page.ev('window.__BUGS_PRELOAD__.loaded'), 3);
});

test('smoke: быстрый ensureReady открывает штатно и отменяет таймер; reject даёт warning и открывает игру', async () => {
  await page.ev('(function(){var oc=window.BUGS.overlay.create;window.__ocCount=0;window.BUGS.overlay.create=function(){window.__ocCount++;return oc.apply(this,arguments)};window.__t0=performance.now();document.querySelector(".bug-trigger").click();})()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 4000, message: 'fast asset start under 4s' });
  assert.ok(await page.ev('performance.now()-window.__t0 < 4000'));
  assert.equal(await page.ev('window.__ocCount'), 1);
  await sleep(4200);
  assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), true, 'после успеха таймаут не должен срабатывать');

  await page.navigate(url); await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000 }); await sleep(150);
  await page.ev('window.__warns=[];var w=console.warn;console.warn=function(){window.__warns.push(Array.prototype.slice.call(arguments).map(String).join(" "));return w.apply(console,arguments)};(function(){var oc=window.BUGS.overlay.create;window.__ocCount=0;window.BUGS.overlay.create=function(){window.__ocCount++;return oc.apply(this,arguments)};})();window.BUGS_ASSETS.ensureReady=function(){return Promise.reject(new Error("test asset failure"))};document.querySelector(".bug-trigger").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 2000, message: 'game opens after rejected ensureReady' });
  await sleep(100);
  const warns = await page.evj('JSON.stringify(window.__warns)');
  assert.ok(warns.some((w) => w.indexOf('BUGS: image preload failed') >= 0), 'нет warning: ' + JSON.stringify(warns));
  assert.equal(await page.ev('window.__ocCount'), 1);
  assert.equal(await page.ev('window.BUGS.state.runtime.layerActive'), true);
});
