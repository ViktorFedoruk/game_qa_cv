// assets/bugs-loader.js
// Ленивая загрузка пасхалки «Баги в портфолио» (task-5, assets).
//
// Зачем: 10 модулей src/bugs/*.js (~80 КБ raw) + src/bugs/bugs.css (~29 КБ) больше не
// лежат в критическом пути. Жук — desktop-only (bugs.js.init() выходит при
// matchMedia('(min-width: 1024px)') === false), поэтому на мобилке/планшете (<1024px)
// модули не загружаются вообще.
//
// Когда грузим (desktop): после window.load по requestIdleCallback (timeout 2000 мс)
// или раньше — по первому взаимодействию (pointerdown/keydown), что наступит первым.
//
// Контракт с остальным кодом:
//   window.__BUGS_LAZY__   = { state: 'idle'|'loading'|'loaded'|'error', startedAt, loadedAt, failed }
//   window.__BUGS_LOADED__ = true после успешной загрузки всех 10 модулей
//   document 'bugs:loaded'  — CustomEvent после загрузки последнего модуля (bugs.js)
// Модули выполняются строго в порядке config → state → obstacles → lightmap → nav →
// behaviors → overlay → toasts → popup → bugs: динамические скрипты с async=false скачиваются параллельно, но
// исполняются в порядке вставки. bugs.js сам проверяет document.readyState и вызывает
// init() сразу, если DOMContentLoaded уже прошёл.
(function () {
  'use strict';

  var DESKTOP_MQ = '(min-width: 1024px)';
  var MODULES = [
    'src/bugs/config.js',
    'src/bugs/state.js',
    'src/bugs/obstacles.js',
    'src/bugs/lightmap.js',
    'src/bugs/nav.js',
    'src/bugs/behaviors.js',
    'src/bugs/overlay.js',
    'src/bugs/toasts.js',
    'src/bugs/popup.js',
    'src/bugs/bugs.js'
  ];
  var CSS_HREF = 'src/bugs/bugs.css';
  var VISUAL_CSS_HREF = 'src/bugs/bugs-visual-refresh.css';
  var IDLE_TIMEOUT = 2000;

  var state = window.__BUGS_LAZY__ = { state: 'idle', startedAt: 0, loadedAt: 0, failed: [] };

  // v51→v60: единый asset manager для трёх фонов игры. Обычный визит их не качает:
  // загрузку запускают IntersectionObserver (раньше — при приближении карточки),
  // hover/focus по карточке или непосредственно открытие игры (ensureReady).
  var PRELOAD_IMAGES = [
    'assets/bugs-game-notebook-devdesk.webp',
    'assets/bugs-game-backdrop-devdesk-empty.webp',
    'assets/bugs-game-foreground-devdesk-empty.webp'
  ];
  var preloadState = window.__BUGS_PRELOAD__ = { state: 'idle', startedAt: 0, loaded: 0, failed: 0, total: PRELOAD_IMAGES.length };
  var preloadEntries = PRELOAD_IMAGES.map(function (href) { return { href: href, status: 'idle', promise: null }; });
  var preloadAll = null;
  var preloadKeep = [];
  var SPRITE_ATLAS_HREF = 'assets/bugs-beetles-sheet.webp';
  var FLIGHT_ATLAS_HREF = 'assets/bugs-flight-sheet.webp';
  var TRIGGER_SPRITE_HREF = 'assets/bugs-trigger-beetle.webp';
  var spriteAtlasPromise = null;
  var spriteImagePromises = {};

  function loadSpriteImage(href) {
    if (spriteImagePromises[href]) return spriteImagePromises[href];
    spriteImagePromises[href] = new Promise(function (resolve) {
      var img = new Image();
      img.decoding = 'async';
      var settled = false;
      function done(ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      }
      img.onload = function () {
        if (img.decode) img.decode().then(function () { done(true); }, function () { done(true); });
        else done(true);
      };
      img.onerror = function () { done(false); };
      img.src = href;
      preloadKeep.push(img);
    }).catch(function () { return false; });
    return spriteImagePromises[href];
  }

  function startSpriteAtlas() {
    if (spriteAtlasPromise) return spriteAtlasPromise;
    var mainP = loadSpriteImage(SPRITE_ATLAS_HREF);
    var flightP = loadSpriteImage(FLIGHT_ATLAS_HREF);
    loadSpriteImage(TRIGGER_SPRITE_HREF).then(function (ok) {
      if (ok) {
        window.BUGS_TRIGGER_SPRITE_READY = true;
        try { document.documentElement.classList.add('bugs-trigger-sprite-ready'); } catch (e) {}
      }
    }, function () {});
    spriteAtlasPromise = Promise.all([mainP, flightP]).then(function (results) {
      var ok = !!(results[0] && results[1]);
      if (ok) {
        window.BUGS_SPRITE_ATLAS_READY = true;
        try { document.documentElement.classList.add('bugs-sprite-atlas-ready'); } catch (e) {}
      }
      return ok;
    }, function () { return false; });
    return spriteAtlasPromise;
  }

  function startPreload(entry) {
    if (entry.promise) return entry.promise;
    entry.status = 'loading';
    entry.promise = new Promise(function (resolve) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () { entry.status = 'loaded'; preloadState.loaded++; preloadFinish(); resolve(true); };
      img.onerror = function () { entry.status = 'error'; preloadState.failed++; preloadFinish(); resolve(false); };
      img.src = entry.href;
      preloadKeep.push(img); // держим ссылки живыми до полного завершения
    });
    return entry.promise;
  }

  function preloadFinish() {
    if (preloadState.loaded + preloadState.failed >= preloadState.total) {
      preloadState.state = preloadState.failed ? 'error' : 'done';
    }
  }

  // Обязательная загрузка: игнорирует Save-Data, потому что пользователь уже открыл игру.
  // Возвращает один и тот же Promise: повторные вызовы не создают новых запросов.
  function ensureGameImages() {
    if (preloadAll) return preloadAll;
    preloadState.state = 'loading';
    if (!preloadState.startedAt) preloadState.startedAt = Math.round(performance.now());
    preloadAll = Promise.all([Promise.all(preloadEntries.map(startPreload)), startSpriteAtlas()]).then(function (results) {
      return { ok: results[0].every(Boolean), loaded: preloadState.loaded, failed: preloadState.failed };
    });
    return preloadAll;
  }

  // Необязательный прогрев. Save-Data его полностью отключает; ensureGameImages
  // при настоящем запуске всё равно загрузит картинки. Ошибки не бросаем, чтобы preload не ронял страницу.
  function preloadGameImages() {
    if (navigator.connection && navigator.connection.saveData) {
      if (preloadState.state === 'idle') preloadState.state = 'skipped';
      return Promise.resolve({ ok: false, skipped: true });
    }
    startSpriteAtlas();
    return ensureGameImages();
  }

  window.BUGS_ASSETS = { images: PRELOAD_IMAGES.slice(), entries: preloadEntries, state: preloadState, preload: preloadGameImages, ensureReady: ensureGameImages, spriteReady: function () { return window.BUGS_SPRITE_ATLAS_READY === true; }, triggerSpriteReady: function () { return window.BUGS_TRIGGER_SPRITE_READY === true; } };

  if (window.__BUGS_LOADED__) { state.state = 'loaded'; return; }

  var started = false;
  var mq = window.matchMedia ? window.matchMedia(DESKTOP_MQ) : null;

  var imagePrefetchArmed = false;
  function armImagePrefetch() {
    if (imagePrefetchArmed || !mq || !mq.matches) return;
    var card = document.getElementById('siteCard');
    if (!card) return;
    imagePrefetchArmed = true;
    var warm = function () { preloadGameImages(); };
    card.addEventListener('pointerenter', warm, { passive: true });
    card.addEventListener('mouseenter', warm, { passive: true });
    card.addEventListener('focusin', warm);

    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) { observer.disconnect(); preloadGameImages(); break; }
        }
      }, { rootMargin: '200px 0px' });
      observer.observe(card);
    } else {
      // Fallback без IntersectionObserver: проверяем близость на scroll/resize (и сразу).
      var near = function () {
        var r = card.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top < window.innerHeight + 200 && r.bottom > -200;
      };
      var onNear = function () { if (near()) preloadGameImages(); };
      window.addEventListener('scroll', onNear, { passive: true });
      window.addEventListener('resize', onNear);
      onNear();
    }
  }

  function setState(s) { state.state = s; }

  // Стилевой слой пасхалки: базовый bugs.css, затем отдельным <link> визуальный
  // refresh. Отдельный файл не требует @import и гарантированно идёт после базы.
  function addStylesheet(href) {
    try {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = href;
      css.setAttribute('data-bugs-lazy', '1');
      css.onerror = function () { state.failed.push(href); };
      document.head.appendChild(css);
    } catch (e) { state.failed.push(href); }
  }

  function load() {
    if (started || window.__BUGS_LOADED__) return;
    started = true;
    state.startedAt = Math.round(performance.now());
    setState('loading');

    // Стили жука: динамический <link> не блокирует текущий рендер; триггер появится
    // только после init() в bugs.js, к этому моменту CSS уже применяется (или догрузится
    // без видимого скачка — триггер стартует с opacity:0 и получает .show в конце).
    // Визуальный refresh подключается отдельным <link> после базового bugs.css.
    addStylesheet(CSS_HREF);
    addStylesheet(VISUAL_CSS_HREF);

    var done = 0;
    var failed = 0;
    var total = MODULES.length;
    var finished = false;

    function finish() {
      if (finished) return;
      finished = true;
      if (failed || state.failed.length) {
        setState('error');
        return;
      }
      state.loadedAt = Math.round(performance.now());
      window.__BUGS_LOADED__ = true;
      setState('loaded');
      try {
        document.dispatchEvent(new CustomEvent('bugs:loaded'));
      } catch (e) { /* очень старые браузеры — достаточно флага __BUGS_LOADED__ */ }
    }

    MODULES.forEach(function (src) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false; // скачиваются параллельно, исполняются строго в порядке вставки
      s.setAttribute('data-bugs-lazy', '1');
      s.onload = function () {
        done++;
        if (done === total) finish();
      };
      s.onerror = function () {
        failed++;
        state.failed.push(src);
        done++;
        if (done === total) finish();
      };
      document.body.appendChild(s);
    });
  }

  function schedule() {
    if (started) return;
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(function () { load(); }, { timeout: IDLE_TIMEOUT });
    } else {
      setTimeout(load, 400);
    }
  }

  function arm() {
    if (started) return;
    // Первое взаимодействие — грузим сразу (без ожидания idle).
    var onInteract = function () { load(); };
    ['pointerdown', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, onInteract, { once: true, passive: true, capture: true });
    });
    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', schedule, { once: true });
  }

  function onMediaChange(e) {
    if (e.matches) {
      if (started) return;
      if (document.readyState === 'complete') schedule();
      else window.addEventListener('load', schedule, { once: true });
      armImagePrefetch();
    }
  }

  if (mq && mq.matches) {
    arm();
    armImagePrefetch();
  } else {
    // <1024px: ничего не грузим; если окно расширят до desktop — догрузим.
    if (mq && mq.addEventListener) mq.addEventListener('change', onMediaChange);
    else if (mq && mq.addListener) mq.addListener(onMediaChange);
  }
})();
