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

  // v51: прогрев трёх фонов игры. Это именно те webp, которые реально просит
  // интро/игра (empty-стол, пустой передний план и блокнот); старые непустые
  // devdesk-фоны больше не используются и не грузятся.
  var PRELOAD_IMAGES = [
    'assets/bugs-game-notebook-devdesk.webp',
    'assets/bugs-game-backdrop-devdesk-empty.webp',
    'assets/bugs-game-foreground-devdesk-empty.webp'
  ];
  var preloadState = window.__BUGS_PRELOAD__ = { state: 'idle', startedAt: 0, loaded: 0, failed: 0, total: PRELOAD_IMAGES.length };
  var preloadKeep = [];

  function preloadGameImages() {
    if (preloadState.state !== 'idle') return;
    // Экономия трафика важнее: при Save-Data картинки догрузятся обычным путём.
    if (navigator.connection && navigator.connection.saveData) { preloadState.state = 'skipped'; return; }
    preloadState.state = 'loading';
    preloadState.startedAt = Math.round(performance.now());
    for (var i = 0; i < PRELOAD_IMAGES.length; i++) {
      (function (href) {
        var img = new Image();
        img.decoding = 'async';
        img.onload = function () { preloadState.loaded++; preloadCheckDone(); };
        img.onerror = function () { preloadState.failed++; preloadCheckDone(); };
        img.src = href;
        preloadKeep.push(img);
      })(PRELOAD_IMAGES[i]);
    }
  }

  function preloadCheckDone() {
    if (preloadState.loaded + preloadState.failed >= preloadState.total) {
      preloadState.state = preloadState.failed ? 'error' : 'done';
    }
  }

  if (window.__BUGS_LOADED__) { state.state = 'loaded'; return; }

  var started = false;
  var mq = window.matchMedia ? window.matchMedia(DESKTOP_MQ) : null;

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

    // v51: window.load уже случился (или пользователь сам инициировал игру).
    // Тянем картинки параллельно модулям, чтобы к открытию интро они были в кэше.
    preloadGameImages();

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
    }
  }

  if (mq && mq.matches) {
    arm();
  } else {
    // <1024px: ничего не грузим; если окно расширят до desktop — догрузим.
    if (mq && mq.addEventListener) mq.addEventListener('change', onMediaChange);
    else if (mq && mq.addListener) mq.addListener(onMediaChange);
  }
})();
