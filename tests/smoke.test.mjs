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
const snapshotExpr = 'JSON.stringify((function(){var r=window.BUGS.state.runtime;var b=document.querySelector(".bug-boss");return {size:r.caught.size,completed:!!r.completed,layerActive:r.layerActive,bossW:b?b.getBoundingClientRect().width:0};})())';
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
  const bdCheck = await page.ev('(function(){var b=document.querySelector("#avatarOverlay .overlay-backdrop"), s=getComputedStyle(b); return {disp:s.display, bf:s.backdropFilter||s.webkitBackdropFilter, act:document.activeElement&&document.activeElement.id};})()');
  assert.notEqual(bdCheck.disp, 'none');
  assert.equal(bdCheck.bf, 'none', 'у подложки аватара не должно быть backdrop-filter');
  assert.equal(bdCheck.act, 'overlayClose');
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
  assert.equal(await page.ev('getComputedStyle(document.querySelector("#vpnOverlay .overlay-backdrop")).display'), 'none');
  assert.notEqual(await page.ev('getComputedStyle(document.querySelector("#avatarOverlay .overlay-backdrop")).display'), 'none');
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

test('smoke: кольцо фокуса на триггере после Esc не появляется, клавиатурный фокус кольцо возвращает', async () => {
  await page.navigate(site.base + '/?lang=ru&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader fx=full' });
  const exBefore = page.exceptions.length;
  const quietStateExpr = '(function(){var t=document.querySelector(".bug-trigger");if(!t)return null;var s=getComputedStyle(t);return {shown:t.classList.contains("show"),focused:document.activeElement===t,quiet:t.classList.contains("focus-quiet"),outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth};})()';
  for (let round = 0; round < 2; round++) {
    await startHunt();
    await page.key('Escape');
    await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { message: 'game exited by Esc (round ' + round + ')' });
    await waitFor(async () => {
      const q = await page.ev(quietStateExpr);
      return !!(q && q.shown && q.focused);
    }, { timeout: 6000, interval: 50, message: 'trigger shown and focused after Esc' });
    const q = await page.ev(quietStateExpr);
    assert.equal(q.focused, true, 'фокус должен вернуться на триггер');
    assert.equal(q.quiet, true, 'на триггере должен быть класс focus-quiet');
    assert.ok(q.outlineStyle === 'none' || q.outlineWidth === '0px', 'кольца фокуса быть не должно: ' + JSON.stringify(q));
    if (round === 0) {
      const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...tab });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...tab });
      assert.equal(await page.ev('!document.querySelector(".bug-trigger").classList.contains("focus-quiet")'), true, 'Tab должен снять focus-quiet');
      const kb = await page.ev('(function(){var t=document.querySelector(".bug-trigger");t.focus();var s=getComputedStyle(t);return {focused:document.activeElement===t,outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth};})()');
      assert.equal(kb.focused, true, 'триггер снова в фокусе после Tab');
      assert.notEqual(kb.outlineStyle, 'none', 'клавиатурный :focus-visible должен возвращать контур');
      assert.ok(parseFloat(kb.outlineWidth) > 0, 'ширина контура после Tab должна быть > 0');
    }
  }
  assert.equal(page.exceptions.length, exBefore, 'новых исключений быть не должно');
});

test('smoke: интро и подсказка объясняют электрическую мухобойку (RU/EN)', async () => {
  for (const lang of ['ru', 'en']) {
    await page.navigate(site.base + '/?lang=' + lang);
    await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000 });
    await sleep(150);
    await page.ev('window.__deckGoTo(5)');
    await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'bug trigger ' + lang });
    await page.ev('document.querySelector(".bug-trigger.show").click()');
    await waitFor(async () => page.ev('!!document.querySelector(".bug-intro-start")'), { message: 'intro ' + lang });
    const intro = await page.evj('JSON.stringify((function(){var box=function(s){var e=document.querySelector(s);if(!e)return null;var r=e.getBoundingClientRect();return {t:r.top,b:r.bottom,l:r.left,r:r.right,h:r.height};};var en=document.querySelector(".bug-intro-energy");return {control:document.querySelector(".bug-intro-control").innerText,energy:en?en.innerText:null,energyH:en?en.getBoundingClientRect().height:0,intro:box(".bug-intro"),hud:box(".bug-hud-bottom"),vw:innerWidth,vh:innerHeight};})())');
    assert.ok(intro.energy, lang + ': в интро нет описания энергии');
    if (lang === 'ru') {
      assert.match(intro.control, /ЛКМ — удар мухобойкой/); assert.match(intro.control, /один из пяти зарядов/);
      assert.match(intro.energy, /удержанием ПКМ/); assert.match(intro.energy, /пока кнопка зажата/); assert.match(intro.energy, /Отпустите/);
      assert.doesNotMatch(intro.energy, /0,55|2,75|\d\s*с\s+на заряд/, 'в интро осталось время зарядки');
    } else {
      assert.match(intro.control, /LMB — swat/); assert.match(intro.control, /one of five charges/);
      assert.match(intro.energy, /holding RMB/); assert.match(intro.energy, /while the button is held/); assert.match(intro.energy, /Release/);
      assert.doesNotMatch(intro.energy, /0\.55|2\.75|\d\s*s per charge/, 'intro still mentions charge timing');
    }
    assert.ok(intro.energyH >= 14, lang + ': описание энергии не отрисовано');
    assert.ok(intro.intro.b <= intro.hud.b + 1 && intro.intro.t >= intro.hud.t - 1, lang + ': интро вылезло за блокнот');
    assert.ok(intro.hud.b <= intro.vh && intro.hud.r <= intro.vw, lang + ': интро вылезло за экран');
    await page.ev('document.querySelector(".bug-intro-start").click()');
    await waitFor(async () => page.ev('!window.BUGS.state.runtime.intro'), { message: 'hunt started ' + lang });
    await page.ev('document.querySelector(".bug-note-help-btn").click()');
    await waitFor(async () => page.ev('window.BUGS.state.runtime.paused'), { message: 'help opened ' + lang });
    const help = await page.ev('document.querySelector(".bug-note-help-text").innerText');
    if (lang === 'ru') {
      assert.match(help, /1 из 5 зарядов/); assert.match(help, /Удерживайте ПКМ/); assert.match(help, /пока кнопка зажата/); assert.match(help, /Отпустили/);
      assert.doesNotMatch(help, /0,55|2,75/, 'в справке осталось время зарядки');
    } else {
      assert.match(help, /1 of 5 charges/); assert.match(help, /Hold right click/); assert.match(help, /while the button is held/); assert.match(help, /Release/);
      assert.doesNotMatch(help, /0\.55|2\.75/, 'help still mentions charge timing');
    }
  }
});

test('smoke: электрическая мухобойка — 5 зарядов, электроудар, удержание ПКМ и сохранение заряда', async () => {
  await startHunt();
  await waitFor(async () => page.ev('!!document.querySelector(".bug-swatter .bug-led")'), { message: 'handle LEDs' });
  const energyExpr = 'JSON.stringify((function(){var r=window.BUGS.state.runtime;var sw=document.querySelector(".bug-swatter");var leds=sw?[].slice.call(sw.querySelectorAll(".bug-led")):[];var rings=leds.map(function(l){var g=l.querySelector(".bug-led-ring");return g?{da:g.style.strokeDasharray||"",op:getComputedStyle(g).opacity}:null;});return {energy:r.energy,max:r.energyMax,charging:!!r.charging,floating:!!document.querySelector(".bug-charge"),leds:leds.length,on:leds.filter(function(l){return l.classList.contains("is-on");}).length,filling:leds.filter(function(l){return l.classList.contains("is-charging");}).length,cls:sw?sw.className:"",swatter:!!(sw&&sw.classList.contains("is-charging")),anim:sw?getComputedStyle(sw.querySelector("svg")).animationName:"",label:sw?sw.getAttribute("aria-label"):"",swFilter:sw?getComputedStyle(sw).filter:"",ledFill:leds[0]?getComputedStyle(leds[0].querySelector(".bug-led-core")).fill:"",ledGlow:leds[0]?getComputedStyle(leds[0].querySelector(".bug-led-glow")).opacity:"",rings:rings,size:sw?{w:sw.getBoundingClientRect().width,h:sw.getBoundingClientRect().height}:null,ledsInside:sw?leds.every(function(l){var q=l.getBoundingClientRect(),b=sw.getBoundingClientRect();return q.left>=b.left-1&&q.right<=b.right+1&&q.top>=b.top-1&&q.bottom<=b.bottom+1;}):false,ledRects:leds.map(function(l){var q=l.getBoundingClientRect();return {w:q.width,h:q.height};})};})())';
  let e = await page.evj(energyExpr);
  assert.equal(e.energy, 5); assert.equal(e.max, 5); assert.equal(e.charging, false);
  assert.equal(e.floating, false, "плавающий индикатор .bug-charge должен быть удалён");
  assert.equal(e.leds, 5, "на рукояти должно быть 5 LED"); assert.equal(e.on, 5); assert.equal(e.filling, 0);
  assert.equal(e.swatter, false); assert.equal(e.ledsInside, true, "LED вышли за пределы мухобойки");
  assert.ok(e.size.w >= 90 && e.size.h >= 166, "мухобойка не увеличена: " + JSON.stringify(e.size));
  assert.ok(e.ledRects.every((q) => q.w >= 3 && q.h >= 3), "LED слишком мелкие: " + JSON.stringify(e.ledRects));
  assert.match(e.label, /5/);

  // Геометрия новой мухобойки: полупрозрачная решётка, тонкая длинная шейка, LED в рукояти.
  const art = await page.evj('JSON.stringify((function(){var s=document.querySelector(".bug-swatter svg");var mesh=s.querySelector("#swatMesh");var stops=mesh?[].slice.call(mesh.querySelectorAll("stop")).map(function(x){return parseFloat(x.getAttribute("stop-opacity"));}):[];var nb=s.querySelector("#swatNeckHandle > path").getBBox();var hb=s.querySelector("#swatHead").getBBox();var grid=s.querySelector("#swatHead g g");var leds=[].slice.call(s.querySelectorAll(".bug-led")).map(function(l){var q=l.getBoundingClientRect ? l.querySelector(".bug-led-core").getBBox() : null;return {x:q.x+q.width/2,y:q.y+q.height/2};});return {stops:stops,viewBox:s.getAttribute("viewBox"),head:{w:hb.width,h:hb.height,b:hb.y+hb.height},neck:{w:nb.width,h:nb.height},gridOpacity:parseFloat(getComputedStyle(grid).opacity),leds:leds,ledSize:s.querySelector(".bug-led-core").getBBox().width};})())');
  assert.equal(art.viewBox, "0 0 92 168");
  assert.ok(art.stops.length >= 2 && art.stops.every((v) => v > 0 && v < 0.6), "сетка не полупрозрачная: " + art.stops);
  assert.ok(art.gridOpacity > 0 && art.gridOpacity < 0.7, "линии решётки не полупрозрачные: " + art.gridOpacity);
  assert.ok(art.neck.h / art.neck.w > 2.0, "шейка не тонкая и длинная: " + JSON.stringify(art.neck));
  assert.ok(art.leds.length === 5 && art.leds.every((q) => q.y > art.head.b), "LED не на рукояти: " + JSON.stringify(art.leds));
  assert.ok(art.ledSize >= 3, "ядро LED слишком мелкое: " + art.ledSize);

  // Удар: к золотой волне добавляются тонкие молнии (не замкнутые кольца); после анимации DOM чист.
  await page.clickAt(720, 430);
  await waitFor(async () => page.ev('document.querySelectorAll(".bug-shock").length > 0'), { timeout: 1200, interval: 25, message: 'electric shock wave after swing' });
  const shock = await page.evj('JSON.stringify((function(){var a=[].slice.call(document.querySelectorAll(".bug-shock"));return {n:a.length,paths:a.map(function(e){return e.querySelectorAll("path").length;}),ds:a.map(function(e){return [].slice.call(e.querySelectorAll("path")).map(function(p){return p.getAttribute("d");});}),anim:a.map(function(e){return getComputedStyle(e).animationName;}),pathAnim:a[0]?getComputedStyle(a[0].querySelector("path")).animationName:null,strokeW:a[0]?parseFloat(getComputedStyle(a[0].querySelector("path")).strokeWidth):null,z:a[0]?getComputedStyle(a[0]).zIndex:null,pe:a[0]?getComputedStyle(a[0]).pointerEvents:null,stroke:a[0]?getComputedStyle(a[0].querySelector("path")).stroke:null};})())');
  assert.ok(shock.n >= 1 && shock.n <= 2, "электрических волн: " + shock.n);
  assert.ok(shock.paths.every((n) => n >= 4), "в волне слишком мало тонких молний: " + JSON.stringify(shock.paths));
  assert.ok(shock.ds.every((ds) => ds.every((d) => /^M/.test(d) && d.length > 25 && !/Z/i.test(d))), "разряд не должен быть замкнутым кольцом");
  assert.match(String(shock.pathAnim), /bug-bolt-draw/, "анимация рисования молнии не запущена: " + shock.pathAnim);
  assert.ok(shock.strokeW > 0 && shock.strokeW < 2, "молния должна быть тонкой: " + shock.strokeW);
  assert.ok(shock.anim.some((n) => /bug-shock/.test(n)), "анимация разряда не запущена: " + shock.anim.join(","));
  assert.equal(shock.z, "3004"); assert.equal(shock.pe, "none"); assert.notEqual(shock.stroke, "none");
  await waitFor(async () => page.ev('document.querySelectorAll(".bug-shock").length === 0'), { timeout: 2000, interval: 50, message: 'shock waves removed' });
  assert.equal(await page.ev('window.BUGS.state.runtime.energy'), 4, 'первый удар должен списать ровно 1 заряд');

  // Добираем оставшиеся 4 удара: батарея пуста, шестой клик — сухой.
  for (let i = 0; i < 4; i++) { await page.clickAt(720, 430); await sleep(60); }
  e = await page.evj(energyExpr);
  assert.equal(e.energy, 0); assert.equal(e.on, 0); assert.equal(e.charging, false); assert.match(e.cls, /is-empty/);
  await sleep(220); // ждём завершения fade-in подсказки
  // v69: на первую разрядку рядом с мухобойкой появляется красная подсказка.
  const hintExpr = 'JSON.stringify((function(){var h=document.querySelector(".bug-empty-hint");if(!h)return null;var r=h.getBoundingClientRect(),s=document.querySelector(".bug-swatter").getBoundingClientRect();var gx=Math.max(0,Math.max(s.left-r.right,r.left-s.right));var gy=Math.max(0,Math.max(s.top-r.bottom,r.top-s.bottom));return {text:h.innerText,vis:h.classList.contains("is-visible"),hidden:h.getAttribute("aria-hidden"),color:getComputedStyle(h).color,opacity:getComputedStyle(h).opacity,gap:Math.hypot(gx,gy),l:r.left,t:r.top,r:r.right,b:r.bottom,vw:innerWidth,vh:innerHeight};})())';
  let hint = await page.evj(hintExpr);
  assert.ok(hint, 'нет элемента подсказки .bug-empty-hint');
  assert.equal(hint.vis, true, 'подсказка не появилась на первую разрядку'); assert.equal(hint.hidden, 'false');
  assert.match(hint.text, /Удерживайте ПКМ/); assert.match(hint.text, /зарядить/);
  assert.equal(hint.color, 'rgb(248, 113, 113)', 'подсказка не красная: ' + hint.color);
  assert.ok(parseFloat(hint.opacity) > 0.95, 'подсказка не видна: opacity=' + hint.opacity);
  assert.ok(hint.gap <= 16, 'подсказка не рядом с мухобойкой: gap=' + hint.gap);
  assert.ok(hint.l >= 0 && hint.t >= 0 && hint.r <= hint.vw && hint.b <= hint.vh, 'подсказка вне экрана: ' + JSON.stringify(hint));
  await page.clickAt(720, 430);
  await sleep(40);
  e = await page.evj(energyExpr);
  assert.equal(e.energy, 0); assert.match(e.cls, /is-denied/);
  // v68: клик без заряда — индикация как при зарядке, но красная: свечение, красные LED, пульс.
  assert.match(e.anim, /bug-swatter-deny/, 'нет красной анимации отказа: ' + e.anim);
  assert.match(e.swFilter, /rgba?\(248, 113, 113|rgba?\(239, 68, 68/, 'нет красного свечения мухобойки: ' + e.swFilter);
  assert.equal(e.ledFill, 'rgb(239, 68, 68)', 'LED при отказе не красные: ' + e.ledFill);
  assert.ok(parseFloat(e.ledGlow) > 0.3, 'красное свечение LED не включено: ' + e.ledGlow);
  // Пассивного накопления нет: без удержания ПКМ заряд остаётся нулевым.
  // (550 мс > 420 мс индикации отказа — к этому моменту класс is-denied уже снят.)
  hint = await page.evj(hintExpr);
  assert.equal(hint.vis, true, 'подсказка должна оставаться видимой и после первого сухого клика');
  await sleep(550);
  e = await page.evj(energyExpr);
  assert.equal(e.energy, 0); assert.equal(e.charging, false);

  // Удерживаем ПКМ: зарядка идёт; ЛКМ в это время не бьёт.
  await page.rightDownAt(720, 430);
  await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1200, interval: 30, message: 'charging started by holding RMB' });
  hint = await page.evj(hintExpr);
  assert.equal(hint.vis, false, 'подсказка не скрылась, когда игрок начал заряжать');
  assert.equal(hint.hidden, 'true');
  await sleep(170); // даём прогрессу следующего LED набрать заметную дугу
  e = await page.evj(energyExpr);
  assert.match(e.cls, /is-charging/); assert.equal(e.swatter, true); assert.notEqual(e.anim, 'none'); assert.equal(e.filling, 1);
  const partial = parseFloat(e.rings[e.energy].da);
  assert.ok(partial > 0, 'дуга прогресса следующего LED не рисуется: ' + JSON.stringify(e.rings));
  assert.ok(e.rings[e.energy].op !== '0', 'кольцо прогресса скрыто');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.energy >= 1'), { timeout: 2200, interval: 30, message: 'first charge segment' });
  e = await page.evj(energyExpr);
  assert.equal(e.energy, 1); assert.equal(e.on, 1); assert.equal(e.charging, true);
  await page.clickAt(720, 430);
  await sleep(30);
  e = await page.evj(energyExpr);
  assert.equal(e.energy, 1); assert.equal(e.charging, true); assert.equal(e.on, 1);

  // Отпускаем ПКМ: набранный заряд сохраняется, зарядка и анимация останавливаются.
  await page.rightUpAt(720, 430);
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging'), { timeout: 600, interval: 30, message: 'charge stopped on release' });
  e = await page.evj(energyExpr);
  assert.ok(e.energy >= 1 && e.energy < 5, 'после отпускания заряд=' + e.energy);
  const kept = e.energy;
  assert.equal(e.on, kept); assert.equal(e.charging, false); assert.equal(e.filling, 0);
  assert.equal(e.swatter, false); assert.doesNotMatch(e.cls, /is-charging/); assert.equal(e.filling, 0);
  assert.ok(e.rings.every((r) => r.da === '' || parseFloat(r.da) === 0), 'прогресс LED не сброшен после отпускания: ' + JSON.stringify(e.rings));
  await sleep(750);
  e = await page.evj(energyExpr);
  assert.equal(e.energy, kept, 'заряд изменился без удержания ПКМ'); assert.equal(e.charging, false); assert.equal(e.filling, 0);

  // Повторное удержание продолжает с сохранённых зарядов до полной батареи.
  const tResume = Date.now();
  await page.rightDownAt(720, 430);
  await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1000, interval: 30, message: 'resume charging' });
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy === 5'), { timeout: 4500, interval: 40, message: 'battery full after resume' });
  const resumeMs = Date.now() - tResume;
  const expectResume = (5 - kept) * 550;
  assert.ok(resumeMs >= expectResume - 180 && resumeMs < expectResume + 1800, 'добор ' + kept + '→5 занял ' + resumeMs + ' мс (ожидалось ~' + expectResume + ')');
  await page.rightUpAt(720, 430);
  e = await page.evj(energyExpr);
  assert.equal(e.on, 5); assert.equal(e.filling, 0); assert.equal(e.swatter, false);

  // Полная зарядка с нуля при непрерывном удержании — ~2,75 с.
  for (let i = 0; i < 5; i++) { await page.clickAt(720, 430); await sleep(60); }
  assert.equal(await page.ev('window.BUGS.state.runtime.energy'), 0);
  const tFull = Date.now();
  await page.rightDownAt(720, 430);
  await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1000, interval: 30, message: 'full charge started' });
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy === 5'), { timeout: 4500, interval: 50, message: 'empty battery fully charged' });
  const fullMs = Date.now() - tFull;
  assert.ok(fullMs >= 2600 && fullMs < 4200, 'полная зарядка с нуля заняла ' + fullMs + ' мс (ожидалось ~2750)');
  await page.rightUpAt(720, 430);

  // Пауза-подсказка замораживает зарядку, а после закрытия она продолжается, пока ПКМ зажата.
  for (let i = 0; i < 5; i++) { await page.clickAt(720, 430); await sleep(60); }
  assert.equal(await page.ev('window.BUGS.state.runtime.energy'), 0);
  hint = await page.evj(hintExpr);
  assert.equal(hint.vis, false, 'подсказка не должна повторяться на второй разрядке');
  await page.rightDownAt(720, 430);
  await waitFor(async () => page.ev('window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy >= 1'), { timeout: 2500, interval: 30, message: 'charge before pause' });
  await page.ev('document.querySelector(".bug-note-help-btn").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.paused && document.querySelector(".bug-hud-bottom").classList.contains("is-help-open")'), { message: 'help opened during charge' });
  const frozen = await page.ev('window.BUGS.state.runtime.energy');
  await sleep(900);
  assert.equal(await page.ev('window.BUGS.state.runtime.energy'), frozen, 'зарядка шла на паузе');
  assert.equal(await page.ev('window.BUGS.state.runtime.charging'), true, 'пауза сбросила зарядку');
  await page.ev('document.querySelector(".bug-note-help-btn").click()');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.paused'), { message: 'help closed' });
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy === 5'), { timeout: 4000, interval: 50, message: 'charge resumed after pause' });
  await page.rightUpAt(720, 430);
  e = await page.evj(energyExpr);
  assert.equal(e.on, 5); assert.equal(e.swatter, false);
});

test('smoke: полный проход 10/10, «Ещё раз» и повторный выход без утечки стилей', async () => {
  await page.ev('document.body.style.setProperty("overflow","clip","important")');
  await startHunt();
  // v68: все жуки увеличены на 35% относительно прежних 36px. Проверяем ширины
  // стартовых жуков: 0.8/0.9/1.0 × BASE 48.6 = 38.9/43.7/48.6 px.
  const mobSizes = await page.evj('JSON.stringify(Array.from(document.querySelectorAll(".bug:not(.bug-boss)")).map(function(b){return b.getBoundingClientRect().width;}))');
  assert.ok(mobSizes.length >= 5, 'на старте мало жуков для проверки размеров: ' + mobSizes.length);
  assert.ok(mobSizes.every((w) => w >= 38.5 && w <= 49), 'размеры стартовых жуков вне ожидаемых 38.9–48.6px: ' + JSON.stringify(mobSizes));
  assert.ok(mobSizes.some((w) => w >= 47), 'крупные жуки не увеличены до 48.6px: ' + JSON.stringify(mobSizes));
  let s = await page.evj(snapshotExpr);
  let bossMax = s.bossW || 0;
  let clicks = 0;
  for (let it = 0; it < 1200 && s.size < 10 && !s.completed; it++) {
    // Обновляем снимок на КАЖДОЙ итерации: после последнего удара босс исчезает,
    // кандидатов 0, а финальный resolve приходит по таймеру.
    s = await page.evj(snapshotExpr);
    if (s.bossW > bossMax) bossMax = s.bossW;
    if (s.size >= 10 || s.completed) break;
    let cs = await page.evj(candidateExpr);
    cs = cs.filter((c) => c.top && c.pe !== 'none' && c.op !== '0' && !(c.boss && !c.vul));
    if (!cs.length) { await sleep(80); continue; }
    cs.sort((a, b) => (a.role === 'half' ? -1 : 0) - (b.role === 'half' ? -1 : 0) || (a.role === 'extra' ? 1 : 0) - (b.role === 'extra' ? 1 : 0));
    const c = cs[0];
    // v66: батарея на 5 ударов. При нуле заряда удерживаем ПКМ до полной
    // зарядки, отпускаем и заново выбираем цель (жуки успели сдвинуться).
    const en = await page.evj('JSON.stringify({energy:window.BUGS.state.runtime.energy,charging:!!window.BUGS.state.runtime.charging})');
    if (en.energy <= 0) {
      await page.rightDownAt(c.x, c.y);
      await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1500, message: 'recharge started' });
      await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy === 5'), { timeout: 6000, message: 'battery recharged' });
      await page.rightUpAt(c.x, c.y);
      await sleep(50);
      continue;
    }
    await page.clickAt(c.x, c.y); clicks++;
    await sleep(150);
    s = await page.evj(snapshotExpr);
    if (s.bossW > bossMax) bossMax = s.bossW;
    if (s.size >= 10 || s.completed) break;
    await sleep(30);
  }
  assert.equal(s.size, 10, 'поймано не 10');
  assert.equal(s.completed, true, 'не завершилось');
  // Босс: раунды 1/2/3 — 58.3/66.1/74.8px, рост перед взрывом до 89.9px (1.2/1.36/1.54/1.85 × 48.6).
  assert.ok(bossMax >= 66 && bossMax <= 150, 'ширина босса вне ожидаемого диапазона 66–150px: ' + bossMax);
  assert.ok(clicks >= 10 && clicks < 100, 'clicks=' + clicks);
  assert.equal(await page.ev('document.querySelector(".bug-timer").textContent.length > 0'), true);
  await page.ev('document.querySelector(".bug-again").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive && !window.BUGS.state.runtime.completed && window.BUGS.state.runtime.caught.size === 0 && window.BUGS.overlay.getBugs().length > 0'), { timeout: 8000, message: 'Play again restarted hunt' });
  assert.equal(await page.ev('document.body.style.overflow'), 'hidden', 'после рестарта фон снова заблокирован');
  assert.equal(await page.ev('window.BUGS.state.runtime.intro'), false, 'рестарт без интро');
  assert.equal(await page.ev('window.BUGS.state.runtime.energy'), 5, 'рестарт начинается с полной батареей');
  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { message: 'exit after replay' });
  await waitFor(async () => page.ev('document.body.style.getPropertyValue("overflow") === "clip"'), { message: 'overflow restored after replay' });
  assert.equal(await page.ev('document.body.style.getPropertyPriority("overflow")'), 'important');
  await page.ev('document.body.style.removeProperty("overflow")');
  assert.deepEqual(page.exceptions, [], 'JS exceptions: ' + page.exceptions.join(' | '));
  assert.deepEqual(page.consoleErrors, [], 'console errors: ' + page.consoleErrors.join(' | '));
});

test('smoke: босс по раундам — размеры BOSS_SIZES, одинаковый масштаб клонов и широкое распределение без перекрытий', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;
  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (boss spread)' });
  await startHunt();

  async function ensureEnergy() {
    const en = await page.evj('JSON.stringify({e:window.BUGS.state.runtime.energy,c:window.BUGS.state.runtime.charging})');
    if (en.e <= 0 || en.c) {
      if (!en.c) await page.rightDownAt(700, 450);
      await waitFor(async () => page.ev('window.BUGS.state.runtime.energy === 5 && !window.BUGS.state.runtime.charging'), { timeout: 9000, message: 'boss test recharge' });
      await page.rightUpAt(700, 450);
      await sleep(60);
    }
  }

  for (let it = 0; it < 800; it++) {
    if (await page.ev('window.BUGS.state.runtime.caught.size >= 9')) break;
    await ensureEnergy();
    let cs = await page.evj(candidateExpr);
    cs = cs.filter((c) => !c.boss && (c.role === 'normal' || c.role === 'half') && c.top && c.pe !== 'none' && c.op !== '0');
    cs.sort((a, b) => (a.role === 'half' ? -1 : 0) - (b.role === 'half' ? -1 : 0));
    if (!cs.length) { await sleep(90); continue; }
    await page.clickAt(cs[0].x, cs[0].y);
    await sleep(140);
  }
  await waitFor(async () => page.ev('window.BUGS.overlay.getBugs().some(b => b.boss && b.boss.phase === "vulnerable")'), { timeout: 15000, message: 'boss wave 1 vulnerable' });

  const bossInfoExpr = `JSON.stringify((function(){
    var ov = window.BUGS.overlay;
    var b = ov.getBugs().find(function(x){ return x.boss; });
    if (!b) return null;
    var clones = ov.getBugs().filter(function(x){ return x.role === 'clone'; });
    var maxNormal = Math.max.apply(null, window.BUGS.config.bugs.filter(function(c){ return c.behavior !== 'boss'; }).map(function(c){ return c.size; }));
    return {
      round: b.boss.round, phase: b.boss.phase, scale: b.scale,
      effSize: b.cfg.size * b.scale, bossW: b.el.getBoundingClientRect().width,
      barsW: b.barsEl ? parseFloat(getComputedStyle(b.barsEl).width) : 0,
      maxNormal: maxNormal,
      clones: clones.map(function(c){ return { scale: c.scale, effSize: c.cfg.size * c.scale, w: c.el.getBoundingClientRect().width }; })
    };
  })())`;

  async function advanceToRound(round) {
    const clonesN = round - 1 === 0 ? 0 : round;
    const pred = `(function(){var b=window.BUGS.overlay.getBugs().find(x=>x.boss);return !!(b&&b.boss.round===${round}&&b.boss.phase==='vulnerable'&&(b.boss.repDone||${round}===1)&&window.BUGS.overlay.getBugs().filter(x=>x.role==='clone').length===${clonesN});})()`;
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (await page.ev(pred)) return;
      const hit = await page.ev(`(function(){
        var b = window.BUGS.overlay.getBugs().find(function(x){ return x.boss; });
        if (!b || b.boss.phase !== 'vulnerable' || b.boss.round >= ${round}) return false;
        var r = b.el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        var e = document.elementFromPoint(x, y);
        return (e && (e === b.el || b.el.contains(e))) ? { x: x, y: y } : false;
      })()`);
      if (hit) {
        await ensureEnergy();
        await page.clickAt(hit.x, hit.y);
        await sleep(180);
      } else {
        await sleep(70);
      }
    }
    throw new Error('timeout advancing to boss round ' + round + ': ' + (await page.ev(bossInfoExpr)));
  }

  const wave1 = await page.evj(bossInfoExpr);
  await advanceToRound(2);
  const wave2 = await page.evj(bossInfoExpr);
  await advanceToRound(3);
  const wave3 = await page.evj(bossInfoExpr);

  const spread = await page.evj(`(async function(){
    var ov = window.BUGS.overlay, W = innerWidth, H = innerHeight;
    var waypoints = [[0.2,0.25],[0.8,0.25],[0.8,0.75],[0.2,0.75],[0.5,0.5],[0.35,0.2],[0.7,0.65]];
    var cx = W / 2, cy = H / 2;
    function moveCursor() {
      var el = performance.now() - t0;
      var p = waypoints[Math.floor(el / 1800) % waypoints.length];
      var tx = p[0] * W, ty = p[1] * H, dx = tx - cx, dy = ty - cy, d = Math.hypot(dx, dy) || 1;
      var step = Math.min(d, 28);
      cx += dx / d * step; cy += dy / d * step;
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: cx, clientY: cy, bubbles: true }));
    }
    var t0 = performance.now(), frames = 0;
    var sumMeanPair = 0, sumMinPair = 0, sumBoxArea = 0, minGap = 1e9, minPairEver = 1e9;
    var zoneBad = 0, hudBad = 0, cloneScaleMismatch = 0;
    var curTimer = setInterval(moveCursor, 50);
    moveCursor();
    await new Promise(function(resolve){
      function tick(){
        frames++;
        var boss = ov.getBugs().find(function(x){ return x.boss; });
        var all = ov.getBugs().filter(function(b){ return (b.boss || b.role === 'clone') && b.el && b.el.isConnected; });
        if (boss) {
          for (var c = 0; c < all.length; c++) if (all[c].role === 'clone' && all[c].scale !== boss.scale) cloneScaleMismatch++;
        }
        var minD = 1e9, xs = [], ys = [];
        for (var i = 0; i < all.length; i++) {
          var a = all[i];
          xs.push(a.x); ys.push(a.y);
          var rx = W * 0.38, ry = H * 0.34;
          if (a.x < W / 2 - rx - 3 || a.x > W / 2 + rx + 3 || a.y < H / 2 - ry - 3 || a.y > H / 2 + ry + 3) zoneBad++;
          var hz = window.BUGS.hudZone;
          if (hz && a.x > hz.left - 2 && a.x < hz.right + 2 && a.y > hz.top - 2 && a.y < hz.bottom + 2) hudBad++;
          for (var j = i + 1; j < all.length; j++) {
            var b = all[j], d = Math.hypot(a.x - b.x, a.y - b.y);
            var gap = d - (ov.bodySeparationRadius(a) + ov.bodySeparationRadius(b));
            if (gap < minGap) minGap = gap;
            if (d < minD) minD = d;
            if (d < minPairEver) minPairEver = d;
          }
        }
        if (all.length >= 2) {
          var sumP = 0, nP = 0;
          for (var q = 0; q < all.length; q++) for (var r = q + 1; r < all.length; r++) { sumP += Math.hypot(all[q].x - all[r].x, all[q].y - all[r].y); nP++; }
          sumMeanPair += sumP / nP; sumMinPair += minD;
          sumBoxArea += ((Math.max.apply(null, xs) - Math.min.apply(null, xs)) * (Math.max.apply(null, ys) - Math.min.apply(null, ys))) / (W * H);
        }
        if (performance.now() - t0 < 7000) requestAnimationFrame(tick); else resolve();
      }
      requestAnimationFrame(tick);
    });
    clearInterval(curTimer);
    var n = frames || 1;
    return JSON.stringify({
      frames: frames, meanPairDist: +(sumMeanPair / n).toFixed(1), minPairDistAvg: +(sumMinPair / n).toFixed(1),
      minPairDistEver: +minPairEver.toFixed(1), minGap: +minGap.toFixed(2),
      meanBBoxAreaSharePct: +(100 * sumBoxArea / n).toFixed(2),
      zoneBad: zoneBad, hudBad: hudBad, cloneScaleMismatch: cloneScaleMismatch,
      scale: ov.getBugs().find(function(x){ return x.boss; }).scale
    });
  })()`);

  const rounds = [wave1, wave2, wave3];
  const expectedSizes = [1.2, 1.36, 1.54];
  const expectedBars = [76, 96, 116];
  rounds.forEach((r, i) => {
    assert.ok(r, 'волна ' + (i + 1) + ' присутствует');
    assert.ok(Math.abs(r.effSize - expectedSizes[i]) < 1e-6, 'волна ' + (i + 1) + ' effSize=' + r.effSize + ', ожидался ' + expectedSizes[i]);
    assert.ok(Math.abs(r.bossW - expectedSizes[i] * 48.6) < 1, 'волна ' + (i + 1) + ' ширина ' + r.bossW);
    assert.ok(Math.abs(r.barsW - expectedBars[i]) < 0.5, 'волна ' + (i + 1) + ' ширина полосы ' + r.barsW + ' вместо ' + expectedBars[i]);
    if (i === 0) assert.ok(r.effSize > r.maxNormal, 'босс 1-й волны (' + r.effSize + ') крупнее max обычных (' + r.maxNormal + ')');
    else {
      assert.ok(r.effSize > rounds[i - 1].effSize, 'размер строго растёт по волнам');
      assert.equal(r.clones.length, i + 1, 'число клонов на волне ' + (i + 1));
      r.clones.forEach((c) => {
        assert.equal(c.scale, r.scale, 'scale клона строго равен boss.scale');
        assert.ok(Math.abs(c.w - r.bossW) < 0.5, 'ширина клона совпадает с боссом: ' + c.w + ' vs ' + r.bossW);
      });
    }
  });

  const vpScale = await page.ev('Math.hypot(innerWidth, innerHeight) / Math.hypot(1440, 900)');
  assert.ok(vpScale > 0, 'viewport scale валиден');
  assert.equal(spread.zoneBad, 0, 'босс/клоны остаются в расширенной центральной зоне');
  assert.equal(spread.hudBad, 0, 'босс/клоны не заходят под HUD');
  assert.equal(spread.cloneScaleMismatch, 0, 'клоны сохраняют масштаб босса во время распределения');
  assert.ok(spread.minGap >= 0, 'панцири босса и клонов не перекрываются: minGap=' + spread.minGap + ', minPairDistEver=' + spread.minPairDistEver);
  assert.ok(spread.meanPairDist >= 350 * vpScale, 'волна 3 распределена по зоне: meanPairDist=' + spread.meanPairDist);
  assert.ok(spread.minPairDistAvg >= 140 * vpScale, 'волна 3 не сбивается в ближайшую кучу: minPairDistAvg=' + spread.minPairDistAvg);
  assert.ok(spread.meanBBoxAreaSharePct >= 9, 'bbox группы волны 3 покрывает заметную часть зоны: ' + spread.meanBBoxAreaSharePct + '%');
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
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

test('smoke: переход разделов — виртуальный скролл, blur и transform сохранены, финал на месте', async () => {
  // Полный профиль: на медленных headless-кадрах авто-монитор иначе успевает
  // включить perf-lite, и последующий переход становится мгновенным.
  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('typeof window.__deckGoTo === "function"'), { message: 'deck API' });
  await page.ev('window.__deckScrolls = 0; window.addEventListener("scroll", function(){ if (window.__deckTween) window.__deckScrolls++; }, { passive: true }); 1');
  await page.ev('window.__deckGoTo(3)');
  await sleep(280);
  const mid = await page.evj(`JSON.stringify((function(){
    var m = document.getElementById("mainContent"), t = document.getElementById("deckTrack"), h = document.getElementById("hero");
    return {
      tw: !!window.__deckTween, y: window.scrollY, virtualY: window.__deckVirtualY,
      fixed: getComputedStyle(m).position, filter: m.style.filter,
      fromFilter: h.style.filter, track: getComputedStyle(t).transform,
      trackAnim: t.getAnimations().some(function(a){ return a.playState === "running"; }),
      scrolls: window.__deckScrolls, cls: document.documentElement.className,
      vpnVis: getComputedStyle(document.getElementById("vpnInlinePhone")).visibility,
      target: document.querySelectorAll(".landing-section")[3].offsetTop
    };
  })())`);
  assert.equal(mid.tw, true);
  assert.equal(mid.y, 0, 'scrollY заморожен на время перехода');
  assert.ok(mid.virtualY > 0 && mid.virtualY < mid.target, 'виртуальная позиция едет');
  assert.equal(mid.fixed, 'fixed');
  assert.match(mid.filter, /^blur\(/, 'общий blur дальнего прыжка сохранён');
  assert.match(mid.fromFilter, /^blur\(/, 'blur уходящей секции сохранён');
  assert.notEqual(mid.track, 'none', 'трек едет transform-ом');
  assert.equal(mid.trackAnim, true, 'у трека запущена WAAPI-анимация');
  assert.equal(mid.scrolls, 0, 'scroll-событий во время твина нет');
  assert.match(mid.cls, /deck-tween/);
  assert.match(mid.cls, /deck-skip-work/, 'при пролёте мимо #work ставится deck-skip-work');
  assert.equal(mid.vpnVis, 'hidden', 'VPN-iframe скрыт, пока переход пролетает мимо #work');
  await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'конец перехода' });
  await sleep(100);
  const end = await page.evj(`JSON.stringify((function(){
    var m = document.getElementById("mainContent");
    return {
      y: window.scrollY, target: document.querySelectorAll(".landing-section")[3].offsetTop,
      fixed: getComputedStyle(m).position, filter: m.style.filter, track: document.getElementById("deckTrack").style.transform,
      bodyMin: document.body.style.minHeight, cls: document.documentElement.className,
      scrolls: window.__deckScrolls, virtualY: window.__deckVirtualY,
      active: (document.querySelector(".nav-menu .nav-link.active") || {}).getAttribute("href"),
      heroFilter: document.getElementById("hero").style.filter, mainW: m.style.width, mainTop: m.style.top
      ,vpnVis: getComputedStyle(document.getElementById("vpnInlinePhone")).visibility
    };
  })())`);
  assert.equal(end.y, end.target);
  assert.equal(end.fixed, 'static');
  assert.equal(end.filter, ''); assert.equal(end.heroFilter, ''); assert.equal(end.track, '');
  assert.equal(end.bodyMin, ''); assert.equal(end.mainW, ''); assert.equal(end.mainTop, '');
  assert.equal(end.virtualY, null);
  assert.equal(end.scrolls, 0, 'scrollTo в конце не должен считаться событием твина');
  assert.ok(!/deck-tween|snap-off|nav-syncing|deck-skip-work/.test(end.cls));
  assert.equal(end.active, '#projects');
  assert.equal(end.vpnVis, 'visible', 'после перехода VPN-iframe снова видим');

  // Переход, который заканчивается на #work, iframe не прячет: он и есть цель перехода.
  await page.ev('window.__deckGoTo(5)');
  await sleep(250);
  const toWork = await page.evj('JSON.stringify({ tw: !!window.__deckTween, skip: document.documentElement.classList.contains("deck-skip-work"), vpnVis: getComputedStyle(document.getElementById("vpnInlinePhone")).visibility })');
  assert.equal(toWork.tw, true);
  assert.equal(toWork.skip, false, 'переход на #work не ставит deck-skip-work');
  assert.equal(toWork.vpnVis, 'visible', 'iframe видим при переходе на #work');
  await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'конец перехода на #work' });
  assert.deepEqual(page.exceptions, []);
  assert.deepEqual(page.consoleErrors, []);
});


test('smoke: fx-low показывает постер вместо inline-iframe, живое демо — в оверлее в vd-lite', async () => {
  await page.navigate(url + '&fx=low');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (fx=low)' });
  await waitFor(async () => page.ev('document.documentElement.classList.contains("fx-low")'), { message: 'fx-low class' });
  await waitFor(async () => page.ev('(function(){var p=document.getElementById("vpnPoster");return p && p.complete && p.naturalWidth > 0;})()'), { message: 'poster loaded' });
  const initial = await page.evj(`JSON.stringify((function(){
    var f = document.getElementById('vpnInlinePhone'), p = document.getElementById('vpnPoster');
    return {
      src: f.getAttribute('src'), display: getComputedStyle(f).display,
      href: f.contentWindow ? f.contentWindow.location.href : '',
      posterDisplay: getComputedStyle(p).display, posterSrc: p.getAttribute('src')
    };
  })())`);
  assert.equal(initial.src, 'about:blank', 'inline-iframe разгружен в fx-low');
  assert.equal(initial.href, 'about:blank');
  assert.equal(initial.display, 'none');
  assert.equal(initial.posterDisplay, 'block');
  assert.equal(await page.ev('getComputedStyle(document.getElementById("vpnPoster")).objectFit'), 'contain');
  assert.match(initial.posterSrc, /vpn-poster-ru\.webp$/);

  // Фокус внутри карточки даёт небольшое увеличение постера (как у живого превью).
  const zoomed = await page.ev('(function(){ var f=document.getElementById("vpnExpand"); f.focus({preventScroll:true}); return new Promise(function(res){ setTimeout(function(){ res(getComputedStyle(document.getElementById("vpnPoster")).transform); }, 750); }); })()');
  assert.notEqual(zoomed, 'none', 'при фокусе на карточке постер масштабируется');
  await page.ev('document.activeElement && document.activeElement.blur()');

  // Смена языка обновляет постер, но не перезагружает скрытый inline-iframe.
  await page.ev('document.querySelector(".lang-option[data-lang=en]").click()');
  await waitFor(async () => page.ev('document.documentElement.lang === "en"'), { message: 'EN language (fx=low)' });
  await waitFor(async () => page.ev('/vpn-poster-en\\.webp$/.test(document.getElementById("vpnPoster").getAttribute("src"))'), { message: 'EN poster src' });
  assert.equal(await page.ev('document.getElementById("vpnInlinePhone").getAttribute("src")'), 'about:blank');

  // Живое демо доступно в оверлее; в fx-low оно наследует vd-lite (пакет/SMIL остановлен).
  await page.ev('document.getElementById("vpnExpand").click()');
  await waitFor(async () => page.ev('document.getElementById("vpnOverlay").classList.contains("active")'), { message: 'vpn overlay open' });
  await waitFor(async () => page.ev('(function(){var fr=document.getElementById("vpnDemoFrame");var d=fr.contentDocument;return !!(d && d.readyState === "complete" && d.documentElement && d.querySelector(".vd-scene"));})()'), { timeout: 15000, message: 'overlay demo loaded' });
  await sleep(600); // даём время таймеру warmUp(450 мс) — в vd-lite он не должен создать .vd-wave
  const ov = await page.evj(`JSON.stringify((function(){
    var d = document.getElementById('vpnDemoFrame').contentDocument;
    var flow = d.querySelector('.vd-flow');
    return {
      lite: d.documentElement.classList.contains('vd-lite'),
      flowDisplay: flow ? getComputedStyle(flow).display : '',
      waves: d.querySelectorAll('.vd-wave').length,
      src: document.getElementById('vpnDemoFrame').getAttribute('src')
    };
  })())`);
  assert.match(ov.src, /vpn-demo\.html\?lang=en/);
  assert.equal(ov.lite, true, 'оверлей в fx-low получил vd-lite');
  assert.equal(ov.flowDisplay, 'none', '.vd-flow скрыт в vd-lite');
  assert.equal(ov.waves, 0, 'warmWave в vd-lite не создаёт слои волны');

  await page.key('Escape');
  await waitFor(async () => page.ev('!document.getElementById("vpnOverlay").classList.contains("active")'), { message: 'vpn overlay closed' });
  assert.deepEqual(page.exceptions, []);
  assert.deepEqual(page.consoleErrors, []);
});

test('smoke: пасхалка в fx-low — лёгкий рендер, цикл ~60 Гц без тормозного таймера, пыль на паузе, кэш measure', async () => {
  await page.navigate(url + '&fx=low');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__ && typeof window.__deckGoTo === "function"'), { timeout: 30000, message: 'bugs loader (fx=low game)' });
  assert.equal(await page.ev('document.documentElement.classList.contains("fx-low") && !document.documentElement.classList.contains("perf-lite")'), true);
  // Обёртки до старта игры: пыль должна остановиться под игровым слоем и вернуться после выхода.
  await page.ev(`(function(){
    window.__ds = { stop: 0, resume: 0, cwReads: 0 };
    var ds = window.__dustStop, dr = window.__dustResume;
    window.__dustStop = function(){ window.__ds.stop++; return ds.apply(this, arguments); };
    window.__dustResume = function(){ window.__ds.resume++; return dr.apply(this, arguments); };
    var cw = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get;
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: function(){
      if (this.classList && this.classList.contains('bug-layer')) window.__ds.cwReads++;
      return cw.call(this);
    }});
  })(); 1`);
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'bug trigger fx-low' });
  await page.ev('document.querySelector(".bug-trigger.show").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive && !!document.querySelector(".bug-intro-start")'), { message: 'bug layer fx-low' });
  await page.ev('document.querySelector(".bug-intro-start").click()');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.intro'), { message: 'hunt started fx-low' });

  const stats = await page.ev(`(function(){
    var o = window.BUGS.overlay, st = o.step, steps = 0, rafs = 0;
    o.step = function(){ steps++; return st.apply(this, arguments); };
    var t0 = performance.now();
    return new Promise(function(res){
      function f(){ rafs++; if (performance.now() - t0 < 1500) requestAnimationFrame(f); else {
        o.step = st;
        var leg = document.querySelector('.bug-layer .bug-spr-walk1') || document.querySelector('.bug-layer .bug-leg');
        res({ ratio: steps / Math.max(1, rafs), legAnim: leg ? getComputedStyle(leg).animationName : '', ds: window.__ds });
      } }
      requestAnimationFrame(f);
    });
  })()`);
  assert.ok(stats.ratio > 0.85, 'в fx-low игровой цикл должен идти на rAF без 30-Гц таймера, steps/raf=' + stats.ratio.toFixed(2));
  assert.equal(stats.legAnim, 'none', 'в fx-low покадровая анимация лапок отключена как в lite');
  assert.ok(stats.ds.stop >= 1, 'пыль за игровым столом остановлена');
  // Без кэша за 1,5 с здесь были сотни чтений; допускаем максимум единичное переизмерение по resize.
  assert.ok(stats.ds.cwReads <= 2, 'measure() читает clientWidth .bug-layer в каждом кадре — layout thrashing вернулся: ' + stats.ds.cwReads);

  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { timeout: 5000, message: 'game exited fx-low' });
  await sleep(100);
  assert.ok(await page.ev('window.__ds.resume >= 1'), 'пыль возобновлена после выхода из игры');
  assert.deepEqual(page.exceptions, []);
  assert.deepEqual(page.consoleErrors, []);
});

test('smoke: барабан в раскрытом меню при клике на дальний раздел идёт синхронно, без скачка в финале', async () => {
  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__ && typeof window.__drumFlightStart === "function"'), { timeout: 30000 });
  await page.ev(`(function(){
    // открываем барабан напрямую через API раскрытия? opened приватен — вызываем через focusin или ховер:
    var nav = document.getElementById('mainNav');
    nav.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  })(); 1`);
  await waitFor(async () => page.ev('window.__drumIsOpen && window.__drumIsOpen()'), { timeout: 5000, message: 'drum opened' });
  await sleep(400); // дождаться открытия меню
  const trace = await page.ev(`(function(){
    var nav = document.getElementById('mainNav'), links = document.querySelectorAll('.nav-menu .nav-link');
    var samples = [];
    function rec(){
      var a = -1; links.forEach(function(l, i){ if (l.classList.contains('active')) a = i; });
      samples.push({ top: parseFloat(nav.style.top) || 0, a: a, tw: !!window.__deckTween });
      if (window.__deckTween || samples.length < 5) requestAnimationFrame(rec);
    }
    requestAnimationFrame(rec);
    document.querySelector('.nav-menu .nav-link[href="#contact"]').click();
    return new Promise(function(res){ setTimeout(function(){ res(samples); }, 2000); });
  })()`);
  const twSamples = trace.filter((s) => s.tw);
  assert.ok(twSamples.length > 20, 'переход был анимированным');
  assert.ok(twSamples.some((s) => s.a > 0 && s.a < 7), 'во время перехода подсветка проходит промежуточные пункты, а не сидит на старом');
  let maxJump = 0;
  for (let i = 1; i < trace.length; i++) maxJump = Math.max(maxJump, Math.abs(trace[i].top - trace[i - 1].top));
  assert.ok(maxJump < 120, 'без скачка nav.style.top между соседними кадрами (maxJump=' + maxJump.toFixed(1) + 'px)');
  const endA = trace[trace.length - 1].a;
  assert.equal(endA, 7, 'финал — активный «Контакты»');
  await page.ev('document.activeElement && document.activeElement.blur(); window.__drumFlightEnd && window.__drumFlightEnd(); 1');
});

test('smoke: пасхалка ?fx=full сохраняет исходные эффекты, а ?fx=low использует облегчённые', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  // Полный профиль: backdrop-filter blur на вуали, stroke-dashoffset молнии и переход фильтра .bug-inner.
  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader fx=full' });
  assert.equal(await page.ev('document.documentElement.classList.contains("fx-low")'), false);
  await startHunt();
  await page.clickAt(1050, 350);
  await waitFor(async () => page.ev('document.querySelectorAll(".bug-shock").length > 0'), { timeout: 1200, interval: 25, message: 'full shock' });
  const fullSwat = await page.evj('JSON.stringify((function(){var s=document.querySelector(".bug-shock"),p=s.querySelector("path"),inner=document.querySelector(".bug-layer .bug .bug-inner");return {lite:s.classList.contains("bug-shock--lite"),anim:getComputedStyle(p).animationName,innerTr:inner?getComputedStyle(inner).transitionDuration:""};})())');
  assert.equal(fullSwat.lite, false);
  assert.match(fullSwat.anim, /bug-bolt-draw/);
  assert.equal(fullSwat.innerTr, '0.25s');
  await page.ev('document.querySelector(".bug-note-help-btn").click()');
  await waitFor(async () => page.ev('document.body.classList.contains("bugs-help")'), { message: 'full help open' });
  await sleep(150);
  const fullVeil = await page.ev('getComputedStyle(document.querySelector(".bug-finale-veil")).backdropFilter');
  assert.match(String(fullVeil), /blur\(/, 'в полном профиле blur вуали должен остаться: ' + fullVeil);
  await page.ev('document.querySelector(".bug-note-help-btn").click()');
  await waitFor(async () => page.ev('!document.body.classList.contains("bugs-help")'), { message: 'full help close' });

  // fx-low: вуаль с постоянным blur(4px) без анимации backdrop-filter, лёгкий разряд и спокойный LED-SVG.
  await page.navigate(url + '&fx=low');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader fx=low' });
  assert.equal(await page.ev('document.documentElement.classList.contains("fx-low") && !document.documentElement.classList.contains("perf-lite")'), true);
  await startHunt();
  await page.clickAt(1050, 350);
  await waitFor(async () => page.ev('document.querySelectorAll(".bug-shock").length > 0'), { timeout: 1200, interval: 25, message: 'fx-low shock' });
  const lowSwat = await page.evj('JSON.stringify((function(){var all=document.querySelectorAll(".bug-shock"),s=document.querySelector(".bug-shock--lite"),p=s&&s.querySelector("path"),inner=document.querySelector(".bug-layer .bug .bug-inner"),imp=document.querySelector(".bug-impact");return {all:all.length,lite:!!s,paths:s?s.querySelectorAll("path").length:0,pathAnim:p?getComputedStyle(p).animationName:"",pathFilter:p?getComputedStyle(p).filter:"",shockAnim:s?getComputedStyle(s).animationName:"",impAnim:imp?getComputedStyle(imp).animationName:"",innerTr:inner?getComputedStyle(inner).transitionDuration:""};})())');
  assert.equal(lowSwat.all, 1, 'в fx-low ровно одна волна разряда');
  assert.equal(lowSwat.lite, true);
  assert.ok(lowSwat.paths >= 5, 'разряд сохраняет лучи молний: ' + lowSwat.paths);
  assert.equal(lowSwat.pathAnim, 'none');
  assert.equal(lowSwat.pathFilter, 'none');
  assert.match(lowSwat.shockAnim, /bug-shock-lite/);
  assert.match(lowSwat.impAnim, /bug-impact-fxlow/);
  assert.equal(lowSwat.innerTr, '0s');

  await page.ev('document.querySelector(".bug-note-help-btn").click()');
  await waitFor(async () => page.ev('document.body.classList.contains("bugs-help")'), { message: 'fx-low help open' });
  await sleep(100);
  const lowVeil = await page.evj('JSON.stringify((function(){var cs=getComputedStyle(document.querySelector(".bug-finale-veil"));return {bf:cs.backdropFilter,tr:cs.transitionProperty,bg:cs.backgroundColor};})())');
  assert.equal(lowVeil.bf, 'blur(4px) saturate(0.85)');
  assert.doesNotMatch(String(lowVeil.tr), /backdrop-filter/, 'transition backdrop-filter в fx-low не должен анимироваться: ' + lowVeil.tr);
  const alpha = parseFloat((lowVeil.bg.match(/,\s*([\d.]+)\s*\)$/) || [])[1] || '0');
  assert.ok(alpha >= 0.5, 'вуаль fx-low должна приглушать фон плотной подложкой: ' + lowVeil.bg);
  // Сворачивание листка и закрытие справки работают
  await page.ev('document.querySelector(".bug-note-tool--fold").click()');
  assert.equal(await page.ev('document.querySelector(".bug-hud-bottom").classList.contains("is-folded")'), true);
  assert.equal(await page.ev('document.querySelector(".bug-note-help-btn").getAttribute("aria-expanded")'), 'false');
  await page.ev('document.querySelector(".bug-note-tool--fold").click()');
  assert.equal(await page.ev('document.querySelector(".bug-hud-bottom").classList.contains("is-folded")'), false);

  await page.rightDownAt(1050, 350);
  await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1200, interval: 30, message: 'fx-low charging' });
  await waitFor(async () => page.ev('(function(){var r=document.querySelector(".bug-led.is-charging .bug-led-ring");return !!(r && parseFloat(r.style.strokeDasharray) > 0);})()'), { timeout: 1500, interval: 40, message: 'fx-low charge arc' });
  const chg = await page.evj('JSON.stringify((function(){var sw=document.querySelector(".bug-swatter");return {charging:sw.classList.contains("is-charging"),svgAnim:getComputedStyle(sw.querySelector("svg")).animationName,ringFilter:getComputedStyle(document.querySelector(".bug-led-ring")).filter};})())');
  assert.equal(chg.charging, true);
  assert.equal(chg.svgAnim, 'none');
  assert.equal(chg.ringFilter, 'none');
  await page.rightUpAt(1050, 350);
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging'), { timeout: 1200, interval: 30, message: 'fx-low charging stop' });
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: колесо вниз/вверх и стрелка листают разделы через виртуальный скролл', async () => {
  await waitFor(async () => page.ev('typeof window.__deckGoTo === "function"'), { message: 'deck API' });
  const top = (i) => page.ev('document.querySelectorAll(".landing-section")[' + i + '].offsetTop');
  await page.ev('window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true, deltaMode: 0 }))');
  await sleep(250);
  assert.equal(Math.round(await page.ev('window.scrollY')), 0, 'scrollY заморожен во время колеса вниз');
  assert.equal(await page.ev('window.__deckTween === true && window.__deckVirtualY > 0'), true);
  await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'конец перехода колесом вниз' });
  assert.equal(Math.round(await page.ev('window.scrollY')), await top(1));
  assert.equal(await page.ev('(document.querySelector(".nav-menu .nav-link.active") || {}).getAttribute("href")'), '#why');

  await page.ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true }))');
  await sleep(200);
  assert.equal(Math.round(await page.ev('window.scrollY')), await top(1), 'scrollY заморожен во время стрелки');
  assert.equal(await page.ev('window.__deckTween === true'), true);
  await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'конец перехода стрелкой' });
  assert.equal(Math.round(await page.ev('window.scrollY')), await top(2));

  await page.ev('window.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true, deltaMode: 0 }))');
  await sleep(150);
  assert.equal(Math.round(await page.ev('window.scrollY')), await top(2), 'scrollY заморожен во время колеса вверх');
  assert.equal(await page.ev('window.__deckTween === true'), true);
  await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'конец перехода колесом вверх' });
  assert.equal(Math.round(await page.ev('window.scrollY')), await top(1));
  assert.deepEqual(page.exceptions, []);
  assert.deepEqual(page.consoleErrors, []);
});

test('smoke: fx-low и барабан выдерживают прерывания recenter, быстрые Home/End и resize в переходе', async () => {
  const exBefore = page.exceptions.length, errBefore = page.consoleErrors.length;
  try {
    // Прерывание animated recenter через focusin/open и быстрый open/close/syncEnd.
    await page.navigate(url + '&fx=low&scroll=native');
    await waitFor(async () => page.ev('!!window.__drumIsOpen'), { message: 'drum api' });
    const recLeak = await page.ev(`new Promise(function(res){
      var links = document.querySelectorAll('.nav-menu .nav-link');
      links.forEach(function(a, i){ a.classList.toggle('active', i === 4); });
      setTimeout(function(){
        var before = document.documentElement.classList.contains('nav-syncing');
        var nav = document.getElementById('mainNav');
        nav.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        setTimeout(function(){
          nav.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
          setTimeout(function(){
            window.__drumSyncEnd(2, false);
            setTimeout(function(){
              res({ before: before, cls: document.documentElement.className, navH: nav.style.height, menuH: document.querySelector('.nav-menu').style.height });
            }, 60);
          }, 60);
        }, 600);
      }, 60);
    })`);
    assert.equal(recLeak.before, true, 'внешняя смена active запустила recenter(true)');
    assert.equal(recLeak.navH, ''); assert.equal(recLeak.menuH, '');
    assert.doesNotMatch(recLeak.cls, /nav-syncing/);

    // Анимированный переход в fx-low: авроры снимаются с отдельных слоёв (animation:none)
    // и возвращаются с той же фазой; Home/End и resize посреди полёта не ломают твин.
    await page.navigate(url + '&fx=low');
    await waitFor(async () => page.ev('typeof window.__deckGoTo === "function"'), { message: 'deck API' });
    await sleep(500);
    await page.ev('window.__deckGoTo(3)');
    await sleep(120);
    await page.ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }))');
    await sleep(60);
    await page.ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }))');
    await sleep(40);
    const mid = await page.ev(`JSON.stringify((function(){
      return {
        tw: !!window.__deckTween, y: window.scrollY,
        aurAnim: Array.from(document.querySelectorAll('.aurora')).map(function(e){ return getComputedStyle(e).animationName; })
      };
    })())`);
    const m = JSON.parse(mid);
    assert.equal(m.tw, true, 'первый переход не сброшен ранним выходом Home');
    assert.equal(m.y, 0, 'scrollY остаётся замороженным');
    assert.ok(m.aurAnim.length > 0 && m.aurAnim.every((a) => a === 'none'), 'во время deck-tween у аврор animation:none: ' + m.aurAnim);

    await page.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 820, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => page.ev('!window.__deckTween'), { timeout: 3000, message: 'tween end after resize' });
    await sleep(150);
    const end = await page.ev(`JSON.stringify((function(){
      var main = document.getElementById('mainContent');
      return {
        y: Math.round(window.scrollY),
        targets: Array.from(document.querySelectorAll('.landing-section')).map(function(s){ return Math.round(s.offsetTop); }),
        pos: getComputedStyle(main).position, filter: main.style.filter,
        navH: document.getElementById('mainNav').style.height, menuH: document.querySelector('.nav-menu').style.height,
        cls: document.documentElement.className,
        aurAnim: Array.from(document.querySelectorAll('.aurora')).map(function(e){ return getComputedStyle(e).animationName; })
      };
    })())`);
    const e = JSON.parse(end);
    assert.equal(e.pos, 'static'); assert.equal(e.filter, '');
    assert.equal(e.navH, ''); assert.equal(e.menuH, '');
    assert.doesNotMatch(e.cls, /deck-tween|nav-syncing|deck-skip-work|snap-off/);
    assert.ok(e.targets.some((t) => Math.abs(t - e.y) <= 2), 'финальный scrollY совпадает с одним из разделов: ' + JSON.stringify(e));
    assert.ok(e.aurAnim.every((a) => /^drift-/.test(a)), 'после перехода дрейф аврор возобновлён: ' + e.aurAnim);
  } finally {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: пул частиц и очистка оверлея — старые таймеры не снимают частицы новой игры', async () => {
  const exBefore = page.exceptions.length;
  const res = await page.ev(`(async function(){
    function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
    var ov = window.BUGS.overlay, st = window.BUGS.state;
    function burst(){
      var list = ov.getBugs().filter(function(b){
        return !b.boss && b.role === 'normal' && b.cfg.behavior !== 'split' && b.cfg.behavior !== 'decoy' && b.el.style.pointerEvents !== 'none';
      });
      var b = list[0];
      if (!b) return;
      document.body.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: b.x, clientY: b.y }));
      ov.step(0.12, { x: b.x, y: b.y });
      document.body.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
    }
    try {
      st.runtime.intro = false; st.runtime.paused = false;
      ov.create(); ov.spawn();
      var t1 = performance.now();
      burst();
      await sleep(200); // частицы первой сессии живут, их таймеры истекут через ~320 мс после выхода
      ov.destroy();
      st.resetRuntime();
      ov.create(); ov.spawn();
      st.runtime.intro = false; st.runtime.paused = false;
      burst();
      var nodes2 = Array.from(document.querySelectorAll('.bug-particle'));
      // Проверяем позже срабатывания старых таймеров (t1+520), но раньше собственных (t2+520).
      await sleep(Math.max(0, t1 + 555 - performance.now()));
      var connected = nodes2.filter(function(n){ return n.isConnected; }).length;
      return { total2: nodes2.length, connected2: connected, leftInDom: document.querySelectorAll('.bug-particle').length };
    } finally {
      ov.destroy();
      st.resetRuntime();
      window.BUGS.hudZone = null;
    }
  })()`);
  assert.ok(res.total2 > 0, 'вторая сессия создала частицы');
  assert.equal(res.connected2, res.total2, 'частицы новой игры не сняты старыми таймерами: ' + JSON.stringify(res));
  assert.deepEqual(page.exceptions.slice(exBefore), []);
});


test('smoke: 3D-спрайты жуков — атлас, строка bossClone, поворот по курсу и fx-low без анимаций кадров', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  // 1–3. Обычный профиль (?fx=full): спрайт-слои, отсутствие drop-shadow, строка bossClone, поворот.
  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (sprite full)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready' });
  await waitFor(async () => page.ev('window.BUGS_TRIGGER_SPRITE_READY === true'), { timeout: 12000, message: 'trigger sprite ready' });

  const sprCheck = await page.evj(`JSON.stringify((function(){
    var els = Array.from(document.querySelectorAll('.bug-layer .bug'));
    var first = els[0];
    var frames = Array.from(first.querySelectorAll('.bug-spr-body > .bug-spr-frame'));
    var flyHosts = els.filter(function(b){ return b.querySelector('.bug-spr-flight'); });
    var flyBgOk = flyHosts.length > 0 && flyHosts.every(function(b){
      var ff = Array.from(b.querySelectorAll('.bug-spr-flight > .bug-spr-frame'));
      var bf = b.querySelectorAll('.bug-spr-body > .bug-spr-frame');
      return ff.length === 4 && ff.every(function(f, i){
        var cs = getComputedStyle(f);
        return cs.backgroundImage.indexOf('bugs-flight-sheet.webp') >= 0 &&
          f.style.width === bf[i].style.width &&
          Math.abs(parseFloat(cs.backgroundSize.split(' ')[0]) - parseFloat(f.style.width) * 4) < 0.1 &&
          Math.abs(parseFloat(cs.backgroundSize.split(' ')[1]) - parseFloat(f.style.width) * 4) < 0.1;
      });
    });
    return {
      atlasFlag: window.BUGS_SPRITE_ATLAS_READY === true,
      trigFlag: window.BUGS_TRIGGER_SPRITE_READY === true && document.documentElement.classList.contains('bugs-trigger-sprite-ready'),
      atlasReqs: performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('bugs-beetles-sheet.webp') >= 0; }).length,
      flightReqs: performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('bugs-flight-sheet.webp') >= 0; }).length,
      triggerReqs: performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('bugs-trigger-beetle.webp') >= 0; }).length,
      flyBgOk: flyBgOk,
      count: els.length,
      allHaveInner: els.every(function(b){ return !!b.querySelector('.bug-inner'); }),
      allSpriteMode: els.every(function(b){ return b.classList.contains('bug-sprite-mode'); }),
      bgOk: frames.length === 14 && frames.every(function(f){
        var cs = getComputedStyle(f);
        var w = parseFloat(f.style.width);
        var sz = cs.backgroundSize.split(' ').map(parseFloat);
        return cs.backgroundImage.indexOf('bugs-beetles-sheet.webp') >= 0 &&
          Math.abs(sz[0] - w * 14) < 0.2 && Math.abs(sz[1] - w * 10) < 0.2;
      }),
      bugFilter: getComputedStyle(first).filter,
      innerTr: getComputedStyle(first.querySelector('.bug-inner')).transitionDuration,
      noLegs: document.querySelectorAll('.bug-layer .bug-leg').length === 0
    };
  })())`);
  assert.equal(sprCheck.atlasFlag, true);
  assert.equal(sprCheck.trigFlag, true, 'флаг и класс готовности триггерного спрайта');
  assert.equal(sprCheck.atlasReqs, 1, 'атлас загружен ровно один раз');
  assert.equal(sprCheck.flightReqs, 1, 'полётный атлас загружен ровно один раз');
  assert.equal(sprCheck.triggerReqs, 1, 'спрайт триггера загружен ровно один раз');
  assert.equal(sprCheck.flyBgOk, true, 'полётные слои: 4 кадра, фон bugs-flight-sheet.webp, сетка 4×4 и тот же cellPx');
  assert.ok(sprCheck.count >= 5, 'жуки заспавнены: ' + sprCheck.count);
  assert.equal(sprCheck.allHaveInner, true, 'у каждого .bug сохранён .bug-inner');
  assert.equal(sprCheck.allSpriteMode, true, 'все жуки в спрайт-режиме');
  assert.equal(sprCheck.bgOk, true, 'у основных слоёв фон bugs-beetles-sheet.webp');
  assert.equal(sprCheck.bugFilter, 'none', 'у .bug в ?fx=full нет drop-shadow: ' + sprCheck.bugFilter);
  assert.equal(sprCheck.innerTr, '0.25s');
  assert.equal(sprCheck.noLegs, true);

  // bossClone → строка boss (9), половинка duplicate → строка duplicate (6)
  const rowsCheck = await page.evj(`JSON.stringify((function(){
    var ov = window.BUGS.overlay;
    var clone = ov.spawnOne(window.BUGS.config.spawned.clone, 'clone', null, { x: 180, y: 180 });
    clone.el.classList.add('is-boss-clone');
    var half = ov.spawnOne(window.BUGS.config.spawned.half, 'half', null, { x: 320, y: 180 });
    var cLayer = clone.el.querySelector('.bug-spr-idle');
    var hLayer = half.el.querySelector('.bug-spr-idle');
    var cSpec = clone.el.querySelector('.bug-spr-special');
    var cWalk1 = clone.el.querySelector('.bug-spr-walk1');
    var cSize = parseFloat(cLayer.style.width);
    var hSize = parseFloat(hLayer.style.width);
    return {
      cloneId: clone.cfg.id,
      cloneBgPos: cLayer.style.backgroundPosition,
      specialBgX: parseFloat(cSpec.style.backgroundPosition),
      walk1BgX: parseFloat(cWalk1.style.backgroundPosition),
      cloneExpectedY: Math.round(-9 * cSize * 100) / 100,
      cloneExpectedSize: Math.round(((48.6 * 1.4) * 0.86 * 1 / 74 * 192) * 100) / 100,
      cSize: cSize,
      halfBgPos: hLayer.style.backgroundPosition,
      halfExpectedY: Math.round(-6 * hSize * 100) / 100,
      hSize: hSize,
      halfExpectedSize: Math.round(((48.6 * 0.9) * 0.86 * 1 / 94 * 192) * 100) / 100,
      halfHasFlight: !!half.el.querySelector('.bug-spr-flight'),
      cloneScaleOnOuter: clone.el.style.transform.indexOf('scale(') >= 0
    };
  })())`);
  assert.equal(rowsCheck.cloneId, 'bossClone');
  assert.equal(rowsCheck.cloneBgPos, '0px ' + rowsCheck.cloneExpectedY + 'px', 'bossClone на строке boss (9): ' + rowsCheck.cloneBgPos);
  assert.ok(Math.abs(rowsCheck.cSize - rowsCheck.cloneExpectedSize) < 0.02, 'cellPx масштаба 1.0 по формуле BODY_PX.boss=74: ' + rowsCheck.cSize);
  assert.equal(rowsCheck.halfBgPos, '0px ' + rowsCheck.halfExpectedY + 'px', 'половинка duplicate на строке божьей коровки (6)');
  assert.ok(Math.abs(rowsCheck.hSize - rowsCheck.halfExpectedSize) < 0.02, 'cellPx половинки по формуле SPR_BODY_PX.duplicate=94 и size 0.9: ' + rowsCheck.hSize);
  assert.equal(rowsCheck.halfHasFlight, false, 'у половинки duplicate нет .bug-spr-flight');
  assert.ok(Math.abs(rowsCheck.specialBgX - (-13 * rowsCheck.cSize)) < 0.05, 'special на последней колонке 13 (14 колонок = 14×10): ' + rowsCheck.specialBgX);
  assert.ok(Math.abs(rowsCheck.walk1BgX - (-1 * rowsCheck.cSize)) < 0.05, 'walk1 на колонке 1: ' + rowsCheck.walk1BgX);

  // Мах крыльями jumper в фазе jump: ровно один видимый полётный слой, кадры сменяются,
  // слои тела скрыты и без scale(.95,1.06); после rest класс снимается.
  await page.ev(`(function(){
    var b = window.BUGS.overlay.getBugs().find(function(x){ return x.cfg.id === 'jumper'; });
    window.__sprFlyBug = b;
    window.__sprFlyOrig = { cfg: b.cfg, ai: b.ai, vx: b.vx, vy: b.vy };
    b.cfg = Object.assign({}, b.cfg, { behavior: '__sprFlyHold' });
    b.ai = Object.assign({}, b.ai, { phase: 'jump', t: 1.4 });
    b.vx = 120; b.vy = -60;
  })()`);
  await waitFor(async () => page.ev('window.__sprFlyBug.el.classList.contains("is-flying")'), { timeout: 2000, message: 'jumper is-flying in jump phase' });
  const flap = await page.evj(`(async function(){
    var b = window.__sprFlyBug;
    var layers = Array.from(b.el.querySelectorAll('.bug-spr-fly'));
    var seq = [], badCount = 0, maxAnims = 0;
    for (var k = 0; k < 22; k++) {
      var on = [];
      for (var i = 0; i < layers.length; i++) if (parseFloat(getComputedStyle(layers[i]).opacity) > 0.5) on.push(i);
      if (on.length !== 1) badCount++; else seq.push(on[0]);
      await new Promise(function(r){ setTimeout(r, 12); });
    }
    var anims = layers.map(function(f){ return getComputedStyle(f).animationName; });
    return JSON.stringify({
      seq: seq, badCount: badCount,
      animsOn: anims.every(function(a){ return a !== 'none'; }),
      flightOp: getComputedStyle(b.el.querySelector('.bug-spr-flight')).opacity,
      bodyTr: getComputedStyle(b.el.querySelector('.bug-spr-body')).transform,
      bodyOps: Array.from(b.el.querySelectorAll('.bug-spr-body > .bug-spr-frame')).map(function(f){ return getComputedStyle(f).opacity; })
    });
  })()`);
  assert.equal(flap.flightOp, '1', 'контейнер крыльев виден в полёте');
  assert.equal(flap.animsOn, true, 'анимация маха работает в обычном профиле');
  assert.equal(flap.badCount, 0, 'в каждый момент виден ровно один слой крыльев');
  assert.ok(new Set(flap.seq).size >= 3, 'кадры крыльев сменяются: ' + flap.seq.join(','));
  assert.equal(flap.bodyTr, 'none', 'у .bug-spr-body нет scale(.95,1.06) в полёте');
  assert.ok(flap.bodyOps.every((o) => o === '0'), 'ходовые кадры тела скрыты в полёте');
  await page.ev(`(function(){
    var b = window.__sprFlyBug, o = window.__sprFlyOrig;
    b.ai = Object.assign({}, b.ai, { phase: 'rest', t: 0.6 });
    b.vx = 0; b.vy = 0;
  })()`);
  await waitFor(async () => page.ev('!window.__sprFlyBug.el.classList.contains("is-flying")'), { timeout: 2000, message: 'jumper is-flying removed in rest' });
  await page.ev('window.__sprFlyBug.cfg = window.__sprFlyOrig.cfg; window.__sprFlyBug.ai = window.__sprFlyOrig.ai;');

  // sleeper: awake + flying=true даёт .is-flying и снимает is-sleeping (реальный sleep в sleep-ветке не трогает flying при готовом route)
  await page.ev(`(function(){
    var b = window.BUGS.overlay.getBugs().find(function(x){ return x.cfg.id === 'sleeper'; });
    window.__sprSleepBug = b;
    window.__sprSleepOrig = { state: b.state, ai: b.ai, route: b.route, routeI: b.routeI, timer: b.timer, flying: b.flying };
    b.state = 'awake';
    b.route = [{ x: b.x + 5000, y: b.y }];
    b.routeI = 0;
    b.timer = 10;
    b.flying = true;
  })()`);
  await waitFor(async () => page.ev('window.__sprSleepBug.el.classList.contains("is-flying") && !window.__sprSleepBug.el.classList.contains("is-sleeping")'), { timeout: 2000, message: 'sleeper awake flying state' });
  await page.ev(`(function(){
    var b = window.__sprSleepBug, o = window.__sprSleepOrig;
    b.state = o.state || 'asleep'; b.ai = o.ai; b.route = o.route; b.routeI = o.routeI || 0;
    b.timer = o.timer || 1; b.flying = false; b.vx = 0; b.vy = 0;
  })()`);
  await waitFor(async () => page.ev('!window.__sprSleepBug.el.classList.contains("is-flying")'), { timeout: 2000, message: 'sleeper is-flying cleared' });

  // Поворот при смене направления vx, vy (поведение жука временно заменяем пустышкой, чтобы не перетирало скорость)
  await page.ev(`(function(){
    var b = window.BUGS.overlay.getBugs()[0];
    window.__sprRotBug = b;
    window.__sprRotOrigCfg = b.cfg;
    b.cfg = Object.assign({}, b.cfg, { behavior: '__sprAngleHold' });
    b.sprAngle = 0; b.vx = 150; b.vy = 0;
  })()`);
  const readRotDeg = () => page.ev(`(function(){ var r = window.__sprRotBug.el.querySelector('.bug-spr-rot'); var m = (r.style.transform || '').match(/rotate\\((-?[\\d.]+)deg\\)/); return m ? parseFloat(m[1]) : NaN; })()`);
  await waitFor(async () => Math.abs((await readRotDeg()) - 90) < 10, { timeout: 2500, message: 'sprite turns right toward +90deg' });
  const tf1 = await page.ev('window.__sprRotBug.el.querySelector(".bug-spr-rot").style.transform');
  await page.ev('window.__sprRotBug.vx = -150; window.__sprRotBug.vy = 0;');
  await waitFor(async () => Math.abs((await readRotDeg()) + 90) < 10, { timeout: 2500, message: 'sprite turns left toward -90deg' });
  const tf2 = await page.ev('window.__sprRotBug.el.querySelector(".bug-spr-rot").style.transform');
  await page.ev('window.__sprRotBug.vx = 0; window.__sprRotBug.vy = -150;');
  await waitFor(async () => Math.abs(await readRotDeg()) < 10, { timeout: 2500, message: 'sprite turns up toward 0deg' });
  await page.ev('window.__sprRotBug.cfg = window.__sprRotOrigCfg; window.__sprRotBug.vx = 0; window.__sprRotBug.vy = 0;');
  assert.notEqual(tf1, tf2, 'transform поворота меняется при смене курса');

  // Плавная походка: 12 фаз (14 слоёв тела = idle + 12 walk + special), ровно один видимый
  // walk-кадр без кроссфейда, темп от реального пути (не сбрасывается на паузе, ускоряется со скоростью)
  const gait = await page.evj(`(async function(){
    var raf = function(){ return new Promise(function(r){ requestAnimationFrame(r); }); };
    var sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
    var b = window.BUGS.overlay.getBugs().find(function(x){
      return ['jumper','sleeper','flaky','boss','bossClone'].indexOf(x.cfg.id) < 0 && !x.dead && x.el && x.el.isConnected;
    });
    if (!b) return JSON.stringify({ missing: true });
    var beh = window.BUGS.behaviors, ob = window.BUGS.obstacles;
    // Ищем прямую свободную полосу с запасом ±160px от границ экрана и без препятствий/HUD
    var hz = window.BUGS.hudZone;
    function stripOk(xx, yy) {
      for (var dx = -160; dx <= 160; dx += 12) {
        if (ob && ob.hits && ob.hits(xx + dx, yy, 22)) return false;
        if (hz && xx + dx > hz.left - 24 && xx + dx < hz.right + 24 && yy > hz.top - 24 && yy < hz.bottom + 24) return false;
      }
      return true;
    }
    var start = null;
    for (var yy = 170; yy < innerHeight - 170 && !start; yy += 25) {
      for (var xx = 260; xx <= innerWidth - 260; xx += 25) {
        if (stripOk(xx, yy)) { start = { x: xx, y: yy }; break; }
      }
    }
    if (!start) start = { x: innerWidth * 0.5, y: innerHeight * 0.5 };
    var orig = { cfg: b.cfg, vx: b.vx, vy: b.vy, state: b.state, moving: b._moving, sprSpecialUntil: b._sprSpecialUntil, x: b.x, y: b.y, gaitPhase: b.gaitPhase };

    // Уводим остальных живых жуков с коридора и держим их на парковке на время замера
    // и переходов, чтобы separateBugs не сжимал реальный путь тестового жука.
    var others = window.BUGS.overlay.getBugs().filter(function(o){ return o !== b && o.el && o.el.isConnected && !o.dead; });
    var origOthers = others.map(function(o){ return { o: o, x: o.x, y: o.y, vx: o.vx, vy: o.vy }; });
    var parkCandidates = [], pMargin = 46;
    for (var px = pMargin; px <= innerWidth - pMargin; px += 68) {
      parkCandidates.push({ x: px, y: pMargin }, { x: px, y: innerHeight - pMargin });
    }
    for (var py = pMargin + 68; py <= innerHeight - pMargin - 40; py += 68) {
      parkCandidates.push({ x: pMargin, y: py }, { x: innerWidth - pMargin, y: py });
    }
    var chosenParks = [];
    for (var pi = 0; pi < parkCandidates.length && chosenParks.length < others.length; pi++) {
      var pt = parkCandidates[pi];
      if (Math.abs(pt.x - start.x) < 300 && Math.abs(pt.y - start.y) < 140) continue;
      if (Math.hypot(pt.x - start.x, pt.y - start.y) < 320) continue;
      if (hz && pt.x > hz.left - 34 && pt.x < hz.right + 34 && pt.y > hz.top - 34 && pt.y < hz.bottom + 34) continue;
      var far = true;
      for (var pj = 0; pj < chosenParks.length; pj++) if (Math.hypot(pt.x - chosenParks[pj].x, pt.y - chosenParks[pj].y) < 64) { far = false; break; }
      if (far) chosenParks.push(pt);
    }
    function pinOthers() {
      for (var k = 0; k < origOthers.length; k++) {
        var pk = chosenParks[k];
        if (!pk) continue;
        origOthers[k].o.x = pk.x; origOthers[k].o.y = pk.y;
        origOthers[k].o.vx = 0; origOthers[k].o.vy = 0;
      }
    }
    pinOthers();
    var pinTimer = setInterval(pinOthers, 16);

    var spd = 90, dir = 1;
    try {
    beh.__gaitWalk = function(bug, dt){
      bug.vx = dir * spd; bug.vy = 0;
      bug.x += dir * spd * dt; bug.y = start.y;
    };
    b.cfg = Object.assign({}, b.cfg, { behavior: '__gaitWalk' });
    b.state = 'awake';
    b._sprSpecialUntil = 0;
    b.gaitPhase = 0;
    b.x = start.x; b.y = start.y;
    b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');

    var wEls = Array.from(b.el.querySelectorAll('.bug-spr-walk'));
    var idleEl = b.el.querySelector('.bug-spr-idle'), specEl = b.el.querySelector('.bug-spr-special');
    var bodyCount = b.el.querySelectorAll('.bug-spr-body > .bug-spr-frame').length;

    // Критерий чистых 12 фаз без кроссфейда:
    //  - в каждом rAF ровно один кадр .bug-spr-body > .bug-spr-frame имеет opacity > 0.5
    //    и ровно один > 0.99 (видимый кадр ровно один, idle/special не подмешиваются);
    //  - сумма opacity walk-слоёв ~1, полупрозрачных walk-слоёв (0.01 < op < 0.99) нет;
    //  - за ~0.56с хода встречается >= 5 разных walk-слоёв из 12.
    function runMeasure(ms) {
      return new Promise(function(resolve){
        var t0 = performance.now(), lastP = b.gaitPhase || 0, cycles = 0, badFrames = 0;
        var seen = {}, seenCount = 0, ticks = 0, semiTicks = 0, poseChanges = 0, lastVis = -1, visHist = {};
        var bodyFrames = b.el.querySelectorAll('.bug-spr-body > .bug-spr-frame');
        function tick(now){
          pinOthers();
          var p = b.gaitPhase || 0;
          var dp = (p - lastP + 1) % 1;
          cycles += dp; lastP = p;
          var sumW = 0, walkHalf = 0, walk99 = 0, visIdx = -1, semi = false;
          for (var j = 0; j < wEls.length; j++) {
            var o = parseFloat(getComputedStyle(wEls[j]).opacity);
            sumW += o;
            if (o > 0.5) { walkHalf++; if (!seen[j]) { seen[j] = true; seenCount++; } }
            if (o > 0.99) { walk99++; visIdx = j; }
            if (o > 0.01 && o < 0.99) semi = true;
          }
          var bodyHalf = 0, body99 = 0;
          for (var q = 0; q < bodyFrames.length; q++) {
            var bo = parseFloat(getComputedStyle(bodyFrames[q]).opacity);
            if (bo > 0.5) bodyHalf++;
            if (bo > 0.99) body99++;
          }
          visHist[bodyHalf] = (visHist[bodyHalf] || 0) + 1;
          if (Math.abs(sumW - 1) > 0.02 || walkHalf !== 1 || walk99 !== 1 || bodyHalf !== 1 || body99 !== 1 || semi) badFrames++;
          if (semi) semiTicks++;
          if (lastVis !== -1 && visIdx !== lastVis) poseChanges++;
          lastVis = visIdx;
          ticks++;
          if (now - t0 < ms) requestAnimationFrame(tick);
          else resolve({ sec: (now - t0) / 1000, cycles: cycles, badFrames: badFrames, distinct: seenCount, ticks: ticks, semiRatio: +(semiTicks / Math.max(1, ticks)).toFixed(4), poseRate: +(poseChanges / Math.max(0.05, (now - t0) / 1000)).toFixed(1), visHist: visHist });
        }
        requestAnimationFrame(tick);
      });
    }

    await sleep(60);
    var slow = await runMeasure(560);

    // Полная остановка: фаза не должна ползти, is-moving снимается -> idle и animation:none
    spd = 0;
    await sleep(140);
    var pStop1 = b.gaitPhase, phaseStill = true;
    await sleep(110);
    phaseStill = Math.abs((b.gaitPhase - pStop1 + 1) % 1) < 1e-6;
    var idleOp = parseFloat(getComputedStyle(b.el.querySelector('.bug-spr-idle')).opacity);
    var walkAnimsNone = wEls.every(function(f){ return getComputedStyle(f).animationName === 'none'; });

    // Спецсостояние: inline снимается -> special виден, walk скрыт
    b.el.classList.add('is-crouching');
    await raf(); await raf();
    var specialClean = wEls.every(function(el){ return el.style.getPropertyValue('opacity') === ''; }) &&
      parseFloat(getComputedStyle(specEl).opacity) > 0.99;
    b.el.classList.remove('is-crouching');

    // Разгон ×2 на том же участке в обратную сторону: проверяем сохранение фазы и удвоение частоты цикла
    var phaseBeforeResume = b.gaitPhase;
    dir = -1; spd = 180;
    await raf(); await raf();
    var afterFirstTicks = Math.abs(((b.gaitPhase - phaseBeforeResume) % 1 + 1.5) % 1 - 0.5);
    var fast = await runMeasure(340);

    // perf-lite: JS не мутирует inline walk-слоёв, фаза не копится, статичный walk1 виден, анимаций нет
    document.documentElement.classList.add('perf-lite');
    spd = 120; dir = 1;
    await raf(); await raf();
    var pLite0 = b.gaitPhase;
    await sleep(220);
    var liteWalk1 = parseFloat(getComputedStyle(wEls[0]).opacity);
    var liteOtherWalkZero = wEls.slice(1).every(function(el){ return parseFloat(getComputedStyle(el).opacity) < 0.01; });
    var liteOk = wEls.every(function(el){ return el.style.getPropertyValue('opacity') === ''; }) &&
      Math.abs(b.gaitPhase - pLite0) < 1e-6 && liteWalk1 > 0.99 && liteOtherWalkZero &&
      wEls.every(function(el){ return getComputedStyle(el).animationName === 'none'; });
    document.documentElement.classList.remove('perf-lite');

    var rateSlow = slow.cycles / Math.max(0.05, slow.sec);
    var rateFast = fast.cycles / Math.max(0.05, fast.sec);
    return JSON.stringify({
      walkCount: wEls.length, bodyCount: bodyCount,
      countOk: slow.badFrames === 0 && fast.badFrames === 0,
      badFrames: slow.badFrames + fast.badFrames,
      distinct: slow.distinct, fastDistinct: fast.distinct, ticks: slow.ticks,
      semiRatio: slow.semiRatio, poseRate: slow.poseRate,
      visHist: slow.visHist,
      specialClean: specialClean, liteOk: liteOk, liteWalk1: liteWalk1,
      phaseStill: phaseStill, idleOp: idleOp, walkAnimsNone: walkAnimsNone,
      phaseAtStop: +phaseBeforeResume.toFixed(3), resumeJump: +afterFirstTicks.toFixed(4),
      rateSlow: +rateSlow.toFixed(2), rateFast: +rateFast.toFixed(2), rateRatio: +(rateFast / Math.max(0.01, rateSlow)).toFixed(2)
    });
    } finally {
      clearInterval(pinTimer);
      document.documentElement.classList.remove('perf-lite');
      delete beh.__gaitWalk;
      b.cfg = orig.cfg; b.vx = orig.vx; b.vy = orig.vy; b.state = orig.state;
      b._moving = orig.moving; b._sprSpecialUntil = orig.sprSpecialUntil;
      b.x = orig.x; b.y = orig.y; b.gaitPhase = orig.gaitPhase;
      b.el.classList.remove('is-crouching', 'is-flying');
      for (var ri = 0; ri < origOthers.length; ri++) {
        var ro = origOthers[ri];
        ro.o.x = ro.x; ro.o.y = ro.y; ro.o.vx = ro.vx; ro.o.vy = ro.vy;
      }
    }
  })()`);
  assert.ok(!gait.missing, 'найден обычный жук для проверки походки');
  assert.equal(gait.walkCount, 12, '12 walk-слоёв: ' + gait.walkCount);
  assert.equal(gait.bodyCount, 14, '14 слоёв тела (idle + 12 walk + special): ' + gait.bodyCount);
  assert.ok(gait.countOk, 'в каждом rAF виден ровно один кадр тела (1 шт >0.5 и 1 шт >0.99), сумма walk opacity ~1, без полупрозрачных, badFrames=' + gait.badFrames + ' visHist=' + JSON.stringify(gait.visHist));
  assert.ok(gait.distinct >= 5 && gait.semiRatio === 0,
    'за ~0.56с хода видно не менее 5 разных walk-слоёв из 12 и нет полупрозрачности: ' + JSON.stringify(gait));
  assert.equal(gait.phaseStill, true, 'на остановке фаза шага замирает и не продолжает перебор лап: ' + JSON.stringify(gait));
  assert.ok(gait.idleOp > 0.99, 'после остановки виден idle: ' + gait.idleOp);
  assert.equal(gait.walkAnimsNone, true, 'CSS-анимации у всех 12 walk-слоёв не конфликтуют (animationName === none)');
  assert.equal(gait.specialClean, true, 'в спецсостоянии inline снят и виден special');
  assert.equal(gait.liteOk, true, 'в perf-lite нет inline-мутаций и копления фазы, виден статичный walk1, animation:none: ' + JSON.stringify(gait));
  assert.ok(gait.resumeJump < 0.1, 'после короткой паузы походка продолжается с прежней фазы, а не прыгает: ' + gait.resumeJump + ' (phaseAtStop=' + gait.phaseAtStop + ')');
  assert.ok(gait.rateRatio > 1.7 && gait.rateRatio < 2.3, 'темп цикла пропорционален скорости (×2 скорости даёт ×2 частоты цикла): ' + JSON.stringify(gait));

  // 4. fx-low: у спрайт-слоёв animationName === 'none', фильтры сняты; JS-походка идёт по 6 ключевым кадрам
  await page.navigate(url + '&fx=low');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (sprite fx-low)' });
  await waitFor(async () => page.ev('document.documentElement.classList.contains("fx-low")'), { message: 'fx-low class (sprite)' });
  await startHunt();
  const lowSpr = await page.evj(`JSON.stringify((function(){
    var frames = Array.from(document.querySelectorAll('.bug-layer .bug-spr-frame'));
    var b = document.querySelector('.bug-layer .bug');
    b.classList.add('is-moving');
    return {
      count: frames.length,
      allNoneAnim: frames.length > 0 && frames.every(function(f){ return getComputedStyle(f).animationName === 'none'; }),
      bugFilter: getComputedStyle(b).filter,
      innerTr: getComputedStyle(b.querySelector('.bug-inner')).transitionDuration,
      bgHasAtlas: frames.every(function(f){
        var bg = getComputedStyle(f).backgroundImage;
        return f.classList.contains('bug-spr-fly') ? bg.indexOf('bugs-flight-sheet.webp') >= 0 : bg.indexOf('bugs-beetles-sheet.webp') >= 0;
      })
    };
  })())`);
  assert.ok(lowSpr.count > 0, 'спрайт-слои есть и в fx-low');
  assert.equal(lowSpr.allNoneAnim, true, 'в fx-low animationName спрайт-слоёв равен none');
  assert.equal(lowSpr.bugFilter, 'none', 'в fx-low у спрайт-.bug нет drop-shadow');
  assert.equal(lowSpr.innerTr, '0s');
  assert.equal(lowSpr.bgHasAtlas, true);

  // fx-low полёт jumper: класс is-flying НЕ ставится, крыльев нет, виден обычный кадр тела без анимаций
  await page.ev(`(function(){
    var b = window.BUGS.overlay.getBugs().find(function(x){ return x.cfg.id === 'jumper'; });
    window.__lowFlyBug = b;
    window.__lowFlyOrig = { cfg: b.cfg, ai: b.ai, vx: b.vx, vy: b.vy };
    b.cfg = Object.assign({}, b.cfg, { behavior: '__sprFlyHold' });
    b.ai = Object.assign({}, b.ai, { phase: 'jump', t: 5 });
  })()`);
  await sleep(260);
  const lowFly = await page.evj(`JSON.stringify((function(){
    var el = window.__lowFlyBug.el;
    var allFrames = Array.from(el.querySelectorAll('.bug-spr-frame'));
    return {
      isFlying: el.classList.contains('is-flying'),
      flightOp: getComputedStyle(el.querySelector('.bug-spr-flight')).opacity,
      allAnimNone: allFrames.every(function(f){ return getComputedStyle(f).animationName === 'none'; }),
      bodyVisible: Array.from(el.querySelectorAll('.bug-spr-body > .bug-spr-frame')).some(function(f){ return parseFloat(getComputedStyle(f).opacity) > 0.5; }),
      bugFilter: getComputedStyle(el).filter
    };
  })())`);
  assert.equal(lowFly.isFlying, false, 'в fx-low у игрового жука нет класса is-flying даже в фазе jump');
  assert.equal(lowFly.flightOp, '0', 'в fx-low контейнер полётных кадров жука скрыт');
  assert.equal(lowFly.allAnimNone, true, 'в fx-low у всех кадров animationName === none');
  assert.equal(lowFly.bodyVisible, true, 'в fx-low виден хотя бы один кадр тела жука');
  assert.equal(lowFly.bugFilter, 'none');
  await page.ev('window.__lowFlyBug.cfg = window.__lowFlyOrig.cfg; window.__lowFlyBug.ai = window.__lowFlyOrig.ai; window.__lowFlyBug.vx = window.__lowFlyOrig.vx; window.__lowFlyBug.vy = window.__lowFlyOrig.vy;');
  await sleep(120);
  assert.equal(await page.ev('window.__lowFlyBug.el.classList.contains("is-flying")'), false, 'после восстановления состояния jumper в fx-low всё ещё без крыльев');

  // Страховка: у триггера кадр крыльев .bug-trig-f4 в fx-low виден (статично, без анимации маха)
  const lowTrig = await page.evj(`(async function(){
    var trig = document.querySelector('.bug-trigger');
    if (!trig) return JSON.stringify({ missing: true });
    var hadFly = trig.classList.contains('trig-fly');
    trig.classList.add('trig-fly');
    await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
    var f4 = trig.querySelector('.bug-trig-f4');
    var cs = f4 ? getComputedStyle(f4) : null;
    var res = { f4Op: cs ? cs.opacity : '', f4Anim: cs ? cs.animationName : '' };
    if (!hadFly) trig.classList.remove('trig-fly');
    return JSON.stringify(res);
  })()`);
  assert.ok(!lowTrig.missing, 'триггер существует в fx-low');
  assert.equal(lowTrig.f4Op, '1', 'в fx-low у триггера в полёте виден кадр крыльев f4');
  assert.equal(lowTrig.f4Anim, 'none', 'в fx-low у триггера нет анимации маха крыльями');

  // fx-low живая походка: 6 ключевых кадров (чётные DOM-индексы), ровно один видимый слой без
  // кроссфейда и CSS-анимаций, фаза копится по пути, после остановки inline снят и виден idle
  const lowGait = await page.evj(`(async function(){
    var sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
    var raf = function(){ return new Promise(function(r){ requestAnimationFrame(r); }); };
    var b = window.BUGS.overlay.getBugs().find(function(x){
      return ['jumper','sleeper','flaky','boss','bossClone'].indexOf(x.cfg.id) < 0 && !x.dead && x.el && x.el.isConnected;
    });
    if (!b) return JSON.stringify({ missing: true });
    var beh = window.BUGS.behaviors, ob = window.BUGS.obstacles, hz = window.BUGS.hudZone;
    function stripOk(xx, yy) {
      for (var dx = -170; dx <= 170; dx += 12) {
        if (ob && ob.hits && ob.hits(xx + dx, yy, 22)) return false;
        if (hz && xx + dx > hz.left - 24 && xx + dx < hz.right + 24 && yy > hz.top - 24 && yy < hz.bottom + 24) return false;
      }
      return true;
    }
    var start = null;
    for (var yy = 170; yy < innerHeight - 170 && !start; yy += 25) {
      for (var xx = 260; xx <= innerWidth - 260; xx += 25) {
        if (stripOk(xx, yy)) { start = { x: xx, y: yy }; break; }
      }
    }
    if (!start) start = { x: innerWidth * 0.5, y: innerHeight * 0.5 };
    var orig = { cfg: b.cfg, vx: b.vx, vy: b.vy, state: b.state, moving: b._moving, sprSpecialUntil: b._sprSpecialUntil, x: b.x, y: b.y, gaitPhase: b.gaitPhase };
    var others = window.BUGS.overlay.getBugs().filter(function(o){ return o !== b && o.el && o.el.isConnected && !o.dead; });
    var origOthers = others.map(function(o){ return { o: o, x: o.x, y: o.y, vx: o.vx, vy: o.vy }; });
    function pinOthers() {
      for (var k = 0; k < origOthers.length; k++) {
        var o = origOthers[k];
        var px = k % 2 ? 46 : innerWidth - 46, py = 46 + (k * 37) % Math.max(80, innerHeight - 92);
        if (Math.abs(px - start.x) < 260 && Math.abs(py - start.y) < 120) py = innerHeight - 46;
        o.o.x = px; o.o.y = py; o.o.vx = 0; o.o.vy = 0;
      }
    }
    pinOthers();
    var pinTimer = setInterval(pinOthers, 16);
    var spd = 130, dir = 1;
    try {
      beh.__fxLowGait = function(bug, dt){
        if (spd > 0) {
          if (bug.x > start.x + 115) dir = -1;
          else if (bug.x < start.x - 115) dir = 1;
        }
        bug.vx = dir * spd; bug.vy = 0;
        bug.x += bug.vx * dt; bug.y = start.y;
      };
      b.cfg = Object.assign({}, b.cfg, { behavior: '__fxLowGait' });
      b.state = 'awake'; b._sprSpecialUntil = 0;
      b.x = start.x; b.y = start.y;
      b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
      var wEls = Array.from(b.el.querySelectorAll('.bug-spr-walk'));
      var idleEl = b.el.querySelector('.bug-spr-idle');
      var allowed = [true, false, true, false, true, false, true, false, true, false, true, false];

      var walkStats = await new Promise(function(resolve){
        var t0 = performance.now(), p0 = b.gaitPhase || 0, lastP = p0, cycles = 0;
        var badFrames = 0, semiFrames = 0, badIdxFrames = 0, idleLeakFrames = 0, animFrames = 0;
        var seen = {}, distinct = 0, bgPos = {}, bgDistinct = 0, ticks = 0;
        function tick(now){
          pinOthers();
          var p = b.gaitPhase || 0;
          cycles += (p - lastP + 1) % 1; lastP = p;
          var sumW = 0, half = 0, visIdx = -1, semi = false;
          for (var j = 0; j < wEls.length; j++) {
            var cs = getComputedStyle(wEls[j]);
            var o = parseFloat(cs.opacity);
            sumW += o;
            if (o > 0.5) { half++; visIdx = j; }
            if (o > 0.01 && o < 0.99) semi = true;
            if (cs.animationName !== 'none') animFrames++;
          }
          if (half !== 1 || Math.abs(sumW - 1) > 0.02) badFrames++;
          if (semi) semiFrames++;
          if (visIdx >= 0 && !allowed[visIdx]) badIdxFrames++;
          if (parseFloat(getComputedStyle(idleEl).opacity) > 0.01) idleLeakFrames++;
          if (visIdx >= 0) {
            if (!seen[visIdx]) { seen[visIdx] = true; distinct++; }
            var bgX = getComputedStyle(wEls[visIdx]).backgroundPositionX;
            if (!bgPos[bgX]) { bgPos[bgX] = true; bgDistinct++; }
          }
          ticks++;
          if (now - t0 < 800) requestAnimationFrame(tick);
          else resolve({
            phaseDelta: Math.abs((b.gaitPhase || 0) - p0), cycles: cycles,
            badFrames: badFrames, semiFrames: semiFrames, badIdxFrames: badIdxFrames,
            idleLeakFrames: idleLeakFrames, animFrames: animFrames,
            distinct: distinct, bgDistinct: bgDistinct, ticks: ticks
          });
        }
        requestAnimationFrame(tick);
      });

      var wcMoving = getComputedStyle(wEls[2]).willChange;
      spd = 0;
      var stopWait0 = performance.now();
      while ((b._moving || b.el.classList.contains('is-moving')) && performance.now() - stopWait0 < 800) await raf();
      await raf(); await raf();
      var inlineCleared = wEls.every(function(el){ return el.style.getPropertyValue('opacity') === ''; });
      var idleAfterStop = parseFloat(getComputedStyle(idleEl).opacity);
      var wcStopped = getComputedStyle(wEls[2]).willChange;
      return JSON.stringify(Object.assign({ movingAfterStop: b._moving, isMovingCls: b.el.classList.contains('is-moving'), inlineCleared: inlineCleared, idleAfterStop: idleAfterStop, wcMoving: wcMoving, wcStopped: wcStopped, walkCount: wEls.length }, walkStats));
    } finally {
      clearInterval(pinTimer);
      delete beh.__fxLowGait;
      b.cfg = orig.cfg; b.vx = orig.vx; b.vy = orig.vy; b.state = orig.state;
      b._moving = orig.moving; b._sprSpecialUntil = orig.sprSpecialUntil;
      b.x = orig.x; b.y = orig.y; b.gaitPhase = orig.gaitPhase;
      for (var ri = 0; ri < origOthers.length; ri++) {
        var ro = origOthers[ri];
        ro.o.x = ro.x; ro.o.y = ro.y; ro.o.vx = ro.vx; ro.o.vy = ro.vy;
      }
    }
  })()`);
  assert.ok(!lowGait.missing && lowGait.walkCount === 12, 'fx-low: найден обычный жук с 12 walk-слоями: ' + JSON.stringify(lowGait));
  assert.ok(lowGait.cycles > 0.3, 'fx-low: gaitPhase накапливается при движении: ' + JSON.stringify(lowGait));
  assert.equal(lowGait.badFrames, 0, 'fx-low: в каждом кадре ровно 1 видимый walk-слой (сумма opacity = 1): ' + JSON.stringify(lowGait));
  assert.equal(lowGait.semiFrames, 0, 'fx-low: нет полупрозрачных walk-слоёв (кроссфейда): ' + JSON.stringify(lowGait));
  assert.equal(lowGait.badIdxFrames, 0, 'fx-low: активный слой всегда из 6 ключевых (чётные индексы 0,2,4,6,8,10): ' + JSON.stringify(lowGait));
  assert.equal(lowGait.idleLeakFrames, 0, 'fx-low: idle скрыт во время хода: ' + JSON.stringify(lowGait));
  assert.ok(lowGait.distinct >= 4, 'fx-low: за ~0.8с хода показано >= 4 разных ключевых кадров: ' + JSON.stringify(lowGait));
  assert.ok(lowGait.bgDistinct >= 4, 'fx-low: активный кадр меняет backgroundPositionX (позы лап переключаются): ' + JSON.stringify(lowGait));
  assert.equal(lowGait.animFrames, 0, 'fx-low: у всех walk-слоёв animationName === none в каждом кадре: ' + JSON.stringify(lowGait));
  assert.equal(lowGait.wcMoving, 'opacity', 'fx-low: у движущегося жука ключевой walk-слой с will-change: opacity');
  assert.equal(lowGait.movingAfterStop, false, 'fx-low: после остановки скорости _moving снят');
  assert.equal(lowGait.isMovingCls, false, 'fx-low: класс is-moving снят после остановки');
  assert.equal(lowGait.inlineCleared, true, 'fx-low: после остановки inline opacity снят со всех 12 walk-слоёв');
  assert.ok(lowGait.idleAfterStop > 0.99, 'fx-low: после остановки виден idle: ' + lowGait.idleAfterStop);
  assert.equal(lowGait.wcStopped, 'auto', 'fx-low: у стоящего жука will-change не висит');

  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: триггер — янтарный спрайт, прилёт из-за экрана, посадка, ходьба по превью и клик в полёте', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (trigger arrival)' });
  await waitFor(async () => page.ev('typeof window.__deckGoTo === "function"'), { message: 'deck API (trigger arrival)' });
  await page.ev('window.__deckGoTo(5)');
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'trigger shown' });

  // Клик в самом начале прилёта обязан сразу запускать игру.
  const firstPhase = await page.ev('(function(){var t=document.querySelector(".bug-trigger.show"); return { fly: t.classList.contains("trig-fly"), rot: (t.querySelector(".bug-trig-rot")||{style:{}}).style.transform || "" };})()');
  assert.equal(firstPhase.fly, true, 'триггер сразу после .show находится в фазе прилёта');
  await page.ev('document.querySelector(".bug-trigger.show").click()');
  await waitFor(async () => page.ev('window.BUGS.state.runtime.layerActive'), { timeout: 12000, message: 'game starts on click during trigger flight' });
  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive && !document.querySelector(".bug-layer")'), { message: 'game closed after in-flight click' });

  // Повторное появление после выхода: снова чистый прилёт, затем посадка и ходьба.
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show")'), { timeout: 20000, message: 'trigger reappears after exit' });
  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show.trig-fly")'), { timeout: 1500, message: 'trigger flying again' });
  const trigMeta = await page.evj(`JSON.stringify((function(){
    var t = document.querySelector('.bug-trigger.show');
    var f = Array.from(t.querySelectorAll('.bug-trig-f'));
    return {
      count: f.length,
      bgOk: f.every(function(x){ return getComputedStyle(x).backgroundImage.indexOf('bugs-trigger-beetle.webp') >= 0; }),
      bgSize: f[4] && getComputedStyle(f[4]).backgroundSize,
      filter: getComputedStyle(t).filter,
      legsHidden: getComputedStyle(t.querySelector('.bug-legs')).display === 'none',
      triggerReqs: performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('bugs-trigger-beetle.webp') >= 0; }).length,
      flapAnims: [4,5,6,7].map(function(i){ return getComputedStyle(f[i]).animationName; })
    };
  })())`);
  assert.equal(trigMeta.count, 8, 'у триггера 8 кадров спрайта');
  assert.ok(Math.abs(parseFloat(trigMeta.bgSize) - 73.14 * 8) < 1, 'background-size триггера на 8 колонок: ' + trigMeta.bgSize);
  assert.equal(trigMeta.bgOk, true, 'слои триггера используют bugs-trigger-beetle.webp');
  assert.equal(trigMeta.filter, 'none', 'у триггера filter: none');
  assert.equal(trigMeta.legsHidden, true, 'старые CSS-лапки/тело триггера скрыты при готовом спрайте');
  assert.equal(trigMeta.triggerReqs, 1, 'спрайт триггера запрошен ровно один раз');
  assert.ok(trigMeta.flapAnims.every((a) => a !== 'none'), 'колонки 4..7 анимируются в полёте');

  await waitFor(async () => page.ev('!!document.querySelector(".bug-trigger.show.trig-walk:not(.trig-fly):not(.is-landing)")'), { timeout: 5000, message: 'trigger lands and walks' });
  await sleep(150);

  const walkSample = `(function(){
    var t = document.querySelector('.bug-trigger'), c = document.getElementById('siteCard');
    var br = c.querySelector('.case-banner').getBoundingClientRect(), tr = t.getBoundingClientRect();
    var f = Array.from(t.querySelectorAll('.bug-trig-f'));
    var on = f.map(function(x, i){ return parseFloat(getComputedStyle(x).opacity) > 0.5 ? i : -1; }).filter(function(i){ return i >= 0; });
    var exp = document.querySelector('#siteCard .site-expand');
    var wl = c.querySelector('.site-trig-waves');
    var circ = wl ? wl.querySelector('circle') : null;
    var ccs = circ ? getComputedStyle(circ) : null;
    return { x: tr.left - br.left, y: tr.top - br.top, cw: br.width, ch: br.height, tw: tr.width, th: tr.height,
      on: on, walkAnim: getComputedStyle(f[1]).animationName,
      waves: wl ? wl.querySelectorAll('i').length : 0,
      wavesInBanner: !!(wl && wl.parentElement === c.querySelector('.case-banner') && getComputedStyle(c.querySelector('.case-banner')).overflow === 'hidden'),
      waveStrokeW: ccs ? ccs.strokeWidth : '', waveVecEff: ccs ? ccs.vectorEffect : '',
      expandVisible: !!(exp && getComputedStyle(exp).visibility === 'visible' && parseFloat(getComputedStyle(exp).opacity) > 0.5) };
  })()`;
  const walk0 = JSON.parse(await page.ev('JSON.stringify(' + walkSample + ')'));
  await sleep(650);
  const walk1 = JSON.parse(await page.ev('JSON.stringify(' + walkSample + ')'));
  assert.ok(walk0.x >= -16 && walk0.x <= walk0.cw - walk0.tw + 16, 'триггер в пределах превью/его кромки по X (' + walk0.x + ')');
  assert.ok(walk0.y >= -16 && walk0.y <= walk0.ch - walk0.th + 16, 'триггер в пределах превью/его кромки по Y (' + walk0.y + ')');
  const moved = Math.hypot(walk1.x - walk0.x, walk1.y - walk0.y);
  assert.ok(moved > 10, 'триггер ходит по превью (сдвиг за 650 мс: ' + moved.toFixed(1) + ' px)');
  assert.equal(walk0.waves, 3, 'у триггера 3 волновых кольца для приседания');
  assert.equal(walk0.wavesInBanner, true, 'слой волн внутри .case-banner с overflow:hidden — волна не выходит за превью');
  assert.equal(walk0.waveStrokeW, '1.5px', 'тонкая обводка волны 1.5px: ' + walk0.waveStrokeW);
  assert.equal(walk0.waveVecEff, 'non-scaling-stroke', 'волна не утолщается при scale: ' + walk0.waveVecEff);
  assert.equal(walk0.expandVisible, true, 'иконка ⤢ видна в карточке, пока триггер показан');
  assert.equal(walk0.walkAnim, 'none', 'ходьба кадров идёт от фазы пути в JS, без CSS-таймера');

  // Фаза походки от пути: за полтора цикла перебираются все три кадра ходьбы (1, 2, 3), включая зеркальный мах
  const colsSeen = new Set();
  for (let s = 0; s < 20; s++) {
    const sm = JSON.parse(await page.ev('JSON.stringify(' + walkSample + ')'));
    assert.ok(sm.on.length === 1 && (sm.on[0] === 1 || sm.on[0] === 2 || sm.on[0] === 3), 'при ходьбе виден ровно один кадр из 1..3: ' + sm.on.join(','));
    colsSeen.add(sm.on[0]);
    await sleep(65);
  }
  assert.equal(colsSeen.size, 3, 'походка перебирает все 3 кадра 1/2/3 по фазе пути, видели: ' + Array.from(colsSeen).join(','));

  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: потомки decoy и duplicate — облик родителя, разбегание extra и ловля обеих половинок', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (offspring)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready (offspring)' });
  assert.equal(await page.ev('window.BUGS.state.runtime.caught.size'), 0, 'на старте охоты ни один баг ещё не пойман');

  async function ensureEnergy() {
    if (await page.ev('window.BUGS.state.runtime.energy >= 1')) return;
    await page.rightDownAt(1180, 760);
    await waitFor(async () => page.ev('window.BUGS.state.runtime.charging'), { timeout: 1500, message: 'recharge started (offspring)' });
    await waitFor(async () => page.ev('!window.BUGS.state.runtime.charging && window.BUGS.state.runtime.energy === 5'), { timeout: 5000, message: 'recharge full (offspring)' });
    await page.rightUpAt(1180, 760);
    await sleep(60);
  }

  async function swingAt(key, doneExpr, timeout = 2500) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await ensureEnergy();
      const pos = await page.evj(`JSON.stringify((function(){
        var b = window.BUGS.overlay.getBugs().find(function(x){ return x.key === ${JSON.stringify(key)}; });
        return b ? { x: b.x, y: b.y, vx: b.vx || 0, vy: b.vy || 0 } : null;
      })())`);
      if (!pos) return true;
      await page.clickAt(pos.x + pos.vx * 0.09, pos.y + pos.vy * 0.09);
      try {
        await waitFor(() => page.ev(doneExpr), { timeout, interval: 30, message: 'swat target result: ' + doneExpr.slice(0, 60) });
        return true;
      } catch (e) {
        await sleep(160);
      }
    }
    return false;
  }

  // 1. decoy: один удар засчитывает decoy и рождает рядом две бирюзовые extra в стиле родителя.
  const decoyStart = await page.evj(`JSON.stringify((function(){
    var ov = window.BUGS.overlay;
    var b = ov.getBugs().find(function(x){ return x.cfg.behavior === 'decoy' && !x.splitting; });
    if (!b) b = ov.spawnOne(window.BUGS.config.byId('decoy'), 'normal', null, ov.randomPosAway());
    return { key: b.key, x: b.x, y: b.y, size: window.BUGS.state.runtime.caught.size };
  })())`);
  const goneDecoy = `!window.BUGS.overlay.getBugs().some(function(x){ return x.key === ${JSON.stringify(decoyStart.key)}; })`;
  assert.ok(await swingAt(decoyStart.key, goneDecoy), 'decoy убран одним ударом');

  const extrasAfterDecoy = await page.evj(`JSON.stringify(window.BUGS.overlay.getBugs().filter(function(x){ return x.role === 'extra'; }).map(function(x){
    var l = x.el.querySelector('.bug-spr-idle');
    var cs = getComputedStyle(l), h = parseFloat(l.style.height);
    return {
      key: x.key, id: x.cfg.id, behavior: x.cfg.behavior, spriteId: x.cfg.spriteId, size: x.cfg.size,
      color: x.cfg.color, cssColor: x.el.style.getPropertyValue('--bug-color').trim(),
      bg: cs.backgroundImage, y: parseFloat(cs.backgroundPosition.split(' ')[1]), expectedY: -8 * h,
      hasFlight: !!x.el.querySelector('.bug-spr-flight'), flying: x.el.classList.contains('is-flying'),
      dist: Math.hypot(x.x - (${decoyStart.x}), x.y - (${decoyStart.y}))
    };
  }))`);
  assert.equal(extrasAfterDecoy.length, 2, 'после decoy ровно 2 приманки extra');
  const caughtAfterDecoy = await page.evj('JSON.stringify({ size: window.BUGS.state.runtime.caught.size, hasDecoy: window.BUGS.state.runtime.caught.has("decoy") })');
  assert.equal(caughtAfterDecoy.size, decoyStart.size + 1, 'decoy добавил ровно 1 в caught');
  assert.equal(caughtAfterDecoy.hasDecoy, true, 'caught содержит decoy');
  for (const ex of extrasAfterDecoy) {
    assert.equal(ex.spriteId, 'decoy');
    assert.equal(ex.id, 'tiny');
    assert.equal(ex.behavior, 'idle', 'extra сохраняет idle, без бесконечного размножения');
    assert.equal(ex.size, 0.9);
    assert.equal(ex.color, '#14B8A6');
    assert.equal(ex.cssColor, '#14B8A6');
    assert.match(ex.bg, /bugs-beetles-sheet\.webp/);
    assert.ok(Math.abs(ex.y - ex.expectedY) < 0.1, 'extra на строке decoy (8): ' + ex.y + ' vs ' + ex.expectedY);
    assert.equal(ex.hasFlight, false, 'у extra нет .bug-spr-flight');
    assert.equal(ex.flying, false, 'у extra нет .is-flying');
    assert.ok(ex.dist < 110, 'приманка появилась рядом с родителем, dist=' + ex.dist.toFixed(1));
  }

  const caughtBeforeExtra = caughtAfterDecoy.size;
  assert.ok(await swingAt(extrasAfterDecoy[0].key, `window.BUGS.overlay.getBugs().filter(function(x){ return x.role === 'extra'; }).length === 1`), 'extra исчезает с одного удара');
  const afterExtraHit = await page.evj('JSON.stringify({ size: window.BUGS.state.runtime.caught.size, extras: window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "extra"; }).length })');
  assert.equal(afterExtraHit.extras, 1);
  assert.equal(afterExtraHit.size, caughtBeforeExtra, 'удар по extra не меняет caught и не спавнит новых');

  // 2. duplicate: дрожь, две розовые половинки на строке 6, ловля обеих даёт ровно +1 за duplicate.
  const dupStart = await page.evj(`JSON.stringify((function(){
    var ov = window.BUGS.overlay;
    var d = ov.getBugs().find(function(x){ return x.cfg.behavior === 'split' && x.cfg.id === 'duplicate'; });
    if (!d) d = ov.spawnOne(window.BUGS.config.byId('duplicate'), 'normal', null, ov.randomPosAway());
    return { key: d.key, size: window.BUGS.state.runtime.caught.size, hasDup: window.BUGS.state.runtime.caught.has('duplicate') };
  })())`);
  assert.equal(dupStart.hasDup, false, 'duplicate ещё не пойман');
  const twoHalvesExpr = 'window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "half"; }).length === 2';
  assert.ok(await swingAt(dupStart.key, twoHalvesExpr, 3500), 'после разделения появились 2 половинки');

  const halvesInitial = await page.evj(`JSON.stringify(window.BUGS.overlay.getBugs().filter(function(x){ return x.role === 'half'; }).map(function(x){
    var l = x.el.querySelector('.bug-spr-idle'), cs = getComputedStyle(l), h = parseFloat(l.style.height);
    return {
      key: x.key, id: x.cfg.id, spriteId: x.cfg.spriteId, color: x.cfg.color,
      cssColor: x.el.style.getPropertyValue('--bug-color').trim(), size: x.cfg.size, role: x.role,
      bg: cs.backgroundImage, y: parseFloat(cs.backgroundPosition.split(' ')[1]), expectedY: -6 * h,
      hasFlight: !!x.el.querySelector('.bug-spr-flight'),
      phaseOk: (x.split && x.split.phase === 'driving' && x.el.style.pointerEvents === 'none') || (x.split && x.split.phase === 'free' && x.el.style.pointerEvents === 'auto')
    };
  }))`);
  assert.equal(halvesInitial.length, 2);
  for (const h of halvesInitial) {
    assert.equal(h.id, 'tiny');
    assert.equal(h.role, 'half');
    assert.equal(h.spriteId, 'duplicate');
    assert.equal(h.color, '#F472B6');
    assert.equal(h.cssColor, '#F472B6');
    assert.equal(h.size, 0.9);
    assert.match(h.bg, /bugs-beetles-sheet\.webp/);
    assert.ok(Math.abs(h.y - h.expectedY) < 0.1, 'половинка на строке duplicate (6): ' + h.y + ' vs ' + h.expectedY);
    assert.equal(h.hasFlight, false);
    assert.equal(h.phaseOk, true, 'фаза разлёта и pointerEvents согласованы');
  }
  await waitFor(() => page.ev(`window.BUGS.overlay.getBugs().filter(function(x){ return x.role === 'half'; }).every(function(x){ return x.split && x.split.phase === 'free' && x.el.style.pointerEvents === 'auto' && !x.el.classList.contains('is-split-half'); })`), { timeout: 3000, interval: 40, message: 'both halves free and vulnerable' });

  const halfKeys1 = await page.evj('JSON.stringify(window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "half"; }).map(function(x){ return x.key; }))');
  assert.ok(await swingAt(halfKeys1[0], 'window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "half"; }).length === 1'), 'первая половинка поймана');
  const afterFirstHalf = await page.evj('JSON.stringify({ size: window.BUGS.state.runtime.caught.size, hasDup: window.BUGS.state.runtime.caught.has("duplicate") })');
  assert.equal(afterFirstHalf.hasDup, false, 'после одной половинки duplicate ещё не засчитан');
  assert.equal(afterFirstHalf.size, dupStart.size);

  const halfKeys2 = await page.evj('JSON.stringify(window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "half"; }).map(function(x){ return x.key; }))');
  assert.equal(halfKeys2.length, 1);
  assert.ok(await swingAt(halfKeys2[0], 'window.BUGS.overlay.getBugs().filter(function(x){ return x.role === "half"; }).length === 0 && window.BUGS.state.runtime.caught.has("duplicate")'), 'вторая половинка поймана и duplicate засчитан');
  const afterSecondHalf = await page.evj('JSON.stringify({ size: window.BUGS.state.runtime.caught.size, hasDup: window.BUGS.state.runtime.caught.has("duplicate") })');
  assert.equal(afterSecondHalf.hasDup, true);
  assert.equal(afterSecondHalf.size, dupStart.size + 1, 'за обе половинки duplicate засчитан ровно один раз');

  await page.key('Escape');
  await waitFor(async () => page.ev('!window.BUGS.state.runtime.layerActive'), { timeout: 5000, message: 'game closed after offspring test' });
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: коллизии жуков — запрет прохождения друг сквозь друга в лоб и сходимости, участие tiny, без layout-чтений', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (collisions)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready (collisions)' });

  const col = await page.evj(`(async function(){
    // Метрики минимальных расстояний сохраняются в window.__colMetrics для диагностики и отчёта.
    var ov = window.BUGS.overlay, beh = window.BUGS.behaviors, ob = window.BUGS.obstacles;
    var st = window.BUGS.state.runtime;
    var origResolve = ob.resolve;
    var origPaused = st.paused;
    var pool = ov.getBugs().slice();
    var saved = pool.map(function(b){
      return { b: b, cfg: b.cfg, x: b.x, y: b.y, vx: b.vx, vy: b.vy, scale: b.scale, state: b.state, ai: b.ai,
        route: b.route, routeI: b.routeI, timer: b.timer, fly: b.flying, spU: b._sprSpecialUntil, elOp: b.el.style.opacity };
    });
    var srcClean = !/getBoundingClientRect|offsetWidth|clientWidth/.test(ov.separateBugs.toString());
    var grdOrig = Element.prototype.getBoundingClientRect, grdCalls = 0;
    var cursorOff = { x: -1000, y: -1000 };
    var out = { srcClean: srcClean };

    function isSepActive(b) {
      return !((b.split && b.split.phase === 'driving') || (b.ai && b.ai.hidden) ||
        (b.boss && (b.boss.phase === 'spawning' || b.boss.phase === 'exploding')));
    }
    function minPairStats(testBugs) {
      var list = ov.getBugs(), minD = 1e9, minRatio = 1e9, marginBad = 0, furnitureBad = 0;
      var tinyD = 1e9, tinyRatio = 1e9;
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (!isSepActive(a)) continue;
        for (var j = i + 1; j < list.length; j++) {
          var c = list[j];
          if (!isSepActive(c) || (testBugs.indexOf(a) < 0 && testBugs.indexOf(c) < 0)) continue;
          var d = Math.hypot(a.x - c.x, a.y - c.y);
          var rr = d / (ov.bodySeparationRadius(a) + ov.bodySeparationRadius(c));
          if (d < minD) minD = d;
          if (rr < minRatio) minRatio = rr;
          if ((a.cfg.id === 'tiny' || c.cfg.id === 'tiny')) {
            if (d < tinyD) tinyD = d;
            if (rr < tinyRatio) tinyRatio = rr;
          }
        }
      }
      for (var k = 0; k < testBugs.length; k++) {
        var b = testBugs[k];
        if (b.x < 23.5 || b.y < 23.5 || b.x > innerWidth - 23.5 || b.y > innerHeight - 23.5) marginBad++;
        if (ob.hits(b.x, b.y, ov.collisionRadius(b))) furnitureBad++;
      }
      return { minD: +minD.toFixed(2), minRatio: +minRatio.toFixed(3),
        tinyMinD: +tinyD.toFixed(2), tinyRatio: +tinyRatio.toFixed(3), marginBad: marginBad, furnitureBad: furnitureBad };
    }

    function prep(b) {
      b.cfg = Object.assign({}, b.cfg, { behavior: '__colTestRun' });
      b.scale = 1; b.split = null; b.ai = null; b.state = 'awake'; b.flying = false;
      b.route = null; b.routeI = 0; b.vx = 0; b.vy = 0;
      b._colDir = null; b._colTarget = null; b._colSpeed = 0; b._sprSpecialUntil = 0;
      b.el.style.opacity = '';
      b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
    }

    try {
      var normals = pool.filter(function(b){ return b.role === 'normal' && !b.boss && b.cfg.id !== 'sleeper' && b.cfg.id !== 'tiny'; });
      function byId(id){ return pool.find(function(b){ return b.role === 'normal' && b.cfg.id === id && !b.boss; }) || normals[0]; }
      var pA = byId('cosmetic'), pB = byId('racer') !== pA ? byId('racer') : normals.find(function(x){ return x !== pA; });
      var tinyB = pool.find(function(b){ return b.cfg.id === 'tiny' && b.role === 'normal'; }) || normals[0];
      var quad = [tinyB];
      ['sly', 'duplicate', 'decoy', 'cosmetic'].forEach(function(id){
        var q = byId(id);
        if (quad.indexOf(q) < 0 && quad.length < 4) quad.push(q);
      });

      // Открытая горизонтальная полоса ~360px для честного теста с настоящим obstacles.resolve
      var lane = null, cx = innerWidth * 0.5, cy = innerHeight * 0.5;
      for (var yy = 110; yy < innerHeight - 110 && !lane; yy += 25) {
        for (var xx = 50; xx < innerWidth - 410; xx += 25) {
          var ok = true;
          for (var dx = 0; dx <= 360; dx += 12) { if (ob.hits(xx + dx, yy, 24) || (ob.walkable && !ob.walkable(xx + dx, yy, 18))) { ok = false; break; } }
          if (ok) { lane = { x: xx, y: yy, cx: xx + 180, cy: yy }; cx = xx + 180; cy = yy; break; }
        }
      }

      beh.__colTestRun = function(bug, dt) {
        var vx = 0, vy = 0;
        if (bug._colTarget) {
          var dx = bug._colTarget.x - bug.x, dy = bug._colTarget.y - bug.y, d = Math.hypot(dx, dy) || 1;
          vx = dx / d * bug._colSpeed; vy = dy / d * bug._colSpeed;
        } else if (bug._colDir) {
          vx = bug._colDir.x * bug._colSpeed; vy = bug._colDir.y * bug._colSpeed;
        }
        bug.vx = vx; bug.vy = vy;
        bug.x += vx * dt; bug.y += vy * dt;
      };

      // Прямой вызов separateBugs с инструментированным getBoundingClientRect
      Element.prototype.getBoundingClientRect = function(){
        grdCalls++;
        return grdOrig.apply(this, arguments);
      };
      for (var g = 0; g < 10; g++) ov.separateBugs(1 / 60);
      Element.prototype.getBoundingClientRect = grdOrig;
      out.grdCalls = grdCalls;

      // Чистая проверка проекции (obstacles.resolve временно заглушён в памяти — возвращаем сразу и в finally)
      st.paused = true;
      ob.resolve = function(){ return false; };

      function runManual(testBugs, setup, dt, sec) {
        setup();
        var steps = Math.round(sec / dt), m = { minD: 1e9, minRatio: 1e9, tinyMinD: 1e9, tinyRatio: 1e9, marginBad: 0, furnitureBad: 0 };
        for (var s = 0; s < steps; s++) {
          ov.step(dt, cursorOff);
          var cur = minPairStats(testBugs);
          if (cur.minD < m.minD) m.minD = cur.minD;
          if (cur.minRatio < m.minRatio) m.minRatio = cur.minRatio;
          if (cur.tinyMinD < m.tinyMinD) m.tinyMinD = cur.tinyMinD;
          if (cur.tinyRatio < m.tinyRatio) m.tinyRatio = cur.tinyRatio;
          m.marginBad += cur.marginBad;
          m.furnitureBad += cur.furnitureBad;
        }
        return { minD: m.minD, minRatio: +m.minRatio.toFixed(3), tinyMinD: m.tinyMinD, tinyRatio: +m.tinyRatio.toFixed(3), marginBad: m.marginBad, furnitureBad: m.furnitureBad };
      }

      function headOnSetup(spd, offY) {
        prep(pA); prep(pB);
        pA.x = cx - 125; pA.y = cy + (offY || 0); pB.x = cx + 125; pB.y = cy - (offY || 0);
        pA._colDir = { x: 1, y: 0 }; pB._colDir = { x: -1, y: 0 };
        pA._colSpeed = spd; pB._colSpeed = spd;
      }
      out.headOn60 = runManual([pA, pB], function(){ headOnSetup(130, 0); }, 1 / 60, 2.2);
      out.headOnDt = runManual([pA, pB], function(){ headOnSetup(130, 0); }, 0.05, 2.0);
      out.offset60 = runManual([pA, pB], function(){ headOnSetup(110, 1.5); }, 1 / 60, 2.2);
      out.offsetDt = runManual([pA, pB], function(){ headOnSetup(110, 1.5); }, 0.05, 2.0);

      function convSetup() {
        var target = { x: cx, y: cy };
        // Подбираем центр, где и цель, и все 4 стартовые точки круга свободны от предметов
        for (var ty = 140; ty < innerHeight - 140; ty += 40) {
          for (var tx = 220; tx < innerWidth - 220; tx += 40) {
            var okC = !ob.hits(tx, ty, 20);
            for (var k = 0; okC && k < 4; k++) {
              var a0 = -Math.PI / 2 + k * Math.PI * 2 / 4;
              if (ob.hits(tx + Math.cos(a0) * 175, ty + Math.sin(a0) * 175, 24)) okC = false;
            }
            if (okC) { target = { x: tx, y: ty }; break; }
          }
          if (target.x !== cx) break;
        }
        quad.forEach(function(b, i){
          prep(b);
          var a = -Math.PI / 2 + i * Math.PI * 2 / quad.length;
          var sx = target.x + Math.cos(a) * 175, sy = target.y + Math.sin(a) * 175;
          if (ob.hits(sx, sy, ov.collisionRadius(b))) { sx = target.x + Math.cos(a) * 120; sy = target.y + Math.sin(a) * 120; }
          b.x = sx; b.y = sy;
          b._colTarget = target; b._colSpeed = 140;
        });
      }
      out.conv60 = runManual(quad, convSetup, 1 / 60, 2.4);
      out.convDt = runManual(quad, convSetup, 0.05, 2.2);

      // С настоящим obstacles.resolve и мебелью: встреча на открытой полосе не толкает жуков под предметы
      ob.resolve = origResolve;
      out.convRealOb = runManual(quad, convSetup, 1 / 60, 1.6);

      // Живой цикл rAF (st.paused=false) в ?fx=full, скорости 130+130 лоб в лоб
      var live = await new Promise(function(resolve){
        headOnSetup(130, 0);
        st.paused = false;
        var t0 = performance.now(), minD = 1e9, minR = 1e9;
        function sample(now){
          var d = Math.hypot(pA.x - pB.x, pA.y - pB.y);
          var r = d / (ov.bodySeparationRadius(pA) + ov.bodySeparationRadius(pB));
          if (d < minD) minD = d;
          if (r < minR) minR = r;
          if (now - t0 < 1500) requestAnimationFrame(sample);
          else resolve({ minD: +minD.toFixed(2), minRatio: +minR.toFixed(3) });
        }
        requestAnimationFrame(sample);
      });
      out.liveHeadOn = live;
      st.paused = origPaused;
    } finally {
      Element.prototype.getBoundingClientRect = grdOrig;
      ob.resolve = origResolve;
      st.paused = origPaused;
      delete beh.__colTestRun;
      saved.forEach(function(s){
        var b = s.b;
        b.cfg = s.cfg; b.x = s.x; b.y = s.y; b.vx = s.vx; b.vy = s.vy; b.scale = s.scale;
        b.state = s.state; b.ai = s.ai; b.route = s.route; b.routeI = s.routeI; b.timer = s.timer;
        b.flying = s.fly; b._sprSpecialUntil = s.spU; b.el.style.opacity = s.elOp;
        b._colDir = null; b._colTarget = null; b._colSpeed = 0;
      });
    }
    return JSON.stringify(out);
  })()`);

  assert.equal(col.srcClean, true, 'в separateBugs нет чтений getBoundingClientRect/offsetWidth/clientWidth');
  assert.equal(col.grdCalls, 0, 'separateBugs реально вызывает 0 чтений layout rect: ' + col.grdCalls);
  const cases = ['headOn60', 'headOnDt', 'offset60', 'offsetDt', 'conv60', 'convDt', 'convRealOb', 'liveHeadOn'];
  for (const k of cases) {
    const c = col[k];
    assert.ok(c, 'есть замер ' + k);
    assert.ok(c.minRatio >= 0.96 && c.minD >= 40,
      k + ': панцири не перекрываются (порог >= 0.96 суммы радиусов и >= 40px; minD=' + c.minD + ', minRatio=' + c.minRatio + ')');
    if (c.marginBad !== undefined) assert.equal(c.marginBad, 0, k + ': жуки не вытолкнуты за пределы viewport');
  }
  for (const k of ['conv60', 'convDt', 'convRealOb']) {
    assert.ok(col[k].tinyRatio >= 0.96 && col[k].tinyMinD >= 30,
      k + ': tiny участвует в неперекрытии и не проходит сквозь других (tinyMinD=' + col[k].tinyMinD + ', tinyRatio=' + col[k].tinyRatio + ')');
  }
  assert.equal(col.convRealOb.furnitureBad, 0, 'совместные проходы separation ↔ obstacles.resolve не оставляют жуков внутри мебели: ' + JSON.stringify(col));
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});


test('smoke: коллизии длинных жуков — панцири sly/racer не перекрываются на перерез и при развороте', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (obb collisions)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready (obb collisions)' });

  const res = await page.evj(`(function(){
    var ov = window.BUGS.overlay, beh = window.BUGS.behaviors, ob = window.BUGS.obstacles;
    var st = window.BUGS.state.runtime, origPaused = st.paused;
    var pool = ov.getBugs().slice();
    var saved = pool.map(function(b){
      return { b: b, cfg: b.cfg, x: b.x, y: b.y, vx: b.vx, vy: b.vy, scale: b.scale, state: b.state, ai: b.ai,
        route: b.route, routeI: b.routeI, timer: b.timer, fly: b.flying, spU: b._sprSpecialUntil,
        elOp: b.el.style.opacity, sprAngle: b.sprAngle };
    });
    var LEN = {
      cosmetic: 123.1, tiny: 121.4, jumper: 104.3, sleeper: 130.1, racer: 112.7,
      flaky: 124.8, duplicate: 115.9, sly: 110.4, decoy: 126.1, boss: 111.8, bossClone: 111.8
    };
    var cursorOff = { x: -1000, y: -1000 }, dt = 1 / 60;
    var out = { passCases: 0, turnCases: 0, frames: 0, obbBad: 0, maxPen: 0, minCenterD: 1e9 };

    function prep(b, behaviorFn) {
      b.cfg = Object.assign({}, b.cfg, { behavior: behaviorFn });
      b.scale = 1; b.split = null; b.ai = null; b.state = 'awake'; b.flying = false;
      b.route = null; b.routeI = 0; b.vx = 0; b.vy = 0;
      b._colDir = null; b._colTarget = null; b._colSpeed = 0; b._sprSpecialUntil = 0;
      b._obbRole = ''; b._obbTurn = 0;
      b.el.style.opacity = '';
      b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
    }

    beh.__obbCrossRun = function(bug, dt) {
      var vx = bug._colDir ? bug._colDir.x * bug._colSpeed : 0;
      var vy = bug._colDir ? bug._colDir.y * bug._colSpeed : 0;
      bug.vx = vx; bug.vy = vy;
      bug.x += vx * dt; bug.y += vy * dt;
    };

    beh.__obbTurnClusterRun = function(bug, dt) {
      bug._obbClock = (bug._obbClock || 0) + dt;
      if (bug._obbRole === 'long') {
        if (!bug._obbNextTurn || bug._obbClock >= bug._obbNextTurn) {
          bug._obbNextTurn = bug._obbClock + 0.25;
          bug._obbTurnIdx = (bug._obbTurnIdx || 0) + 1;
          var baseTurns = [0.4, 2.6, -1.9, 3.0, -1.4, 2.4, 1.1, -2.8];
          var ang0 = baseTurns[bug._obbTurnIdx % baseTurns.length] + bug._obbSeedAng;
          var dxT = bug._obbHome.x - bug.x, dyT = bug._obbHome.y - bug.y;
          var distT = Math.hypot(dxT, dyT);
          if (distT > 92) {
            var homeAng = Math.atan2(dyT, dxT);
            ang0 = homeAng + Math.sin(bug._obbClock * 7 + bug._obbSeedAng) * 0.45;
          }
          bug._obbDirX = Math.cos(ang0); bug._obbDirY = Math.sin(ang0);
        }
      } else {
        var wob = bug._obbBaseAng + 0.7 * Math.sin(bug._obbClock * 1.7 + bug._obbPhase);
        bug._obbDirX = Math.cos(wob); bug._obbDirY = Math.sin(wob);
      }
      bug.vx = (bug._obbDirX || 1) * bug._colSpeed;
      bug.vy = (bug._obbDirY || 0) * bug._colSpeed;
      bug.x += bug.vx * dt; bug.y += bug.vy * dt;
    };

    function halfLenPx(b) {
      var key = b.cfg.spriteId || b.cfg.id;
      return ((LEN[key] || 115) / 192) * b._sprCellPx * (b.scale || 1) / 2;
    }
    function halfWidPx(b) { return 0.43 * 48.6 * b.cfg.size * (b.scale || 1); }

    // Эллипс панциря (полуоси halfL, hw): максимальная глубина захода границы одного эллипса
    // внутрь другого (в долях полуоси, нормированная квадратичная форма < 1 — внутри).
    function ellipsePenetration(a, b) {
      var worst = 0, N = 36;
      for (var pass = 0; pass < 2; pass++) {
        var src = pass === 0 ? a : b, dst = pass === 0 ? b : a;
        var sa = src.sprAngle || 0, da = dst.sprAngle || 0;
        var sux = Math.sin(sa), suy = -Math.cos(sa), svx = Math.cos(sa), svy = Math.sin(sa);
        var dux = Math.sin(da), duy = -Math.cos(da), dvx = Math.cos(da), dvy = Math.sin(da);
        var shl = halfLenPx(src), shw = halfWidPx(src), dhl = halfLenPx(dst), dhw = halfWidPx(dst);
        var cx = src.x - dst.x, cy = src.y - dst.y;
        for (var k = 0; k < N; k++) {
          var t = k * Math.PI * 2 / N, ct = Math.cos(t), st = Math.sin(t);
          var px = cx + sux * shl * ct + svx * shw * st;
          var py = cy + suy * shl * ct + svy * shw * st;
          var u = (px * dux + py * duy) / dhl, v = (px * dvx + py * dvy) / dhw;
          var q = u * u + v * v;
          if (q < 1) {
            // нормированное проникновение переводим в px локальной глубины вдоль радиуса точки
            var rLocal = Math.hypot(px, py), depthPx = (1 - q) * rLocal * 0.5;
            if (depthPx > worst) worst = depthPx;
          }
        }
      }
      return worst;
    }
    function obbPenetration(a, b) {
      var aa = a.sprAngle || 0, ba = b.sprAngle || 0;
      var aux = Math.sin(aa), auy = -Math.cos(aa), avx = Math.cos(aa), avy = Math.sin(aa);
      var bux = Math.sin(ba), buy = -Math.cos(ba), bvx = Math.cos(ba), bvy = Math.sin(ba);
      var ahu = halfLenPx(a), ahv = halfWidPx(a), bhu = halfLenPx(b), bhv = halfWidPx(b);
      var dx = b.x - a.x, dy = b.y - a.y, minOv = Infinity;
      for (var k = 0; k < 4; k++) {
        var lx = k === 0 ? aux : (k === 1 ? avx : (k === 2 ? bux : bvx));
        var ly = k === 0 ? auy : (k === 1 ? avy : (k === 2 ? buy : bvy));
        var proj = Math.abs(dx * lx + dy * ly);
        var ra = ahu * Math.abs(aux * lx + auy * ly) + ahv * Math.abs(avx * lx + avy * ly);
        var rb = bhu * Math.abs(bux * lx + buy * ly) + bhv * Math.abs(bvx * lx + bvy * ly);
        var ovLen = ra + rb - proj;
        if (ovLen <= 0) return 0;
        if (ovLen < minOv) minOv = ovLen;
      }
      return minOv;
    }

    function findOpenCenter(radius) {
      var vw = innerWidth, vh = innerHeight, hz = window.BUGS.hudZone;
      for (var ty = Math.max(105, hz ? hz.bottom + 20 : 105); ty < vh - 95; ty += 30) {
        for (var tx = 120; tx < vw - 120; tx += 30) {
          var ok = true;
          for (var ry = -radius; ry <= radius && ok; ry += 22) {
            for (var rx = -radius; rx <= radius; rx += 22) {
              if (rx * rx + ry * ry > radius * radius) continue;
              var x = tx + rx, y = ty + ry;
              if (ob.hits(x, y, 22) || (ob.walkable && !ob.walkable(x, y, 18))) { ok = false; break; }
              if (hz && x > hz.left - 18 && x < hz.right + 18 && y > hz.top - 18 && y < hz.bottom + 18) { ok = false; break; }
            }
          }
          if (ok) return { x: tx, y: ty };
        }
      }
      return null;
    }

    function pathClear(x0, y0, x1, y1) {
      var steps = 30, hz = window.BUGS.hudZone;
      for (var s = 0; s <= steps; s++) {
        var x = x0 + (x1 - x0) * s / steps, y = y0 + (y1 - y0) * s / steps;
        if (x < 50 || x > innerWidth - 50 || y < 90 || y > innerHeight - 50) return false;
        if (ob.hits(x, y, 24) || (ob.walkable && !ob.walkable(x, y, 20))) return false;
        if (hz && x > hz.left - 30 && x < hz.right + 30 && y > hz.top - 30 && y < hz.bottom + 30) return false;
      }
      return true;
    }

    try {
      st.paused = true;
      var normals = pool.filter(function(b){ return b.role === 'normal' && !b.boss; });
      function byId(id) { return normals.find(function(b){ return b.cfg.id === id; }); }
      var sly = byId('sly'), racer = byId('racer');
      if (!sly || !racer) throw new Error('pool must contain sly and racer');
      var neighborIds = ['duplicate', 'tiny', 'cosmetic', 'decoy'];
      var neighbors = neighborIds.map(byId).filter(Boolean);
      if (neighbors.length < 3) neighbors = normals.filter(function(b){ return b !== sly && b !== racer; }).slice(0, 4);

      var active = [sly, racer].concat(neighbors);
      var activeSet = new Set(active);
      // Остальных жуков паркуем неподвижно и исключаем из separation (ai.hidden → sepSkip)
      pool.forEach(function(b, idx) {
        if (activeSet.has(b)) return;
        prep(b, '__obbCrossRun');
        b.x = 30 + (idx % 18) * 62; b.y = 40 + Math.floor(idx / 18) * 58;
        b.ai = { hidden: true }; b.el.style.opacity = '0';
      });
      active.forEach(function(b){ prep(b, '__obbCrossRun'); });

      out.minAxisClear = 1e9; out.maxEllPen = 0;
      function sampleOBB() {
        out.frames++;
        for (var i = 0; i < active.length; i++) {
          var a = active[i];
          if (a.ai && a.ai.hidden) continue;
          for (var j = i + 1; j < active.length; j++) {
            var b = active[j];
            if (b.ai && b.ai.hidden) continue;
            if (a !== sly && a !== racer && b !== sly && b !== racer) continue;
            var cd = Math.hypot(a.x - b.x, a.y - b.y);
            if (cd < out.minCenterD) out.minCenterD = cd;
            var ac = ellipsePenetration(a, b);
            if (ac > out.maxEllPen) out.maxEllPen = ac;
            if (ac > 1.5) out.obbBad++;
            var pen = obbPenetration(a, b);
            if (pen > out.maxPen) out.maxPen = pen;
          }
        }
      }

      // 1) Перерез/облёт на скоростях flee (190–198 px/s у sly, ~85–121 у соседей), смещение борта 22–36 px
      var centers = [];
      [125, 100, 80].forEach(function(rad){
        for (var ty = 115; ty < innerHeight - 105; ty += 60) {
          for (var tx = 150; tx < innerWidth - 150; tx += 60) {
            var probe = { x: tx, y: ty }, ok = true;
            for (var k = 0; k < 12; k++) {
              var a = k * Math.PI / 6, px = tx + Math.cos(a) * rad, py = ty + Math.sin(a) * rad;
              if (ob.hits(px, py, 22) || px < 55 || px > innerWidth - 55 || py < 95 || py > innerHeight - 50) { ok = false; break; }
            }
            if (ok && !ob.hits(tx, ty, 24)) centers.push(probe);
          }
        }
      });
      var center = findOpenCenter(105) || centers[0];
      if (!center) throw new Error('no open arena for obb crossing');
      var longList = [sly, racer];
      var offsets = [26, -30, 36, -24, 32];
      var crossDegs = [55, 125, 80, 140, 45];
      for (var p = 0; p < 5; p++) {
        var longB = longList[p % 2];
        var thS = (p * 0.63) - 0.5;
        var uxS = Math.cos(thS), uyS = Math.sin(thS), pxS = -uyS, pyS = uxS;
        var nb = neighbors[p % neighbors.length];
        var thB = thS + crossDegs[p] * Math.PI / 180;
        var uxB = Math.cos(thB), uyB = Math.sin(thB);
        var spdS = p % 2 === 0 ? 190 : 198, spdN = 85 + p * 9;
        var off = offsets[p], tc = 0.75, chosen = null;
        for (var ci = 0; ci < centers.length; ci++) {
          var c0 = centers[ci];
          var meetX0 = c0.x + pxS * off, meetY0 = c0.y + pyS * off;
          var s0x = c0.x - uxS * spdS * tc, s0y = c0.y - uyS * spdS * tc;
          var n0x = meetX0 - uxB * spdN * tc, n0y = meetY0 - uyB * spdN * tc;
          var eSx = c0.x + uxS * spdS * (1.8 - tc), eSy = c0.y + uyS * spdS * (1.8 - tc);
          var eNx = meetX0 + uxB * spdN * (1.8 - tc), eNy = meetY0 + uyB * spdN * (1.8 - tc);
          if (pathClear(s0x, s0y, eSx, eSy) && pathClear(n0x, n0y, eNx, eNy)) {
            chosen = { cx: c0.x, cy: c0.y, mx: meetX0, my: meetY0, sx: s0x, sy: s0y, nx: n0x, ny: n0y };
            break;
          }
        }
        if (!chosen) continue;

        active.forEach(function(b, k){
          prep(b, '__obbCrossRun');
          b.x = 45 + k * 75; b.y = 55; b.sprAngle = 0;
          b.ai = { hidden: true };
        });
        longB.ai = null; nb.ai = null;
        longB.x = chosen.sx; longB.y = chosen.sy; longB._colDir = { x: uxS, y: uyS }; longB._colSpeed = spdS;
        longB.sprAngle = Math.atan2(uxS, -uyS);
        nb.x = chosen.nx; nb.y = chosen.ny; nb._colDir = { x: uxB, y: uyB }; nb._colSpeed = spdN;
        nb.sprAngle = Math.atan2(uxB, -uyB);
        out.passCases++;
        for (var s = 0; s < Math.round(1.8 / dt); s++) {
          ov.step(dt, cursorOff);
          sampleOBB();
        }
      }

      // 2) Быстрый разворот sly (и sly+racer) каждые 0.25 с рядом с кластером обычных жуков
      var turnCenter = findOpenCenter(125) || findOpenCenter(100) || center;
      var turnTeams = [[sly], [sly, racer]];
      for (var tCase = 0; tCase < turnTeams.length; tCase++) {
        var team = turnTeams[tCase];
        active.forEach(function(b, k){
          prep(b, '__obbTurnClusterRun');
          b._obbClock = 0; b._obbTurnIdx = 0; b._obbNextTurn = 0; b._obbSeedAng = k * 1.1 + tCase * 0.7;
          var a = k * (Math.PI * 2 / active.length);
          b.x = turnCenter.x + Math.cos(a) * (team.indexOf(b) >= 0 ? 45 : 88);
          b.y = turnCenter.y + Math.sin(a) * (team.indexOf(b) >= 0 ? 45 : 88);
          b.sprAngle = 0;
        });
        team.forEach(function(b, k){
          b._obbRole = 'long'; b._colSpeed = 185;
          b._obbHome = { x: turnCenter.x, y: turnCenter.y };
          b.x = turnCenter.x + (k === 0 ? -35 : 35); b.y = turnCenter.y - 20;
          var initA = k * 1.5; b._obbDirX = Math.cos(initA); b._obbDirY = Math.sin(initA);
          b.sprAngle = Math.atan2(b._obbDirX, -b._obbDirY);
        });
        active.forEach(function(b){
          if (team.indexOf(b) >= 0) return;
          b._obbRole = 'neighbor'; b._colSpeed = 65 + (b._obbSeedAng % 1) * 45;
          b._obbBaseAng = Math.atan2(turnCenter.y - b.y, turnCenter.x - b.x) + Math.PI * 0.5;
          b._obbPhase = b._obbSeedAng;
          b.sprAngle = Math.atan2(Math.cos(b._obbBaseAng), -Math.sin(b._obbBaseAng));
        });
        out.turnCases++;
        for (var ts = 0; ts < Math.round(3.0 / dt); ts++) {
          ov.step(dt, cursorOff);
          sampleOBB();
        }
      }
    } finally {
      st.paused = origPaused;
      delete beh.__obbCrossRun;
      delete beh.__obbTurnClusterRun;
      saved.forEach(function(s){
        var b = s.b;
        b.cfg = s.cfg; b.x = s.x; b.y = s.y; b.vx = s.vx; b.vy = s.vy; b.scale = s.scale;
        b.state = s.state; b.ai = s.ai; b.route = s.route; b.routeI = s.routeI; b.timer = s.timer;
        b.flying = s.fly; b._sprSpecialUntil = s.spU; b.el.style.opacity = s.elOp; b.sprAngle = s.sprAngle;
        b._colDir = null; b._colTarget = null; b._colSpeed = 0;
        b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
      });
    }
      // Замер стоимости separateBugs на живом пуле (без layout-чтений)
      active.forEach(function(b){ b.ai = null; });
      var tS0 = performance.now();
      for (var tSep = 0; tSep < 120; tSep++) ov.separateBugs(dt);
      out.sepMsAvg = +((performance.now() - tS0) / 120).toFixed(4);
      out.maxEllPen = +out.maxEllPen.toFixed(2);
      out.maxPen = +out.maxPen.toFixed(2);
      out.minCenterD = +out.minCenterD.toFixed(2);
      delete out.minAxisClear;
      return JSON.stringify(out);
  })()`);

  assert.equal(res.obbBad, 0, 'панцири (эллипсы панциря модели) не перекрываются у sly/racer (допуск 1.5px): ' + JSON.stringify(res));
  assert.ok(res.maxEllPen <= 1.5, 'глубина перекрытия панцирей <= 1.5px: ' + JSON.stringify(res));
  assert.ok(res.sepMsAvg < 2, 'separateBugs без просадки перфоманса (мс/вызов): ' + res.sepMsAvg);
  assert.ok(res.passCases >= 2, 'выполнено достаточно перерезных сценариев на открытом месте: ' + res.passCases);
  assert.equal(res.turnCases, 2, 'выполнены оба сценария разворота');
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});


test('smoke: коллизии жуков в тесноте у стены/HUD — панцири не перекрываются, в открытой зоне держится pairMin', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (tight collisions)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready (tight collisions)' });

  const res = await page.evj(`(function(){
    var ov = window.BUGS.overlay, beh = window.BUGS.behaviors, ob = window.BUGS.obstacles;
    var st = window.BUGS.state.runtime;
    var origPaused = st.paused;
    var pool = ov.getBugs().slice();
    var saved = pool.map(function(b){
      return { b: b, cfg: b.cfg, x: b.x, y: b.y, vx: b.vx, vy: b.vy, scale: b.scale, state: b.state, ai: b.ai,
        route: b.route, routeI: b.routeI, timer: b.timer, fly: b.flying, spU: b._sprSpecialUntil, elOp: b.el.style.opacity };
    });
    var out = {};
    function isSepActive(b) {
      return !((b.split && b.split.phase === 'driving') || (b.ai && b.ai.hidden) ||
        (b.boss && (b.boss.phase === 'spawning' || b.boss.phase === 'exploding')));
    }
    function shellRad(b) { return 48.6 * b.cfg.size * (b.scale || 1) * 0.43; }
    function prep(b, size) {
      b.cfg = Object.assign({}, b.cfg, { behavior: '__tightColRun' });
      if (size) b.cfg.size = size;
      b.scale = 1; b.split = null; b.ai = null; b.state = 'awake'; b.flying = false;
      b.route = null; b.routeI = 0; b.vx = 0; b.vy = 0;
      b._colTarget = null; b._colSpeed = 0; b._sprSpecialUntil = 0;
      b.el.style.opacity = '';
      b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
    }

    beh.__tightColRun = function(bug, dt) {
      var vx = 0, vy = 0;
      if (bug._colTarget) {
        var dx = bug._colTarget.x - bug.x, dy = bug._colTarget.y - bug.y, d = Math.hypot(dx, dy) || 1;
        vx = dx / d * bug._colSpeed; vy = dy / d * bug._colSpeed;
      }
      bug.vx = vx; bug.vy = vy;
      bug.x += vx * dt; bug.y += vy * dt;
    };

    try {
      st.paused = true;
      var normals = pool.filter(function(b){ return b.role === 'normal' && !b.boss && b.cfg.id !== 'sleeper' && b.cfg.id !== 'tiny'; });
      var team = normals.slice(0, 6);
      if (team.length < 6) team = pool.filter(function(b){ return b.role === 'normal' && !b.boss; }).slice(0, 6);
      team.forEach(function(b, i){ prep(b, i < 2 ? 1.54 : null); });
      var hz = window.BUGS.hudZone;
      var cursorOff = { x: -1000, y: -1000 };

      function sample(testSet, m) {
        var list = ov.getBugs();
        for (var i = 0; i < list.length; i++) {
          var a = list[i];
          if (!isSepActive(a)) continue;
          for (var j = i + 1; j < list.length; j++) {
            var c = list[j];
            if (!isSepActive(c)) continue;
            var d = Math.hypot(a.x - c.x, a.y - c.y);
            var sr = d / (shellRad(a) + shellRad(c));
            if (sr < m.shellMinRatio) m.shellMinRatio = sr;
            if (testSet.indexOf(a) >= 0 || testSet.indexOf(c) >= 0) {
              var rr = d / (ov.bodySeparationRadius(a) + ov.bodySeparationRadius(c));
              if (rr < m.minRatio) m.minRatio = rr;
            }
          }
        }
        for (var k = 0; k < testSet.length; k++) {
          var t = testSet[k];
          if (t.x < 23.5 || t.y < 23.5 || t.x > innerWidth - 23.5 || t.y > innerHeight - 23.5) m.marginBad++;
          if (ob.hits(t.x, t.y, ov.collisionRadius(t))) m.furnitureBad++;
          if (hz && t.x > hz.left - 2 && t.x < hz.right + 2 && t.y > hz.top - 2 && t.y < hz.bottom + 2) m.hudBad++;
        }
      }

      function runScenario(target, steps, dt, speed, arcCenter, findStart) {
        var R = 108;
        team.forEach(function(b, i){
          var a;
          if (arcCenter !== undefined) {
            a = arcCenter + (i / (team.length - 1) - 0.5) * Math.PI * 1.1;
          } else {
            a = -Math.PI / 2 + i * Math.PI * 2 / team.length;
          }
          var pos = findStart ? findStart(target.x, target.y, a) : null;
          if (!pos) {
            pos = { x: target.x + Math.cos(a) * R, y: target.y + Math.sin(a) * R };
          }
          b.x = pos.x; b.y = pos.y;
          b._colTarget = target; b._colSpeed = speed;
        });
        var m = { minRatio: 1e9, shellMinRatio: 1e9, marginBad: 0, furnitureBad: 0, hudBad: 0 };
        for (var s = 0; s < steps; s++) {
          ov.step(dt, cursorOff);
          sample(team, m);
        }
        return { minRatio: +m.minRatio.toFixed(3), shellMinRatio: +m.shellMinRatio.toFixed(4),
          marginBad: m.marginBad, furnitureBad: m.furnitureBad, hudBad: m.hudBad };
      }

      function ringClear(cx, cy, rMin) {
        if (cx < 32 || cy < 32 || cx > innerWidth - 32 || cy > innerHeight - 32) return false;
        if (ob.hits(cx, cy, rMin)) return false;
        if (hz && cx > hz.left - 16 && cx < hz.right + 16 && cy > hz.top - 16 && cy < hz.bottom + 16) return false;
        for (var i = 0; i < 6; i++) {
          var a = -Math.PI / 2 + i * Math.PI * 2 / 6;
          var sx = cx + Math.cos(a) * 108, sy = cy + Math.sin(a) * 108;
          if (sx < 26 || sy < 26 || sx > innerWidth - 26 || sy > innerHeight - 26) return false;
          if (ob.hits(sx, sy, 28)) return false;
          if (hz && sx > hz.left - 12 && sx < hz.right + 12 && sy > hz.top - 12 && sy < hz.bottom + 12) return false;
        }
        return true;
      }

      // 1) Открытая сцена: 2 крупных (size=1.54) + 4 обычных стягиваются в точку
      var openSpot = null;
      for (var oy = 220; oy < innerHeight - 220 && !openSpot; oy += 30) {
        for (var ox = 240; ox < innerWidth - 240; ox += 30) {
          if (ringClear(ox, oy, 30)) { openSpot = { x: ox, y: oy }; break; }
        }
      }
      if (!openSpot) openSpot = { x: innerWidth * 0.5, y: innerHeight * 0.5 };
      out.open = runScenario(openSpot, 120, 1 / 60, 130);
      out.openDt = runScenario(openSpot, 48, 0.05, 130);

      // 2) Теснота у стены и у края HUD: цель вплотную к границе, все давят внутрь
      var hSepL = hz ? hz.left - 12 : -1e6, hSepR = hz ? hz.right + 12 : -1e5;
      var hSepT = hz ? hz.top - 12 : -1e6, hSepB = hz ? hz.bottom + 12 : -1e5;
      function outsideHudSep(px, py) {
        return !(px > hSepL && px < hSepR && py > hSepT && py < hSepB);
      }
      function freeStartNear(cx, cy, a) {
        for (var rr = 0; rr <= 90; rr += 10) {
          var sx = Math.max(25, Math.min(innerWidth - 25, cx + Math.cos(a) * (108 + rr)));
          var sy = Math.max(25, Math.min(innerHeight - 25, cy + Math.sin(a) * (108 + rr)));
          if (outsideHudSep(sx, sy) && !ob.hits(sx, sy, 28)) return { x: sx, y: sy };
        }
        return null;
      }
      var wallTarget = null, wallArc = 0;
      for (var wy = 40; wy <= innerHeight - 40 && !wallTarget; wy += 12) {
        var wl = { x: 25, y: wy };
        if (outsideHudSep(wl.x, wl.y) && !ob.hits(wl.x, wl.y, 28) && freeStartNear(wl.x, wl.y, -0.5) && freeStartNear(wl.x, wl.y, 0.5)) {
          wallTarget = wl; wallArc = 0;
        }
      }
      if (!wallTarget) {
        for (var wy2 = 40; wy2 <= innerHeight - 40 && !wallTarget; wy2 += 12) {
          var wr = { x: innerWidth - 25, y: wy2 };
          if (outsideHudSep(wr.x, wr.y) && !ob.hits(wr.x, wr.y, 28) && freeStartNear(wr.x, wr.y, Math.PI - 0.5) && freeStartNear(wr.x, wr.y, Math.PI + 0.5)) {
            wallTarget = wr; wallArc = Math.PI;
          }
        }
      }
      if (!wallTarget) wallTarget = { x: openSpot.x, y: openSpot.y };
      out.wall = runScenario(wallTarget, 120, 1 / 60, 125, wallArc, freeStartNear);
      out.wallDt = runScenario(wallTarget, 44, 0.05, 125, wallArc, freeStartNear);

      // Теснота именно у края HUD (справа от блокнота, с упором в границу hudZone)
      var hudTarget = null, hudArc = 0;
      if (hz) {
        for (var hy3 = hSepT - 30; hy3 <= Math.min(innerHeight - 40, hSepB + 30) && !hudTarget; hy3 += 12) {
          var hp = { x: hSepR - 2, y: hy3 };
          if (hy3 > 30 && hy3 < innerHeight - 30 && !ob.hits(hp.x, hp.y, 26) && freeStartNear(hp.x, hp.y, 0) && freeStartNear(hp.x, hp.y, -0.4) && freeStartNear(hp.x, hp.y, 0.4)) {
            hudTarget = hp; hudArc = 0; // подход со стороны комнаты справа
          }
        }
        if (!hudTarget) {
          for (var hx3 = hSepL + 20; hx3 <= Math.min(innerWidth - 60, hSepR - 20) && !hudTarget; hx3 += 16) {
            var hp2 = { x: hx3, y: hSepT - 2 };
            if (!ob.hits(hp2.x, hp2.y, 26) && freeStartNear(hp2.x, hp2.y, -Math.PI / 2)) {
              hudTarget = hp2; hudArc = -Math.PI / 2;
            }
          }
        }
      }
      if (hudTarget) {
        out.hudEdge = runScenario(hudTarget, 120, 1 / 60, 125, hudArc, freeStartNear);
        out.hudEdgeDt = runScenario(hudTarget, 44, 0.05, 125, hudArc, freeStartNear);
      }
    } finally {
      delete beh.__tightColRun;
      st.paused = origPaused;
      saved.forEach(function(s){
        var b = s.b;
        b.cfg = s.cfg; b.x = s.x; b.y = s.y; b.vx = s.vx; b.vy = s.vy; b.scale = s.scale;
        b.state = s.state; b.ai = s.ai; b.route = s.route; b.routeI = s.routeI; b.timer = s.timer;
        b.flying = s.fly; b._sprSpecialUntil = s.spU; b.el.style.opacity = s.elOp;
        b._colTarget = null; b._colSpeed = 0;
      });
    }
    return JSON.stringify(out);
  })()`);

  for (const k of ['open', 'openDt']) {
    const c = res[k];
    assert.ok(c.minRatio >= 0.96, k + ': в открытой зоне держится pairMin с допуском 0.96: ' + JSON.stringify(c));
  }
  for (const k of ['open', 'openDt', 'wall', 'wallDt', 'hudEdge', 'hudEdgeDt']) {
    const c = res[k];
    if (!c) continue;
    assert.ok(c.shellMinRatio >= 1, k + ': настоящие радиусы панциря (0.43·BASE·size) нигде не перекрываются: ' + JSON.stringify(c));
    assert.equal(c.marginBad, 0, k + ': жуки в пределах viewport: ' + JSON.stringify(c));
    assert.equal(c.furnitureBad, 0, k + ': жуки не внутри мебели (настоящий obstacles.resolve): ' + JSON.stringify(c));
    assert.equal(c.hudBad, 0, k + ': жуки не заходят под HUD: ' + JSON.stringify(c));
  }
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});

test('smoke: коллизии — буксовка исключена при давлении, распределение равномерное', async () => {
  const exBefore = page.exceptions.length;
  const errBefore = page.consoleErrors.length;

  await page.navigate(url + '&fx=full');
  await waitFor(async () => page.ev('!!window.__BUGS_LOADED__'), { timeout: 30000, message: 'bugs loader (jam spread)' });
  await startHunt();
  await waitFor(async () => page.ev('window.BUGS_SPRITE_ATLAS_READY === true'), { timeout: 12000, message: 'sprite atlas ready (jam spread)' });

  const res = await page.evj(`(function(){
    var ov = window.BUGS.overlay, beh = window.BUGS.behaviors, ob = window.BUGS.obstacles, nav = window.BUGS.nav;
    var st = window.BUGS.state.runtime, origPaused = st.paused, cursorOff = { x: -1000, y: -1000 }, dt = 1 / 60;
    var pool = ov.getBugs().slice();
    var saved = pool.map(function(b){
      return { b: b, cfg: b.cfg, x: b.x, y: b.y, vx: b.vx, vy: b.vy, scale: b.scale, state: b.state, ai: b.ai,
        route: b.route, routeI: b.routeI, routeGoal: b.routeGoal || null, timer: b.timer, fly: b.flying,
        sprAngle: b.sprAngle, spU: b._sprSpecialUntil, elOp: b.el.style.opacity };
    });
    var LEN = { cosmetic: 123.1, tiny: 121.4, jumper: 104.3, sleeper: 130.1, racer: 112.7,
      flaky: 124.8, duplicate: 115.9, sly: 110.4, decoy: 126.1 };
    function halfLen(b) { return ((LEN[b.cfg.spriteId || b.cfg.id] || 115) / 192) * b._sprCellPx * (b.scale || 1) / 2; }
    function halfWid(b) { return 0.43 * 48.6 * b.cfg.size * (b.scale || 1); }
    function shellPen(a, b) {
      var worst = 0, N = 36;
      for (var pass = 0; pass < 2; pass++) {
        var src = pass === 0 ? a : b, dst = pass === 0 ? b : a;
        var sa = src.sprAngle || 0, da = dst.sprAngle || 0;
        var sux = Math.sin(sa), suy = -Math.cos(sa), svx = Math.cos(sa), svy = Math.sin(sa);
        var dux = Math.sin(da), duy = -Math.cos(da), dvx = Math.cos(da), dvy = Math.sin(da);
        var shl = halfLen(src), shw = halfWid(src), dhl = halfLen(dst), dhw = halfWid(dst);
        var cx = src.x - dst.x, cy = src.y - dst.y;
        for (var k = 0; k < N; k++) {
          var t = k * Math.PI * 2 / N, ct = Math.cos(t), st = Math.sin(t);
          var px = cx + sux * shl * ct + svx * shw * st, py = cy + suy * shl * ct + svy * shw * st;
          var u = (px * dux + py * duy) / dhl, v = (px * dvx + py * dvy) / dhw, q = u * u + v * v;
          if (q < 1) {
            var depthPx = (1 - q) * Math.hypot(px, py) * 0.5;
            if (depthPx > worst) worst = depthPx;
          }
        }
      }
      return worst;
    }
    function prep(b, behavior) {
      b.cfg = Object.assign({}, b.cfg, { behavior: behavior });
      b.scale = 1; b.split = null; b.ai = null; b.state = 'awake'; b.flying = false;
      b.route = null; b.routeI = 0; b.routeGoal = null; b.timer = 10; b.vx = 0; b.vy = 0;
      b._unstickT = 0; b._mcX = null; b._mcT = 0; b._routeCheckT = 0.1; b._avoidSideT = 0;
      b._sprSpecialUntil = 0; b.el.style.opacity = '';
      b.el.classList.remove('is-sleeping', 'is-crouching', 'is-splitting', 'is-replicating', 'bug-spr-special-on', 'is-flying');
    }

    var out = { oscWindows: 0, windows: 0, maxStillT: 0, minRatio: 1e9, maxOBBPen: 0, marginBad: 0, furnitureBad: 0, hudBad: 0, startHits: 0, furnEx: [] };
    var normals = pool.filter(function(b){ return b.role === 'normal' && !b.boss; });
    function byId(id){ return normals.find(function(b){ return b.cfg.id === id; }); }
    var team = ['sly', 'racer', 'duplicate', 'cosmetic', 'decoy', 'flaky'].map(byId).filter(Boolean);
    if (team.length < 5) team = normals.slice(0, 6);
    var teamSet = new Set(team);

    function clearPlace(b) { b.route = null; b.routeI = 0; b.routeGoal = null; b._unstickT = 0; b._mcX = null; b._mcT = 0; }
    beh.__jamRouteRun = function(bug, dt2) {
      bug._jamClock = (bug._jamClock || 0) + dt2;
      var slot = Math.floor(bug._jamClock / bug._jamPeriod);
      if (!bug._jamSlot) bug._jamSlot = 0;
      if (slot !== bug._jamSlot || !bug.route) {
        bug._jamSlot = slot;
        var g = (slot & 1) ? bug._jamGoalB : bug._jamGoalA;
        beh.routeTo(bug, g.x, g.y);
      }
      beh.followRoute(bug, dt2, bug._jamSpeed, 0);
    };

    function runJam(goal, starts, sec, seed) {
      team.forEach(function(b, i){
        prep(b, '__jamRouteRun');
        b.x = starts[i].x; b.y = starts[i].y;
        if (ob.hits(b.x, b.y, ov.collisionRadius(b))) out.startHits++;
        var a = Math.atan2(starts[i].y - goal.y, starts[i].x - goal.x);
        b._jamGoalA = { x: goal.x + Math.cos(a) * 14, y: goal.y + Math.sin(a) * 14 };
        var a2 = a + 1.2 + (i % 2) * 0.6;
        b._jamGoalB = { x: goal.x + Math.cos(a2) * 115, y: goal.y + Math.sin(a2) * 115 };
        b._jamSpeed = 118 + (i % 3) * 17;
        b._jamPeriod = 1.45 + (i % 3) * 0.21;
        b._jamClock = (seed || 0) * 0.13;
        b._jamSlot = 0;
      });
      var prevRoute = team.map(function(){ return null; });
      var stillT = team.map(function(){ return 0; });
      var hist = team.map(function(){ return []; });
      var steps = Math.round(sec / dt), lastSample = -1;
      for (var s = 0; s < steps; s++) {
        var t = (s + 1) * dt;
        var px = team.map(function(b){ return b.x; }), py = team.map(function(b){ return b.y; });
        ov.step(dt, cursorOff);
        for (var i = 0; i < team.length; i++) {
          var b = team[i];
          var activeR = !!(b.route && b.routeI < b.route.length);
          var sameR = activeR && b.route === prevRoute[i];
          var stepD = Math.hypot(b.x - px[i], b.y - py[i]);
          if (activeR && sameR && stepD < 0.25) stillT[i] += dt; else stillT[i] = 0;
          if (stillT[i] > out.maxStillT) out.maxStillT = +stillT[i].toFixed(3);
          prevRoute[i] = activeR ? b.route : null;

          if (b.x < 23.5 || b.y < 23.5 || b.x > innerWidth - 23.5 || b.y > innerHeight - 23.5) out.marginBad++;
          if (ob.hits(b.x, b.y, ov.collisionRadius(b))) {
            out.furnitureBad++;
            if (out.furnEx.length < 4) out.furnEx.push({ id: b.cfg.id, x: +b.x.toFixed(1), y: +b.y.toFixed(1), cr: +ov.collisionRadius(b).toFixed(1), s: s });
          }
          var hz = window.BUGS.hudZone;
          if (hz && b.x > hz.left - 2 && b.x < hz.right + 2 && b.y > hz.top - 2 && b.y < hz.bottom + 2) out.hudBad++;

          for (var j = i + 1; j < team.length; j++) {
            var c = team[j], d = Math.hypot(b.x - c.x, b.y - c.y);
            var rr = d / (ov.bodySeparationRadius(b) + ov.bodySeparationRadius(c));
            if (rr < out.minRatio) out.minRatio = +rr.toFixed(3);
            var op = shellPen(b, c);
            if (op > out.maxOBBPen) out.maxOBBPen = +op.toFixed(3);
          }
          var mv = !(b._sprFlying || b.flying);
          var nbD = 1e9;
          for (var nbI = 0; nbI < team.length; nbI++) if (nbI !== i) { var nd = Math.hypot(b.x - team[nbI].x, b.y - team[nbI].y); if (nd < nbD) nbD = nd; }
          var h = hist[i];
          h.push({ t: t, x: b.x, y: b.y, mv: mv, nb: Math.round(nbD), vx: Math.round(b.vx || 0), stx: +(b.x - px[i]).toFixed(1), ut: b._unstickT > 0 ? 1 : 0, ri: b.routeI || 0, rl: b.route ? b.route.length : 0 });
          while (h.length > 2 && h[0].t < t - 0.56) h.shift();
          if (s % 6 === 0 && t >= 0.5) {
            var startK = 0;
            while (startK < h.length - 2 && h[startK + 1].t <= t - 0.43) startK++;
            var span = t - h[startK].t, path = 0, mvN = 0;
            for (var q = startK; q < h.length; q++) { if (h[q].mv) mvN++; }
            var netDx = b.x - h[startK].x, netDy = b.y - h[startK].y;
            var net = Math.hypot(netDx, netDy), farD2 = 0, axDx = netDx, axDy = netDy;
            for (var qf = startK + 1; qf < h.length; qf++) {
              var fdx = h[qf].x - h[startK].x, fdy = h[qf].y - h[startK].y, fd2 = fdx * fdx + fdy * fdy;
              if (fd2 > farD2) { farD2 = fd2; axDx = fdx; axDy = fdy; }
            }
            var axLen = Math.sqrt(farD2), ux = axLen > 1e-3 ? axDx / axLen : 1, uy = axLen > 1e-3 ? axDy / axLen : 0;
            var reversals = 0, legDir = 0, extS = 0, curS = 0;
            for (var q2 = startK + 1; q2 < h.length; q2++) {
              var sx1 = h[q2].x - h[q2 - 1].x, sy1 = h[q2].y - h[q2 - 1].y;
              path += Math.hypot(sx1, sy1);
              curS += sx1 * ux + sy1 * uy;
              if (legDir === 0) {
                if (Math.abs(curS) >= 2) { legDir = curS > 0 ? 1 : -1; extS = curS; }
              } else if (legDir > 0) {
                if (curS > extS) extS = curS;
                else if (extS - curS >= 2) { reversals++; legDir = -1; extS = curS; }
              } else {
                if (curS < extS) extS = curS;
                else if (curS - extS >= 2) { reversals++; legDir = 1; extS = curS; }
              }
            }
            if (span >= 0.42 && mvN >= (h.length - startK) * 0.8) {
              out.windows++;
              if (path > 12 && net < 4 && reversals >= 3) {
                out.oscWindows++;
                if (!out.oscDiag) out.oscDiag = [];
                if (out.oscDiag.length < 3) {
                  var ptsRel = [];
                  var nbRel = [];
                  for (var qp = startK; qp < h.length; qp += 2) { ptsRel.push(Math.round(h[qp].x - h[startK].x) + ',' + Math.round(h[qp].y - h[startK].y)); nbRel.push(h[qp].nb + (h[qp].ut ? '*' : '') + ':' + h[qp].ri + '/' + h[qp].rl); }
                  out.oscDiag.push({ role: b.cfg.id, mode: seed, path: Math.round(path), net: +net.toFixed(2), rev: reversals, sprDeg: Math.round((b.sprAngle || 0) * 180 / Math.PI), vx: h.slice(startK).map(function(e){ return e.vx; }).join(','), stx: h.slice(startK).map(function(e){ return e.stx; }).join(','), pts: ptsRel.join(' '), nb: nbRel.join(' ') });
                }
              }
            }
          }
        }
      }
    }

    try {
      st.paused = true;
      pool.forEach(function(b, idx){
        if (teamSet.has(b)) return;
        prep(b, '__jamIdle');
        b.x = 40 + (idx % 12) * 105; b.y = 40 + Math.floor(idx / 12) * 70;
        b.ai = { hidden: true }; b.el.style.opacity = '0';
      });

      nav.ensure(24);
      var openGoal = null, openStarts = null;
      for (var ty = 110; ty < innerHeight - 110 && !openGoal; ty += 36) {
        for (var tx = 210; tx < innerWidth - 210 && !openGoal; tx += 36) {
          if (!nav.passable(tx, ty, 40) || ob.hits(tx, ty, 56)) continue;
          var pts = [];
          for (var rr = 135; rr <= 215 && pts.length < team.length; rr += 40) {
            for (var a = 0; a < Math.PI * 2 && pts.length < team.length; a += Math.PI / 16) {
              var sx = tx + Math.cos(a) * rr, sy = ty + Math.sin(a) * rr;
              if (sx < 40 || sx > innerWidth - 40 || sy < 40 || sy > innerHeight - 40) continue;
              if (!nav.passable(sx, sy, 24) || ob.hits(sx, sy, 32) || !nav.path(sx, sy, tx, ty, 24)) continue;
              var far = true;
              for (var p = 0; p < pts.length; p++) if (Math.hypot(pts[p].x - sx, pts[p].y - sy) < 55) far = false;
              if (far) pts.push({ x: sx, y: sy });
            }
          }
          if (pts.length >= team.length) { openGoal = { x: tx, y: ty }; openStarts = pts; }
        }
      }
      if (!openGoal) throw new Error('jam spread: открытая площадка для сценария не найдена');
      out.hasOpenCase = true;
      runJam(openGoal, openStarts, 5.2, 1);

      var wallGoal = null, wallStarts = null, wallBestStarts = 0;
      for (var wy = 100; wy < innerHeight - 70 && !wallGoal; wy += 18) {
        for (var wx = 55; wx < innerWidth - 55 && !wallGoal; wx += 18) {
          if (!nav.passable(wx, wy, 24)) continue;
          for (var waDir = 0; waDir < Math.PI * 2 && !wallGoal; waDir += Math.PI / 8) {
            var dirX = Math.cos(waDir), dirY = Math.sin(waDir);
            if (nav.passable(wx + dirX * 30, wy + dirY * 30, 24)) continue;
            var baseA = Math.atan2(-dirY, -dirX), wpts = [];
            for (var wr = 130; wr <= 170 && wpts.length < team.length; wr += 40) {
              for (var wa = -1.3; wa <= 1.31 && wpts.length < team.length; wa += 0.14) {
                var wsx = wx + Math.cos(baseA + wa) * wr, wsy = wy + Math.sin(baseA + wa) * wr;
                if (wsx < 32 || wsx > innerWidth - 32 || wsy < 32 || wsy > innerHeight - 32) continue;
                if (!nav.passable(wsx, wsy, 24) || ob.hits(wsx, wsy, 32) || !nav.path(wsx, wsy, wx, wy, 24)) continue;
                var far = true;
                for (var wp = 0; wp < wpts.length; wp++) if (Math.hypot(wpts[wp].x - wsx, wpts[wp].y - wsy) < 52) far = false;
                if (far) wpts.push({ x: wsx, y: wsy });
              }
            }
            if (wpts.length > wallBestStarts) wallBestStarts = wpts.length;
            if (wpts.length >= team.length) { wallGoal = { x: wx, y: wy }; wallStarts = wpts; }
          }
        }
      }
      out.wallBestStarts = wallBestStarts;
      out.hasWallCase = !!wallGoal;
      if (!wallGoal) throw new Error('jam spread: граница для wall-сценария не найдена (bestStarts=' + wallBestStarts + ', navOpen=' + nav.stats(24).open + ')');
      runJam(wallGoal, wallStarts, 4.0, 2);

      // Стоящие состояния не держат активный маршрут.
      var sleeper = byId('sleeper') || normals[0];
      prep(sleeper, 'sleep'); sleeper.state = 'asleep'; sleeper.timer = 10;
      sleeper.route = [{ x: sleeper.x + 160, y: sleeper.y }]; sleeper.routeI = 0; sleeper.routeGoal = { x: sleeper.x + 160, y: sleeper.y };
      beh.sleep(sleeper, dt, cursorOff);
      out.sleepRouteCleared = sleeper.route === null && sleeper.routeI === 0;

      var hopper = normals.find(function(b){ return b !== sleeper && b.cfg.id !== 'sleeper'; });
      prep(hopper, 'hop'); hopper.ai = { phase: 'rest', t: 1 };
      hopper.route = [{ x: hopper.x + 120, y: hopper.y }]; hopper.routeI = 0; hopper.routeGoal = { x: hopper.x + 120, y: hopper.y };
      beh.hop(hopper, dt, cursorOff);
      out.restRouteCleared = hopper.route === null && hopper.routeI === 0;

      // Распределение при обычных поведениях из текущего (после давления) положения.
      saved.forEach(function(s){
        var b = s.b;
        b.cfg = s.cfg; b.x = s.x; b.y = s.y; b.vx = s.vx; b.vy = s.vy; b.state = s.state; b.ai = s.ai; b.timer = s.timer; b.flying = s.fly;
        b.route = null; b.routeI = 0; b.routeGoal = null; b._unstickT = 0; b._mcX = null; b._mcT = 0;
        b.el.style.opacity = s.elOp; b.scale = s.scale;
        if (b.cfg.behavior === 'sleep') { b.state = 'awake'; b.timer = 2.5; }
      });
      pool.forEach(function(b){
        if (b.role === 'normal' && !b.boss) { b.ai = b.ai || {}; }
      });
      var chiSum = 0, chiN = 0, nnSum = 0, nnN = 0, clumpFrames = 0, distFrames = 0;
      for (var ds = 0; ds < 360; ds++) {
        ov.step(dt, cursorOff);
        if (ds % 6 !== 0) continue;
        var act = pool.filter(function(b){ return b.el && b.el.isConnected && !b.dead && !(b.ai && b.ai.hidden) && !(b.split && b.split.phase === 'driving'); });
        if (!act.length) continue;
        distFrames++;
        var g = new Array(16).fill(0), clumped = false;
        for (var di = 0; di < act.length; di++) {
          var gx = Math.min(3, Math.max(0, Math.floor(act[di].x / innerWidth * 4)));
          var gy = Math.min(3, Math.max(0, Math.floor(act[di].y / innerHeight * 4)));
          g[gy * 4 + gx]++;
          var nn = Infinity, closeN = 0;
          for (var dj = 0; dj < act.length; dj++) if (di !== dj) {
            var dd = Math.hypot(act[di].x - act[dj].x, act[di].y - act[dj].y);
            if (dd < nn) nn = dd;
            if (dd < 150) closeN++;
          }
          if (closeN >= 3) clumped = true;
          nnSum += nn; nnN++;
        }
        if (clumped) clumpFrames++;
        var ex = act.length / 16, c2 = 0;
        for (var gi = 0; gi < 16; gi++) c2 += (g[gi] - ex) * (g[gi] - ex) / Math.max(0.5, ex);
        chiSum += c2; chiN++;
      }
      out.distMeanNN = +(nnSum / Math.max(1, nnN)).toFixed(1);
      out.distMeanChi2 = +(chiSum / Math.max(1, chiN)).toFixed(2);
      out.distClumpPct = +(100 * clumpFrames / Math.max(1, distFrames)).toFixed(2);
    } finally {
      delete beh.__jamRouteRun;
      st.paused = origPaused;
      saved.forEach(function(s){
        var b = s.b;
        b.cfg = s.cfg; b.x = s.x; b.y = s.y; b.vx = s.vx; b.vy = s.vy; b.scale = s.scale;
        b.state = s.state; b.ai = s.ai; b.route = s.route; b.routeI = s.routeI; b.routeGoal = s.routeGoal;
        b.timer = s.timer; b.flying = s.fly; b.sprAngle = s.sprAngle; b._sprSpecialUntil = s.spU; b.el.style.opacity = s.elOp;
        b._unstickT = 0; b._mcX = null; b._mcT = 0; b._avoidSideT = 0; b._jamGoalA = null; b._jamGoalB = null;
      });
    }
    out.minRatio = +out.minRatio.toFixed(3); out.maxOBBPen = +out.maxOBBPen.toFixed(3);
    out.oscPct = +(100 * out.oscWindows / Math.max(1, out.windows)).toFixed(2);
    return JSON.stringify(out);
  })()`);

  assert.ok(res.hasWallCase && res.hasOpenCase, 'построены оба сценария (open и wall): ' + JSON.stringify(res));
  assert.ok(res.windows >= 60, 'замерено достаточно активных окон: ' + JSON.stringify(res));
  assert.ok(res.oscPct <= 1, 'буксовка (путь >12px, смещение <3px за 0.43с) <= 1% окон: ' + JSON.stringify(res));
  assert.ok(res.maxStillT < 0.6, 'стояние на одном активном маршруте < 0.6с: ' + JSON.stringify(res));
  assert.ok(res.startHits === 0 && res.minRatio >= 0.96 && res.maxOBBPen <= 1.5, 'панцири не перекрываются (капсулы, панцирь и minRatio): ' + JSON.stringify(res));
  assert.equal(res.marginBad, 0, 'жуки в границах зоны: ' + JSON.stringify(res));
  assert.equal(res.furnitureBad, 0, 'жуки вне мебели: ' + JSON.stringify(res));
  assert.equal(res.hudBad, 0, 'жуки не под HUD: ' + JSON.stringify(res));
  assert.equal(res.sleepRouteCleared, true, 'у спящего жука route сброшен');
  assert.equal(res.restRouteCleared, true, 'у стоящего jumper route сброшен');
  assert.ok(res.distMeanNN >= 125 && res.distMeanChi2 <= 25 && res.distClumpPct <= 15,
    'равномерное распределение на обычном ov.step: ' + JSON.stringify(res));
  assert.equal(page.exceptions.length, exBefore, 'исключения: ' + page.exceptions.slice(exBefore).join('; '));
  assert.equal(page.consoleErrors.length, errBefore, 'console.error: ' + page.consoleErrors.slice(errBefore).join('; '));
});
