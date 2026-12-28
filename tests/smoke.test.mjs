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
  // Босс тоже вырос на 35%: 1-й раунд 68px, 3-й 116.6px, взрыв ~141px (было 50.4/86.4/104.4).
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
        var leg = document.querySelector('.bug-layer .bug-leg');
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
