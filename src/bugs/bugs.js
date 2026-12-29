// src/bugs/bugs.js
// Точка входа пасхалки «Баги в портфолио» (desktop only, ≥1024px).
// Загружается последним среди src/bugs/*.js и читает window.BUGS.*.
window.BUGS = window.BUGS || {};

window.BUGS.entry = (function () {
  'use strict';

  var DESKTOP_MQ = '(min-width: 1024px)';
  var APPEAR_MS = 2000;   // задержка появления триггера после входа в карточку сайта
  var ASSET_WAIT_MS = 4000; // сколько ждём BUGS_ASSETS.ensureReady(), затем возвращаем жука
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Лёгкий рендер пасхалки: тихий режим (perf-lite) ИЛИ слабый GPU-профиль (fx-low).
  // fx-low ставится по renderer GPU / ?fx=low и не трогает остальные эффекты сайта.
  function isLite() { return document.documentElement.classList.contains('perf-lite') || document.documentElement.classList.contains('fx-low'); }

  var siteCard = null;
  var trigger = null;
  var rafId = null;
  var loopTimer = null;
  var lastT = 0;
  var cursor = { x: -1000, y: -1000 };
  var appearTimer = null;
  var inView = true;
  var observer = null;
  var returnFocusOnShow = false; // вернуть фокус на триггер после выхода (кнопка/ESC)

  var state = window.BUGS.state;
  var overlay = window.BUGS.overlay;
  var toasts = window.BUGS.toasts;
  var popup = window.BUGS.popup;

  function init() {
    if (!window.matchMedia(DESKTOP_MQ).matches) return; // §12
    siteCard = document.getElementById('siteCard');
    if (!siteCard) return;

    // Состояние сессионное: при перезагрузке страницы пасхалка
    // сбрасывается и доступна заново (триггер показывается снова).
    setupTrigger();
    setupCardClick();
    setupCursor();
    setupObserver();
    setupPathSync();
    setupGlobalKeys();
    armAppear();
  }

  /* ---------- триггер ---------- */

  function setupTrigger() {
    trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'bug-trigger bug-shape-antennae bug-trigger-sprite';
    // data-i18n-aria: сайт сам обновит aria-label при смене языка
    trigger.setAttribute('data-i18n-aria', 'bugs.trigger');
    var tCell = Math.round(26 / 84 * 192 * 100) / 100;
    var tBgSize = (tCell * 8).toFixed(2) + 'px ' + tCell.toFixed(2) + 'px';
    var layersHtml = '';
    for (var ti = 0; ti < 8; ti++) {
      layersHtml += '<span class="bug-trig-f bug-trig-f' + ti + '" style="background-size:' + tBgSize + ';background-position:' + (-ti * tCell) + 'px 0px"></span>';
    }
    var legsHtml = '';
    for (var li = 0; li < 6; li++) legsHtml += '<span class="bug-leg"></span>';
    trigger.innerHTML =
      '<span class="bug-inner">' +
        '<span class="bug-trig-spr" style="width:' + tCell + 'px;height:' + tCell + 'px;margin-left:' + (-tCell / 2) + 'px;margin-top:' + (-tCell / 2) + 'px">' +
          '<span class="bug-trig-rot">' +
            '<span class="bug-trig-spr-s"><span class="bug-trig-spr-b">' + layersHtml + '</span></span>' +
          '</span>' +
        '</span>' +
        '<span class="bug-legs">' + legsHtml + '</span>' +
        '<span class="bug-body">' +
          '<span class="bug-shell"></span>' +
          '<span class="bug-eyes">' +
            '<span class="bug-eye"><span class="pupil"></span></span>' +
            '<span class="bug-eye"><span class="pupil"></span></span>' +
          '</span>' +
          '<span class="bug-antennae"><span></span><span></span></span>' +
        '</span>' +
      '</span>';
    trig.rotEl = trigger.querySelector('.bug-trig-rot');
    trigger.addEventListener('click', startGame); // <button> нативно ловит Enter/Space → click
    // Триггер живёт внутри карточки сайта: жук ходит по её верхнему ребру.
    siteCard.appendChild(trigger);
  }

  // Клик по карточке сайта запускает игру, когда жук уже вылез. Ссылок и других
  // интерактивных элементов в карточке нет; <button> триггера обрабатывает себя сам.
  function setupCardClick() {
    siteCard.addEventListener('click', function (e) {
      if (!trigger || !trigger.classList.contains('show')) return;
      if (e.target && e.target.closest && e.target.closest('a, button, input, textarea, select, label, summary')) return;
      startGame();
    });
  }

  function showTrigger() {
    if (state.runtime.layerActive || state.runtime.popupShown) return;
    if (!inView) return;
    if (trigger) {
      trigger.setAttribute('aria-label', window.BUGS.i18n.t('bugs.trigger', 'Secret bug: open the “Bugs in the Portfolio” game'));
      trigger.classList.add('show');
      siteCard.classList.add('bugs-ready');
      initTriggerArrival();
      placeTrigger();
      startTriggerAnim();
      if (returnFocusOnShow) {
        returnFocusOnShow = false;
        // visibility переключается вместе с классом .show: фокусируем после пересчёта стилей
        setTimeout(function () {
          if (trigger && trigger.classList.contains('show')) {
            focusTriggerQuiet(trigger);
            trigger.focus({ preventScroll: true });
          }
        }, 30);
      }
    }
  }

  // Возврат фокуса после Esc без кольца :focus-visible до следующего ввода/blur.
  function focusTriggerQuiet(el) {
    if (!el) return;
    if (el._clearQuietFocus) el._clearQuietFocus();
    el.classList.add('focus-quiet');
    var onInput = function () { cleanup(); };
    var cleanup = function () {
      el.removeEventListener('blur', cleanup);
      window.removeEventListener('keydown', onInput, true);
      window.removeEventListener('pointerdown', onInput, true);
      el.classList.remove('focus-quiet');
      if (el._clearQuietFocus === cleanup) el._clearQuietFocus = null;
    };
    el._clearQuietFocus = cleanup;
    el.addEventListener('blur', cleanup);
    window.addEventListener('keydown', onInput, true);
    window.addEventListener('pointerdown', onInput, true);
  }
  window.BUGS.quietFocus = focusTriggerQuiet;

  function hideTrigger() {
    if (trigger) {
      if (trigger._clearQuietFocus) trigger._clearQuietFocus();
      trigger.classList.remove('show');
      stopTriggerAnim();
    }
    if (siteCard) siteCard.classList.remove('bugs-ready');
  }

  /* ---------- триггер ходит по верхнему ребру карточки сайта ---------- */

  var TRIGGER_PAD = 14;     // насколько силуэт выступает за край карточки
  var TRIGGER_SPEED = 46;   // px/с, спокойный шаг по верхнему ребру

  var trig = {
    rafId: null,
    timerId: null,
    lastT: 0,
    x: 0,                    // позиция вдоль верхнего ребра
    dir: 1,                  // 1: слева направо, -1: обратно
    squatting: false,
    squatTimer: 0,
    squatCooldown: 5,
    phase: 'idle',           // idle | fly | land | walk
    flyT: 0,
    flyDur: 1.55,
    landTimer: 0,
    landX: 0,
    landY: 0,
    startX: 0,
    startY: 0,
    endX: 0,
    endY: 0,
    ctrlX: 0,
    ctrlY: 0,
    flyX: 0,
    flyY: 0,
    angle: 0,
    _rotTf: '',
    _cls: '',
    rotEl: null
  };

  function triggerPath() {
    var tw = trigger.offsetWidth || 34;
    var th = trigger.offsetHeight || 34;
    var left = -TRIGGER_PAD;
    var top = -TRIGGER_PAD;
    var right = siteCard.clientWidth - tw + TRIGGER_PAD;
    return { left: left, top: top, maxX: Math.max(1, right - left) };
  }

  function syncTrigClasses() {
    if (!trigger) return;
    var fly = trig.phase === 'fly';
    var land = trig.phase === 'land';
    var walk = trig.phase === 'walk';
    var key = (fly ? 'F' : '') + (land ? 'L' : '') + (walk ? 'W' : '');
    if (trig._cls === key) return;
    trig._cls = key;
    trigger.classList.toggle('trig-fly', fly);
    trigger.classList.toggle('is-landing', land);
    trigger.classList.toggle('trig-walk', walk);
  }

  function writeTrigRotation(deg) {
    if (!trig.rotEl) return;
    var tf = 'rotate(' + deg + 'deg)';
    if (trig._rotTf !== tf) { trig._rotTf = tf; trig.rotEl.style.transform = tf; }
  }

  function stepTrigAngle(targetAngle, dt) {
    var d = ((targetAngle - trig.angle + 540) % 360 + 360) % 360 - 180;
    trig.angle += d * Math.min(1, dt * (trig.phase === 'fly' ? 14 : 12));
    trig.angle = ((trig.angle + 180) % 360 + 360) % 360 - 180;
    writeTrigRotation(Math.round(trig.angle * 2) / 2);
  }

  function bezierTangentAngle(s) {
    var om = 1 - s;
    var dx = 2 * om * (trig.ctrlX - trig.startX) + 2 * s * (trig.endX - trig.ctrlX);
    var dy = 2 * om * (trig.ctrlY - trig.startY) + 2 * s * (trig.endY - trig.ctrlY);
    return Math.atan2(dx, -dy) * 180 / Math.PI;
  }

  function initTriggerArrival() {
    if (!trigger || !siteCard) return;
    var g = triggerPath();
    trig.squatting = false;
    trig.squatTimer = 0;
    trig.squatCooldown = 4 + Math.random() * 4;
    trig.landTimer = 0;
    trig.flyT = 0;
    trig._cls = '';
    trig._rotTf = '';
    trigger.classList.remove('is-squatting', 'trig-fly', 'is-landing', 'trig-walk');

    if (REDUCED) {
      trig.phase = 'walk';
      trig.x = Math.round(g.maxX * 0.25);
      trig.dir = trig.x < g.maxX * 0.5 ? 1 : -1;
      trig.angle = trig.dir > 0 ? 90 : -90;
      writeTrigRotation(Math.round(trig.angle * 2) / 2);
      syncTrigClasses();
      return;
    }

    trig.phase = 'fly';
    trig.flyDur = isLite() ? 1.1 : 1.55;
    trig.landX = Math.round(g.maxX * (0.2 + Math.random() * 0.32));
    trig.dir = trig.landX < g.maxX * 0.5 ? 1 : -1;
    var cr = siteCard.getBoundingClientRect();
    var fromRight = Math.random() < 0.5;
    trig.startX = fromRight ? (window.innerWidth + 100) - cr.left : (-100) - cr.left;
    trig.startY = (-120) - cr.top;
    trig.endX = g.left + trig.landX;
    trig.endY = g.top;
    trig.landY = trig.endY;
    trig.ctrlX = (trig.startX + trig.endX) * 0.5;
    trig.ctrlY = Math.min(trig.startY, trig.endY) - 150;
    trig.flyX = trig.startX;
    trig.flyY = trig.startY;
    trig.angle = bezierTangentAngle(0);
    writeTrigRotation(Math.round(trig.angle * 2) / 2);
    syncTrigClasses();
  }

  function placeTrigger() {
    if (!trigger) return;
    if (trig.phase === 'fly') {
      trigger.style.transform =
        'translate(' + trig.flyX.toFixed(1) + 'px,' + trig.flyY.toFixed(1) + 'px)';
      return;
    }
    var g = triggerPath();
    if (trig.x < 0) trig.x = 0;
    if (trig.x > g.maxX) trig.x = g.maxX;
    trigger.style.transform =
      'translate(' + (g.left + trig.x).toFixed(1) + 'px,' + g.top.toFixed(1) + 'px)';
  }

  function setupPathSync() {
    function resync() {
      if (!trigger || !trigger.classList.contains('show')) return;
      placeTrigger();
    }
    window.addEventListener('resize', resync);
    if (window.ResizeObserver) new ResizeObserver(resync).observe(siteCard);
  }

  function startTriggerAnim() {
    // Процедурный цикл (ходьба/приседания) живёт, пока триггер показан (.show),
    // в том числе в тихом режиме; при reduced-motion не запускаем.
    if (REDUCED || trig.rafId || trig.timerId) return;
    if (!trigger || !trigger.classList.contains('show')) return;
    trig.lastT = 0;
    trig.rafId = requestAnimationFrame(triggerLoop);
  }

  function stopTriggerAnim() {
    if (trig.rafId) { cancelAnimationFrame(trig.rafId); trig.rafId = null; }
    if (trig.timerId) { clearTimeout(trig.timerId); trig.timerId = null; }
    trig.x = 0;
    trig.dir = 1;
    trig.squatting = false;
    trig.squatTimer = 0;
    trig.squatCooldown = 5;
    trig.phase = 'idle';
    trig.flyT = 0;
    trig.landTimer = 0;
    trig.angle = 0;
    trig._rotTf = '';
    trig._cls = '';
    if (trig.rotEl) trig.rotEl.style.transform = '';
    if (trigger) {
      trigger.classList.remove('is-squatting', 'trig-fly', 'is-landing', 'trig-walk');
      trigger.style.transform = '';
    }
  }

  function triggerLoop(t) {
    trig.rafId = null;
    var dt = trig.lastT ? Math.min(50, t - trig.lastT) / 1000 : 1 / 60;
    trig.lastT = t;
    updateTrigger(dt);
    scheduleTriggerNext();
  }

  // В lite процедурный цикл идёт ~30 fps (таймер + rAF): на CPU-композитинге каждый
  // кадр — полный композит, и 60 fps ради 35-пиксельного жука не нужны; в L0 — 60 fps.
  function scheduleTriggerNext() {
    if (REDUCED || !trigger || !trigger.classList.contains('show')) return;
    if (isLite()) {
      trig.timerId = setTimeout(function () {
        trig.timerId = null;
        if (!trigger || !trigger.classList.contains('show')) return;
        trig.rafId = requestAnimationFrame(triggerLoop);
      }, 24);
    } else {
      trig.rafId = requestAnimationFrame(triggerLoop);
    }
  }

  function updateTrigger(dt) {
    if (!trigger) return;

    if (trig.phase === 'fly') {
      trig.flyT += dt;
      var u = Math.min(1, trig.flyT / trig.flyDur);
      var s = 1 - Math.pow(1 - u, 1.35);
      var om = 1 - s;
      trig.flyX = om * om * trig.startX + 2 * om * s * trig.ctrlX + s * s * trig.endX;
      trig.flyY = om * om * trig.startY + 2 * om * s * trig.ctrlY + s * s * trig.endY;
      var flyAngle = bezierTangentAngle(s);
      if (u >= 1) {
        trig.phase = 'land';
        trig.landTimer = 0.22;
        trig.x = trig.landX;
        trig.flyX = trig.endX;
        trig.flyY = trig.endY;
        placeTrigger();
        syncTrigClasses();
        if (!REDUCED) stepTrigAngle(flyAngle, dt);
        return;
      }
      placeTrigger();
      if (!REDUCED) stepTrigAngle(flyAngle, dt);
      return;
    }

    if (trig.phase === 'land') {
      trig.landTimer -= dt;
      if (trig.landTimer <= 0) {
        trig.phase = 'walk';
        trig.squatCooldown = 4 + Math.random() * 4;
        syncTrigClasses();
      }
      placeTrigger();
      if (!REDUCED) stepTrigAngle(trig.dir > 0 ? 90 : -90, dt);
      return;
    }

    if (trig.squatting) {
      // приседание: стоим на месте, тело и ножки анимирует CSS-класс
      trig.squatTimer -= dt;
      if (trig.squatTimer <= 0) {
        trig.squatting = false;
        trig.squatCooldown = 5 + Math.random() * 5; // 5–10с до следующей серии
        trigger.classList.remove('is-squatting');
      }
    } else {
      // ходьба только по верхнему ребру; ножки перебираются через CSS
      var g = triggerPath();
      trig.x += TRIGGER_SPEED * trig.dir * dt;
      if (trig.x >= g.maxX) { trig.x = g.maxX; trig.dir = -1; }
      else if (trig.x <= 0) { trig.x = 0; trig.dir = 1; }

      trig.squatCooldown -= dt;
      if (trig.squatCooldown <= 0) {
        trig.squatting = true;
        trig.squatTimer = 2.2; // длительность серии приседаний
        trigger.classList.add('is-squatting');
      }
    }

    placeTrigger();
    if (!REDUCED) stepTrigAngle(trig.squatting ? trig.dir * 50 : (trig.dir > 0 ? 90 : -90), dt);
  }

  /* ---------- ввод / наблюдатели ---------- */

  function setupCursor() {
    window.addEventListener('pointermove', function (e) {
      cursor.x = e.clientX;
      cursor.y = e.clientY;
    }, { passive: true });
  }

  function setupObserver() {
    if (!('IntersectionObserver' in window)) { inView = true; return; }
    observer = new IntersectionObserver(function (entries) {
      var nowVisible = entries[0].isIntersecting;
      if (nowVisible) {
        inView = true;
        armAppear(); // карточка сайта в кадре — запускаем таймер появления
      } else {
        inView = false;
        clearAppear();
        hideTrigger();
      }
    }, { threshold: 0.1 });
    observer.observe(siteCard);
  }

  function setupGlobalKeys() {
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (state.runtime.popupShown) { popup.close(); return; }
      if (state.runtime.layerActive) {
        // v43: при открытой подсказке Esc сначала закрывает её (снимает паузу).
        if (state.runtime.paused && window.BUGS.overlay.closeHelp) {
          window.BUGS.overlay.closeHelp();
          return;
        }
        exitGame();
      }
    });
  }

  /* ---------- блокировка фоновой страницы ---------- */

  function lockBackground(flag) {
    ['mainContent', 'mainNav'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.inert = flag;
    });
    var sw = document.querySelector('.language-switcher');
    if (sw) sw.inert = flag;
  }

  // Единая точка выхода из игры (ESC мгновенно, кнопка HUD — через 150–200 мс).
  function exitGame() {
    stopLoop();
    overlay.destroy();
    toasts.clear();
    state.resetRuntime();
    lockBackground(false);
    hideTrigger();
    returnFocusOnShow = true; // вернуть фокус на триггер после его повторного показа
    armAppear();
  }

  /* ---------- появление триггера ---------- */

  function armAppear() {
    if (state.runtime.layerActive || state.runtime.popupShown) return;
    if (!inView) return;
    clearAppear();
    appearTimer = setTimeout(showTrigger, APPEAR_MS);
  }

  function clearAppear() {
    if (appearTimer) { clearTimeout(appearTimer); appearTimer = null; }
  }

  /* ---------- игровой цикл ---------- */

  var openingGame = false;
  var openingSeq = 0;

  function startGame(opts) {
    if (state.runtime.layerActive || openingGame) return;
    openingGame = true;
    hideTrigger();
    clearAppear();

    // v61: каждая попытка имеет свой id и флаг expired. Поздний then старого Promise
    // не должен открыть игру после таймаута или украсть запуск у новой попытки.
    var attempt = { id: ++openingSeq, expired: false, timer: 0 };
    function current() { return !attempt.expired && attempt.id === openingSeq; }

    // v60: перед созданием слоя ждём единый asset manager. Обычно Promise уже
    // resolved (preload по IO/hover/focus); при Save-Data или медленной сети
    // именно здесь начинается обязательная загрузка, без дублей.
    var api = window.BUGS_ASSETS;
    var ready;
    try {
      ready = api && api.ensureReady ? api.ensureReady() : Promise.resolve({ ok: true });
    } catch (err) {
      ready = Promise.reject(err);
    }

    attempt.timer = setTimeout(function () {
      if (!current() || state.runtime.layerActive) return;
      attempt.expired = true;
      openingGame = false;
      armAppear(); // через APPEAR_MS вернём жука; повторный клик начнёт новую попытку
    }, ASSET_WAIT_MS);

    Promise.resolve(ready).then(function () {
      if (!current()) return;
      clearTimeout(attempt.timer);
      openingGame = false;
      if (state.runtime.layerActive) return;
      startGameNow(opts);
    }, function (err) {
      if (!current()) return;
      clearTimeout(attempt.timer);
      openingGame = false;
      if (window.console && console.warn) console.warn('BUGS: image preload failed', err);
      if (!state.runtime.layerActive) startGameNow(opts);
    });
  }

  function startGameNow(opts) {
    if (state.runtime.layerActive) return;
    hideTrigger();
    clearAppear();
    state.resetRuntime();
    state.runtime.triggerFired = true;
    state.runtime.layerActive = true;
    var withIntro = !(opts && opts.skipIntro); // v55: «Ещё раз» идёт без интро
    state.runtime.intro = withIntro; // v49: при входе с сайта сначала интро в центре, жуков ещё нет

    overlay.create();
    lockBackground(true);
    overlay.setOnComplete(onComplete);
    overlay.setOnExit(exitGame);
    overlay.setOnRestart(restart);
    overlay.setOnIntroStart(beginHunt);
    if (withIntro) {
      overlay.showIntro();
    } else {
      // v55: после «Ещё раз» интро не показываем — сразу спавним жуков и таймер.
      overlay.spawn();
      startHunt();
    }
  }

  function startHunt() {
    state.runtime.intro = false;
    state.runtime.startTime = performance.now();
    startLoop();
  }

  // v49: старт охоты после нажатия «[ НАЧАТЬ ОХОТУ ]» и возврата блокнота в угол.
  // Таймер стартует именно здесь, а не в момент открытия интро.
  function beginHunt() {
    if (!state.runtime.intro) return;
    startHunt();
  }

  function onComplete() {
    stopLoop();
    var elapsed = performance.now() - state.runtime.startTime;
    state.runtime.completed = true;
    // не уничтожаем оверлей: итог остаётся в блокноте, без отдельного экрана
    overlay.complete(elapsed);
  }

  function finish() {
    state.runtime.popupShown = false;
    lockBackground(false);
    armAppear(); // даём перезапустить пасхалку после завершения
  }

  function restart() {
    if (!state.runtime.completed) return;
    stopLoop();
    overlay.destroy();
    state.resetRuntime();
    startGame({ skipIntro: true }); // v55: повторная игра — без интро
  }

  function startLoop() {
    lastT = 0;
    rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (loopTimer) { clearTimeout(loopTimer); loopTimer = null; }
  }

  // В perf-lite игровой цикл идёт ~30 fps (таймер + rAF) — режим программного композитинга.
  // В fx-low (слабый GPU, но аппаратный композитор) лёгкий CSS-рендер уже снял узкое место,
  // поэтому цикл идёт на чистом rAF — шаги логики и мухобойки 60/с, а не 30/с.
  function scheduleLoopNext() {
    if (document.documentElement.classList.contains('perf-lite')) {
      loopTimer = setTimeout(function () {
        loopTimer = null;
        rafId = requestAnimationFrame(loop);
      }, 24);
    } else {
      rafId = requestAnimationFrame(loop);
    }
  }

  function loop(t) {
    rafId = null;
    if (!state.runtime.layerActive) return;
    var dt = lastT ? Math.min(50, t - lastT) / 1000 : 1 / 60;
    lastT = t;
    if (!document.hidden && !state.runtime.paused) { // v43: на подсказке — пауза
      overlay.step(dt, cursor);
    }
    // После последней поимки layerActive ещё true (оверлей с итогом открыт),
    // но цикл продолжать нельзя: иначе он снова запланирует сам себя.
    if (state.runtime.layerActive && !state.runtime.completed) scheduleLoopNext();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init: init };
})();
