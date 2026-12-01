// src/desktop/drum.js — навбар-барабан и шапка (только десктоп ≥1081px)
// Активный пункт стоит в центре: при раскрытии едут высота, верх и скролл.
(function () {
  'use strict';
  var mq = window.matchMedia('(min-width: 1081px)');
  var menu = document.querySelector('.nav-menu');
  var nav = document.getElementById('mainNav');
  if (!menu || !nav) return;

  var logo = nav.querySelector('.nav-logo');
  if (logo) {
    var header = document.createElement('header');
    header.className = 'site-header';
    header.appendChild(logo);
    document.body.insertBefore(header, document.body.firstChild);
  }

  // появление блоков: один раз при входе раздела
  document.documentElement.classList.add('has-js');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.3 });
    Array.prototype.forEach.call(document.querySelectorAll('.landing-section'), function (s) { io.observe(s); });
  } else {
    Array.prototype.forEach.call(document.querySelectorAll('.landing-section'), function (s) { s.classList.add('is-in'); });
  }

  // ---------------------------------------------------------------------------
  // Барабан: окно фиксированной высоты + трек на transform.
  // Раньше каждый кадр писались nav.top, height меню, height нава и scrollTop —
  // это пересчёт раскладки в кадре (18 layout на раскрытие). Теперь двигается
  // только transform у одного трека.
  // ---------------------------------------------------------------------------
  var SLOT = 44;
  var N = links().length;
  // Окно под полный список: при раскрытии трек не двигается, поэтому активный
  // пункт не уезжает из-под курсора. На коротких экранах — fallback на центрирование.
  var FULL = 2 * ((N - 1) * SLOT + SLOT / 2);
  function fits() { return FULL <= window.innerHeight - 80; }
  var WIN = fits() ? FULL : N * SLOT + SLOT;
  var opened = false;
  var flightRaf = 0;

  nav.style.setProperty('--rail-win', WIN + 'px');

  function links() { return Array.prototype.slice.call(menu.querySelectorAll('.nav-link')); }
  function activeIndex() {
    var all = links();
    for (var k = 0; k < all.length; k++) if (all[k].classList.contains('active')) return k;
    return 0;
  }
  function yClosed(i) { return -(i * SLOT + SLOT / 2); }
  function yOpen() { return fits() ? yClosed(activeIndex()) : -(N * SLOT) / 2; }
  function centerY() { return window.innerHeight / 2; }

  function applyY(y) {
    menu.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0)';
  }
  function sync(animate) {
    if (!mq.matches) return;
    if (animate === false) menu.classList.add('is-snap');
    applyY(opened ? yOpen() : yClosed(activeIndex()));
    if (animate === false) { void menu.offsetHeight; menu.classList.remove('is-snap'); }
  }

  function setActive(i) {
    var all = links();
    for (var k = 0; k < all.length; k++) {
      var a = all[k];
      a.classList.toggle('active', k === i);
      if (k === i) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
      a.setAttribute('data-dist', String(Math.min(4, Math.abs(k - i))));
    }
  }
  function setActiveOnly(i) { setActive(i); }

  // пролёт: трек едет по прогрессу прокрутки, а не по своему таймеру
  function startDrumFlight(to) {
    var from = activeIndex();
    if (from === to) return;
    var secs = Array.prototype.slice.call(document.querySelectorAll('.landing-section'));
    if (!secs[to]) return;
    var startY = window.pageYOffset;
    var endY = secs[to].offsetTop;
    var lastIdx = -1;
    window.__drumFlight = true;
    menu.classList.add('is-flight');
    cancelAnimationFrame(flightRaf);
    function step() {
      var span = endY - startY;
      var t = span === 0 ? 1 : (window.pageYOffset - startY) / span;
      t = Math.max(0, Math.min(1, t));
      var idxF = from + (to - from) * t;
      applyY(yClosed(idxF));
      var idx = Math.round(idxF);
      if (idx !== lastIdx) { lastIdx = idx; setActive(idx); }
      if (window.__drumFlight) { flightRaf = requestAnimationFrame(step); }
      else {
        setActive(to);
        menu.classList.remove('is-flight');
        sync(true);
      }
    }
    flightRaf = requestAnimationFrame(step);
  }
  window.__drumFlightEnd = function () { window.__drumFlight = false; };
  window.__drumIsOpen = function () { return opened; };
  window.__drumFlightStart = startDrumFlight;
  // закрыть рейл немедленно, но не трогать трек: им будет управлять пролёт
  window.__drumCloseNow = function () {
    opened = false;
    nav.classList.remove('is-open');
    menu.classList.remove('is-expanded', 'is-open');
    clearIntent();
    suppressUntil = performance.now() + 700;
    // ставим трек в закрытую позицию мгновенно, чтобы пролёт не разворачивал закрытие
    menu.classList.add('is-snap');
    applyY(yClosed(activeIndex()));
    void menu.offsetHeight;
    menu.classList.remove('is-snap');
  };
  window.__drumSync = function (animate) { sync(animate); };

  function open() {
    if (gameActive() || !mq.matches || opened) return;
    opened = true;
    nav.classList.add('is-open');
    menu.classList.add('is-open', 'is-expanded');
    sync(true);
  }

  function close() {
    if (window.__drumFlight || !mq.matches || !opened) return;
    opened = false;
    nav.classList.remove('is-open');
    menu.classList.remove('is-expanded', 'is-open');
    sync(true);
  }

  // намерение вместо «проезда»: 140 мс на вход, 320 мс на выход
  var NEAR = 24, FAR = 60, IN_DELAY = 140, OUT_DELAY = 320;
  var suppressUntil = 0;
  var nearX = 0, nearY = 0, queued = false, inTimer = 0, outTimer = 0;
  function navZone() {
    var mid = centerY();
    if (opened) {
      var r = nav.getBoundingClientRect();
      return { left: r.left - 18, right: r.right + 18, top: r.top - 26, bottom: r.bottom + 26 };
    }
    return {
      left: nav.offsetLeft - 12,
      right: nav.offsetLeft + nav.offsetWidth + 12,
      top: mid - (SLOT * 5) / 2 - 24,
      bottom: mid + (SLOT * 5) / 2 + 24
    };
  }
  function distanceToNav() {
    var r = navZone();
    var dx = Math.max(r.left - nearX, 0, nearX - r.right);
    var dy = Math.max(r.top - nearY, 0, nearY - r.bottom);
    return Math.sqrt(dx * dx + dy * dy);
  }
  function gameActive() { return !!document.querySelector('.bug-layer'); }
  function clearIntent() {
    if (inTimer) { clearTimeout(inTimer); inTimer = 0; }
    if (outTimer) { clearTimeout(outTimer); outTimer = 0; }
  }
  function checkProximity() {
    queued = false;
    if (!mq.matches) return;
    if (gameActive()) { clearIntent(); if (opened) close(); return; }
    var d = distanceToNav();
    if (d <= NEAR) {
      if (outTimer) { clearTimeout(outTimer); outTimer = 0; }
      if (!opened && !inTimer) inTimer = setTimeout(function () { inTimer = 0; open(); }, IN_DELAY);
    } else if (d >= FAR) {
      if (inTimer) { clearTimeout(inTimer); inTimer = 0; }
      if (opened && !outTimer) outTimer = setTimeout(function () { outTimer = 0; close(); }, OUT_DELAY);
    }
  }
  document.addEventListener('mousemove', function (e) {
    nearX = e.clientX; nearY = e.clientY;
    if (!queued) { queued = true; requestAnimationFrame(checkProximity); }
  }, { passive: true });

  nav.addEventListener('focusin', function (e) {
    if (gameActive()) return;
    var a = e.target.closest ? e.target.closest('.nav-link') : null;
    if (a) {
      var i = links().indexOf(a);
      if (i >= 0 && i !== activeIndex()) setActive(i);
      if (!opened) {
        opened = true;
        nav.classList.add('is-open');
        menu.classList.add('is-open', 'is-expanded');
        sync(false);          // трек ставим мгновенно — иначе фокус «в пустоте»
        return;
      }
    }
    open();
  });
  nav.addEventListener('focusout', function (e) {
    if (!nav.contains(e.relatedTarget)) { clearIntent(); close(); }
  });

  function updateDists() {
    var all = links();
    var k = activeIndex();
    for (var i = 0; i < all.length; i++) all[i].setAttribute('data-dist', String(Math.min(4, Math.abs(i - k))));
  }

  var gameObs = new MutationObserver(function () {
    if (gameActive() && opened) close();
  });
  gameObs.observe(document.body, { childList: true });

  var obs = new MutationObserver(function () {
    updateDists();
    if (!window.__drumFlight) sync(true);
  });
  updateDists();
  links().forEach(function (a) { obs.observe(a, { attributes: true, attributeFilter: ['class'] }); });

  function reset() {
    clearIntent();
    cancelAnimationFrame(flightRaf);
    window.__drumFlight = false;
    menu.classList.remove('is-flight', 'is-snap', 'is-open', 'is-expanded');
    nav.classList.remove('is-open');
    opened = false;
    menu.style.transform = '';
    if (mq.matches) sync(false);
  }

  window.addEventListener('resize', reset);
  mq.addEventListener('change', reset);
  window.addEventListener('load', function () { sync(false); });

  if (mq.matches) sync(false);
})();



// мягкая прокрутка разделов: один контроллер для колеса, клавиш и меню
(function () {
  'use strict';
  var mq = window.matchMedia('(min-width: 1081px)');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var sections = Array.prototype.slice.call(document.querySelectorAll('.landing-section'));
  // общее число слайдов для фолио "02 / 08"
  var TOTAL = ("0" + sections.length).slice(-2);
  for (var si = 0; si < sections.length; si++) sections[si].setAttribute("data-total", TOTAL);
  if (!sections.length) return;

  var root = document.documentElement;
  var animating = false, raf = 0, jumpRaf = 0, queued = 0;
  // тихий режим (script.js включает его на слабом GPU): переход без blur и scale —
  // на Retina blur всего main-content в программном композиторе съедает кадры целиком
  function liteMode() { return root.classList.contains('perf-lite'); }
  // ?step=instant — переход без анимации (один композит экрана вместо серии).
  // Нужно, чтобы на слабом GPU подобрать: анимированный переход или мгновенный.
  var STEP_INSTANT = /[?&]step=instant(&|$)/.test(location.search);
  // ?scroll=native — обычная свободная прокрутка вместо переходов по разделам.
  // На слабом GPU серия мгновенных прыжков на 768px читается хуже, чем плавный скролл.
  var SCROLL_NATIVE = /[?&]scroll=native(&|$)/.test(location.search);
  // ?scroll=deck — вернуть прыжки по разделам даже в тихом режиме
  var SCROLL_DECK = /[?&]scroll=deck(&|$)/.test(location.search);
  if (SCROLL_NATIVE || SCROLL_DECK) root.classList.add(SCROLL_DECK ? 'scroll-deck' : 'scroll-native');
  // ?step=dip — мягкий переход «через затемнение»: дорогой композит экрана только один,
  // остальное — плавное изменение прозрачности одной шторки (её композитор тянет легче).
  var STEP_DIP = /[?&]step=dip(&|$)/.test(location.search);
  var DIP_IN = Math.min(600, Math.max(60, +(new URLSearchParams(location.search).get('dipin') || 150)));
  var DIP_OUT = Math.min(900, Math.max(80, +(new URLSearchParams(location.search).get('dipout') || 260)));
  var veil = null;
  function getVeil() {
    if (veil) return veil;
    veil = document.createElement('div');
    veil.id = 'deckVeil';
    veil.setAttribute('aria-hidden', 'true');
    veil.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;margin:0;z-index:80;' +
      'pointer-events:none;background:#070a0e;opacity:0;will-change:opacity;';
    document.body.appendChild(veil);
    return veil;
  }
  function dipTo(target, done) {
    var v = getVeil();
    animating = true;
    v.style.transition = 'opacity ' + DIP_IN + 'ms ease';
    v.style.opacity = '0.94';
    setTimeout(function () {
      root.classList.add('snap-off');
      var prev = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      window.scrollTo(0, target);
      root.style.scrollBehavior = prev;
      root.classList.remove('snap-off');
      v.style.transition = 'opacity ' + DIP_OUT + 'ms ease';
      v.style.opacity = '0';
      setTimeout(function () { animating = false; done(); }, DIP_OUT + 30);
    }, DIP_IN + 10);
  }

  var DUR_MIN = 650, DUR_MAX = 810, DUR_FACTOR = 0.69;

  function indexAt(y) {
    var best = 0, bestD = Infinity;
    for (var i = 0; i < sections.length; i++) {
      var d = Math.abs(sections[i].offsetTop - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function ease(t) { return 1 - Math.pow(1 - t, 3); }

  function setActive(i) {
    var links = document.querySelectorAll('.nav-menu .nav-link');
    for (var k = 0; k < links.length; k++) links[k].classList.toggle('active', k === i);
  }

  function flush() {
    if (!queued) return;
    var q = queued; queued = 0;
    goTo(indexAt(window.pageYOffset) + q);
  }

  // прыжок через несколько разделов: один кадр растворения, без пролёта
  function snapshot(el) {
    var clone = el.cloneNode(true);
    if (clone.id) clone.removeAttribute('id');
    var ids = clone.querySelectorAll('[id]');
    for (var i = 0; i < ids.length; i++) ids[i].removeAttribute('id');
    clone.setAttribute('aria-hidden', 'true');
    clone.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;margin:0;' +
      'z-index:60;pointer-events:none;opacity:1;transform:none;background:#070a0e;' +
      'transition:opacity 650ms ease, transform 650ms ease, filter 650ms ease;filter:blur(0px);';
    document.body.appendChild(clone);
    return clone;
  }

  function jumpTo(i, from, target, delta) {
    var fromEl = sections[from];
    var dirUp = delta > 0;
    // в тихом режиме переход короче: на Retina каждый кадр прокрутки = полный композит экрана
    var DUR = liteMode() ? 300 : 650;

    var out = snapshot(fromEl);
    var t0 = performance.now();

    root.classList.add('snap-off');
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, target);

    function frame(t) {
      var p = Math.min(1, (t - t0) / DUR);
      if (!liteMode()) {
        out.style.transform = 'scale(' + (1 + (dirUp ? -1 : 1) * 0.09 * Math.pow(p, 0.5)).toFixed(4) + ')';
        out.style.filter = 'blur(' + (12 * Math.pow(p, 0.55)).toFixed(1) + 'px)';
      }
      out.style.opacity = String(Math.max(0, 1 - 0.82 * p));
      if (p < 1) { jumpRaf = requestAnimationFrame(frame); return; }
      if (out.parentNode) out.parentNode.removeChild(out);
      root.classList.remove('snap-off');
      animating = false;
      flush();
    }
    cancelAnimationFrame(jumpRaf);
    jumpRaf = requestAnimationFrame(frame);
  }

  function goTo(i, lock) {
    if (i < 0 || i >= sections.length) return;
    var target = sections[i].offsetTop;
    var start = window.pageYOffset;
    var delta = target - start;
    if (Math.abs(delta) < 1) { animating = false; flush(); return; }
    if (STEP_DIP) { dipTo(target, flush); return; }
    // в тихом режиме переход мгновенный: на слабом GPU анимированный скролл всё равно рвётся
    if (reduce.matches || STEP_INSTANT || liteMode()) {
      window.scrollTo(0, target);
      // без этого флаг пролёта оставался включённым: барабан замирал и переставал
      // закрываться и реагировать на клики (мгновенный переход не запускает frame())
      if (window.__drumFlightEnd) window.__drumFlightEnd();
      animating = false;   // мгновенный путь не гоняет frame(), поэтому сбрасываем флаг вручную
      flush();
      return;
    }

    var DUR_MIN = 650, DUR_MAX = 810, FACTOR = 0.69;
    var dur = Math.min(DUR_MAX, Math.max(DUR_MIN, Math.abs(delta) * FACTOR));
    if (liteMode()) dur = 300;   // тихий режим: меньше кадров с полным композитом
    // фиксируем выбранный раздел на всё время пролёта — только для явного выбора (тап/клик),
    // при прокрутке колесом подсветка идёт за фактической позицией
    if (lock) {
      window.__deckLockId = sections[i].id;
      window.__deckLockUntil = performance.now() + dur + 400;
    }
    var t0 = performance.now();
    var from = indexAt(start);
    var fromEl = sections[from];
    var back = delta < 0;
    fromEl.style.transformOrigin = back ? '50% 100%' : '50% 0%';
    fromEl.style.willChange = 'transform, opacity, filter';
    var far = Math.abs(i - from) > 1;
    var toEl = sections[i];
    var incomingBlur = !far && from !== i;
    var scene = document.querySelector('.main-content') || document.body;
    animating = true;
    root.classList.add('snap-off');

    function frame(t) {
      var p = Math.min(1, (t - t0) / dur);
      window.scrollTo(0, start + delta * ease(p));
      var lite = liteMode();
      if (!lite && far) { var bp = Math.min(1, p / 0.82);
        scene.style.filter = 'blur(' + (10 * Math.sin(Math.PI * bp)).toFixed(2) + 'px)'; }
      if (from !== i) {
        var k = p;
        fromEl.style.opacity = String(Math.max(0, 1 - 0.82 * k));
        if (!lite) {
          fromEl.style.filter = 'blur(' + (12 * Math.pow(k, 0.55)).toFixed(1) + 'px)';
          fromEl.style.transform = 'scale(' + (1 + (back ? 1 : -1) * 0.125 * Math.pow(k, 0.5)).toFixed(4) + ')';
        }
        if (incomingBlur) {
          var ip = Math.min(1, p / 0.7);
          var ie = 1 - Math.pow(1 - ip, 3);
          if (!lite) toEl.style.filter = 'blur(' + (7 * (1 - ie)).toFixed(2) + 'px)';
          toEl.style.opacity = String((0.55 + 0.45 * ie).toFixed(3));
        }
      }
      if (p < 1) { raf = requestAnimationFrame(frame); return; }
      animating = false;
      if (window.__drumFlight && window.__drumFlightEnd) window.__drumFlightEnd();
      window.__deckLockId = null;
      window.__deckLockUntil = 0;
      root.classList.remove('snap-off');
      fromEl.style.opacity = '';
      fromEl.style.filter = '';
      fromEl.style.transform = '';
      fromEl.style.willChange = '';
      toEl.style.opacity = '';
      toEl.style.filter = '';
      // resync-after-tween
      if (typeof checkProximity === 'function') checkProximity();
      scene.style.filter = '';
      flush();
    }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  function intent(dir) {
    if (!mq.matches || !dir) return;
    if (animating) return;   // без цепочек: один жест = один переход
    goTo(indexAt(window.pageYOffset) + dir);
  }

  // catch-nav-click
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('.nav-menu .nav-link[href^="#"]') : null;
    if (!a || !mq.matches) return;
    var sec = document.getElementById(a.getAttribute('href').slice(1));
    if (!sec) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var i = sections.indexOf(sec);
    var from = indexAt(window.pageYOffset);
    if (i < 0) return;
    if (i === from) return;
    if (animating) return;
    animating = true;
    if (window.__drumIsOpen && window.__drumIsOpen()) {
      if (window.__drumCloseNow) window.__drumCloseNow();
      window.__drumFlightStart(i);
      goTo(i, false);
    } else {
      goTo(i, true);
    }
  }, true);
  // Колесо и тачпад: один жест = один переход.
  // Тачпад шлёт десятки мелких событий, а после пальцев ещё и инерцию. Без накопления
  // дельты и «хвоста» после анимации один жест прокрутки проскакивал 2-3 раздела подряд.
  var wheelAcc = 0, wheelDir = 0, wheelLastT = 0, wheelLocked = false;
  var WHEEL_STEP = 35;      // накопленная дельта жеста: тачпад шлёт 1-3px за событие
  var WHEEL_NOTCH = 90;     // одно крупное событие (щелчок колеса) = жест сразу
  var WHEEL_GAP = 250;      // тишина, после которой жест считается законченным
  window.addEventListener('wheel', function (e) {
    // В тихом режиме прокрутка по умолчанию свободная (как на обычных сайтах):
    // перехват колеса на слабом GPU даёт «нужно уверенно проводить по тачпаду».
    if (SCROLL_NATIVE || (liteMode() && !SCROLL_DECK)) return;
    if (!mq.matches || e.ctrlKey || !e.deltaY) return;
    e.preventDefault();
    var now = performance.now();
    // deltaMode: 0 — пиксели, 1 — строки, 2 — страницы
    var d = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY);
    var dir = d > 0 ? 1 : -1;
    var quiet = now - wheelLastT;
    wheelLastT = now;
    if (quiet > WHEEL_GAP) { wheelAcc = 0; wheelLocked = false; }   // начался новый жест
    if (wheelLocked || animating) return;
    if (dir !== wheelDir) { wheelAcc = 0; wheelDir = dir; }
    if (Math.abs(d) >= WHEEL_NOTCH) wheelAcc = WHEEL_STEP;   // колесо мыши: один щелчок = переход
    wheelAcc += Math.abs(d);
    if (wheelAcc < WHEEL_STEP) return;
    wheelAcc = 0;
    wheelLocked = true;   // до конца жеста (пауза ≥250мс) больше не прыгаем
    intent(dir);
  }, { passive: false });

  var lastKeyIntent = 0;
  window.addEventListener('keydown', function (e) {
    if (!mq.matches || e.metaKey || e.altKey) return;
    var k = e.key;
    if (k === 'Home') { e.preventDefault(); goTo(0); return; }
    if (k === 'End') { e.preventDefault(); goTo(sections.length - 1); return; }
    var dir = 0;
    if (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) dir = 1;
    else if (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey)) dir = -1;
    if (!dir) return;
    e.preventDefault();
    if (performance.now() - lastKeyIntent < 150) return;
    lastKeyIntent = performance.now();
    intent(dir);
  }, { passive: false });


  // мост для script.js: клики по элементам (в т.ч. из хиро) идут через тот же переход
  window.__deckGoTo = function (i) {
    if (!mq || !mq.matches) return false;
    if (typeof i !== 'number' || i < 0 || i >= sections.length) return false;
    if (animating) return true;
    goTo(i, true);
    return true;
  };
})();
