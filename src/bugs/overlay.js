// src/bugs/overlay.js
// bug-layer: создание слоя, спавн, ловля, счётчик, частицы.
window.BUGS = window.BUGS || {};

window.BUGS.overlay = (function () {
  'use strict';

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Лёгкий рендер пасхалки: perf-lite (программный композитор) или fx-low (слабый GPU).
  // Отвечает за остановку пыли под столом, число молний/частиц и screen-shake; частота
  // цикла логики выбирается в bugs.js (60 Гц для fx-low, ~30 Гц только для perf-lite).
  function isLite() { return document.documentElement.classList.contains('perf-lite') || document.documentElement.classList.contains('fx-low'); }
  function isFxLow() { var c = document.documentElement.classList; return c.contains('fx-low') && !c.contains('perf-lite'); }
  // v68: все жуки и боссы увеличены ещё на 35% относительно v37 (1.2 → 1.62).
  // От BUG_SCALE растут размер, хитбоксы, aim assist и дистанция между жуками.
  var BUG_SCALE = 1.62;
  var BASE = 30 * BUG_SCALE;  // 48.6px — базовый размер жука
  var MIN_DIST = 40;    // мин. дистанция между жуками при спавне (резерв)
  var SPLIT_SHAKE = 340; // мс: дрожь жука перед раздвоением

  var layer = null;
  var objLayer = null;
  var savedBodyOverflow = null; // снимок inline-стиля до входа в игру
  var hudEl = null;
  var objectiveEl = null;
  var exitEl = null;
  var hudRowEl = null;
  var counterEl = null;
  var timerEl = null;
  var finaleTimesEl = null; // v46: таблица «время / ошибки / штраф / итог» в финале
  var introEl = null;        // v49: экран интро в том же блокноте
  var introBtnEl = null;
  var introBackEl = null;   // v51: текстовая ссылка «Вернуться к резюме»
  var introActive = false;
  var introLeaving = false;
  var introTimer = null;
  var onIntroStart = null;   // колбэк: старт охоты после анимации интро
  var noteRows = [];
  var timerInterval = null;
  var bugs = [];
  var halvesCaught = {};   // { parentId: count } для duplicate
  var onComplete = null;
  var onExit = null;       // колбэк выхода из игры (кнопка в HUD) — §18.1
  var onRestart = null;    // колбэк «Ещё раз» из встроенного результата
  var goalEl = null;       // цель на жёлтом стикере в фоне
  var finaleVeilEl = null; // размытая подложка финального результата
  var againEl = null;
  var replaying = false;   // v40: идёт плавный возврат блокнота после «Ещё раз»
  var replayTimer = null;
  var resultTimeMs = 0;
  var bossSpawned = false;
  var BOSS_BASE = 1.4;                    // размер босса в config (size)
  var BOSS_SIZES = [1.4, 1.9, 2.4, 2.9];  // раунды 1–3 + взрыв (× BASE=36)
  var BOSS_HIT_RADII = [26, 30, 34].map(function (r) { return r * BUG_SCALE; }); // хитбокс босса, px
  var AIM_ASSIST = 16 * BUG_SCALE; // aim assist: прощение промаха, px

  var aimEl = null;        // прицел (точка удара)
  var swatterEl = null;    // мухобойка
  var rigEl = null;        // v39: общий контейнер «физический блокнот + лист HUD»
  var notebookArtEl = null; // вырезанный блокнот (clipboard + бумага + зажим) из foreground-слоя
  var swatting = false;
  var swatT = 0;
  var swatHitDone = false;
  // v65: электрическая мухобойка. Заряды тратятся на каждый мах (даже мимо),
  // ПКМ запускает зарядку до полной батареи. Пассивной регенерации нет.
  var CHARGE_MAX = 5;
  var CHARGE_SEG_MS = 550; // один заряд; пустая батарея — 2,75 с
  // v67: финальная мухобойка (концепт A): увеличенный щиток с полупрозрачной
  // решёткой, тонкая удлинённая шейка и аккумуляторная рукоять с 5 LED.
  var SWATTER_SVG = [
    "<svg class=\"bug-swatter-art\" width=\"92\" height=\"168\" viewBox=\"0 0 92 168\" fill=\"none\" aria-hidden=\"true\" focusable=\"false\">",
    "  <defs>",
    "    <linearGradient id=\"swatBody\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\">",
    "      <stop offset=\"0\" stop-color=\"#09111a\"/><stop offset=\".14\" stop-color=\"#22364a\"/><stop offset=\".38\" stop-color=\"#3b5169\"/>",
    "      <stop offset=\".55\" stop-color=\"#1c2c3e\"/><stop offset=\".86\" stop-color=\"#263a50\"/><stop offset=\"1\" stop-color=\"#08101a\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatSteel\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">",
    "      <stop offset=\"0\" stop-color=\"#c9d9e8\"/><stop offset=\".25\" stop-color=\"#637b93\"/><stop offset=\".5\" stop-color=\"#1d2d3f\"/>",
    "      <stop offset=\".75\" stop-color=\"#8298af\"/><stop offset=\"1\" stop-color=\"#152230\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatCopper\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">",
    "      <stop offset=\"0\" stop-color=\"#f1c28d\"/><stop offset=\".33\" stop-color=\"#b8753f\"/><stop offset=\".68\" stop-color=\"#6d3e20\"/><stop offset=\"1\" stop-color=\"#d79a63\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatRim\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">",
    "      <stop offset=\"0\" stop-color=\"#8299b1\"/><stop offset=\".22\" stop-color=\"#31465d\"/><stop offset=\".5\" stop-color=\"#101d2b\"/>",
    "      <stop offset=\".76\" stop-color=\"#3a516a\"/><stop offset=\"1\" stop-color=\"#0a121c\"/>",
    "    </linearGradient>",
    "    <radialGradient id=\"swatMesh\" cx=\"40%\" cy=\"35%\" r=\"75%\">",
    "      <stop offset=\"0\" stop-color=\"#23455e\" stop-opacity=\".42\"/><stop offset=\".6\" stop-color=\"#0e2234\" stop-opacity=\".35\"/><stop offset=\"1\" stop-color=\"#07121c\" stop-opacity=\".3\"/>",
    "    </radialGradient>",
    "    <radialGradient id=\"swatLedOn\" cx=\"35%\" cy=\"30%\" r=\"75%\">",
    "      <stop offset=\"0\" stop-color=\"#fffbe6\"/><stop offset=\".45\" stop-color=\"#fde68a\"/><stop offset=\"1\" stop-color=\"#f59e0b\"/>",
    "    </radialGradient>",
    "    <filter id=\"swatLedGlow\" x=\"-250%\" y=\"-250%\" width=\"600%\" height=\"600%\">",
    "      <feGaussianBlur stdDeviation=\"1.7\" result=\"b\"/><feMerge><feMergeNode in=\"b\"/><feMergeNode in=\"b\"/><feMergeNode in=\"SourceGraphic\"/></feMerge>",
    "    </filter>",
    "    <filter id=\"swatArcGlow\" x=\"-50%\" y=\"-50%\" width=\"200%\" height=\"200%\">",
    "      <feGaussianBlur stdDeviation=\"1.5\" result=\"b\"/><feMerge><feMergeNode in=\"b\"/><feMergeNode in=\"SourceGraphic\"/></feMerge>",
    "    </filter>",
    "    <clipPath id=\"swatMeshClip\"><circle cx=\"46\" cy=\"41\" r=\"26.2\"/></clipPath>",
    "  </defs>",
    "  <g id=\"swatNeckHandle\" stroke-linejoin=\"round\">",
    "    <path d=\"M41.2 66 L39.4 94 Q39 100 41.2 103 L50.8 103 Q53 100 52.6 94 L50.8 66 Z\" fill=\"url(#swatBody)\" stroke=\"#050c14\" stroke-width=\"1\"/>",
    "    <path d=\"M44.1 69 L42.9 91\" stroke=\"#9fb6cc\" stroke-width=\".9\" stroke-linecap=\"round\" opacity=\".32\"/>",
    "    <rect x=\"39.6\" y=\"83.5\" width=\"12.8\" height=\"4.2\" rx=\"2.1\" fill=\"url(#swatCopper)\" stroke=\"#1b100a\" stroke-width=\".5\"/>",
    "    <rect x=\"39.2\" y=\"92.6\" width=\"13.6\" height=\"2.8\" rx=\"1.4\" fill=\"url(#swatSteel)\" opacity=\".75\"/>",
    "    <rect x=\"35\" y=\"102\" width=\"22\" height=\"63\" rx=\"10.8\" fill=\"url(#swatBody)\" stroke=\"#050c14\" stroke-width=\"1.1\"/>",
    "    <rect x=\"35.3\" y=\"102\" width=\"21.4\" height=\"5\" rx=\"2.4\" fill=\"url(#swatSteel)\" stroke=\"#0a121b\" stroke-width=\".5\"/>",
    "    <rect x=\"35.5\" y=\"107.8\" width=\"21\" height=\"1.6\" rx=\".8\" fill=\"url(#swatCopper)\" opacity=\".9\"/>",
    "    <rect x=\"40.2\" y=\"110.5\" width=\"11.6\" height=\"36\" rx=\"5.8\" fill=\"#050d16\" stroke=\"#31475c\" stroke-width=\".8\"/>",
    "    <g stroke=\"#050b12\" stroke-width=\"1.1\" opacity=\".65\" stroke-linecap=\"round\">",
    "      <path d=\"M39.6 151 H52.4 M39.6 154 H52.4 M40.6 157 H51.4 M42 160 H50\"/>",
    "    </g>",
    "    <path d=\"M37.8 161.5 Q46 165.2 54.2 161.5\" fill=\"none\" stroke=\"url(#swatSteel)\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
    "  </g>",
    "  <g id=\"swatLeds\" class=\"bug-leds\">",
    "    <g class=\"bug-led\" data-led=\"0\">",
    "      <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"116\" r=\"2.85\"/>",
    "      <circle class=\"bug-led-glow\" cx=\"46\" cy=\"116\" r=\"3.6\"/>",
    "      <circle class=\"bug-led-core\" cx=\"46\" cy=\"116\" r=\"1.85\"/>",
    "      <circle class=\"bug-led-ring\" cx=\"46\" cy=\"116\" r=\"2.35\" transform=\"rotate(-90 46 116)\"/>",
    "      <circle class=\"bug-led-hi\" cx=\"45.35\" cy=\"115.35\" r=\"0.55\"/>",
    "    </g>",
    "    <g class=\"bug-led\" data-led=\"1\">",
    "      <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"122.5\" r=\"2.85\"/>",
    "      <circle class=\"bug-led-glow\" cx=\"46\" cy=\"122.5\" r=\"3.6\"/>",
    "      <circle class=\"bug-led-core\" cx=\"46\" cy=\"122.5\" r=\"1.85\"/>",
    "      <circle class=\"bug-led-ring\" cx=\"46\" cy=\"122.5\" r=\"2.35\" transform=\"rotate(-90 46 122.5)\"/>",
    "      <circle class=\"bug-led-hi\" cx=\"45.35\" cy=\"121.85\" r=\"0.55\"/>",
    "    </g>",
    "    <g class=\"bug-led\" data-led=\"2\">",
    "      <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"129\" r=\"2.85\"/>",
    "      <circle class=\"bug-led-glow\" cx=\"46\" cy=\"129\" r=\"3.6\"/>",
    "      <circle class=\"bug-led-core\" cx=\"46\" cy=\"129\" r=\"1.85\"/>",
    "      <circle class=\"bug-led-ring\" cx=\"46\" cy=\"129\" r=\"2.35\" transform=\"rotate(-90 46 129)\"/>",
    "      <circle class=\"bug-led-hi\" cx=\"45.35\" cy=\"128.35\" r=\"0.55\"/>",
    "    </g>",
    "    <g class=\"bug-led\" data-led=\"3\">",
    "      <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"135.5\" r=\"2.85\"/>",
    "      <circle class=\"bug-led-glow\" cx=\"46\" cy=\"135.5\" r=\"3.6\"/>",
    "      <circle class=\"bug-led-core\" cx=\"46\" cy=\"135.5\" r=\"1.85\"/>",
    "      <circle class=\"bug-led-ring\" cx=\"46\" cy=\"135.5\" r=\"2.35\" transform=\"rotate(-90 46 135.5)\"/>",
    "      <circle class=\"bug-led-hi\" cx=\"45.35\" cy=\"134.85\" r=\"0.55\"/>",
    "    </g>",
    "    <g class=\"bug-led\" data-led=\"4\">",
    "      <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"142\" r=\"2.85\"/>",
    "      <circle class=\"bug-led-glow\" cx=\"46\" cy=\"142\" r=\"3.6\"/>",
    "      <circle class=\"bug-led-core\" cx=\"46\" cy=\"142\" r=\"1.85\"/>",
    "      <circle class=\"bug-led-ring\" cx=\"46\" cy=\"142\" r=\"2.35\" transform=\"rotate(-90 46 142)\"/>",
    "      <circle class=\"bug-led-hi\" cx=\"45.35\" cy=\"141.35\" r=\"0.55\"/>",
    "    </g>",
    "  </g>",
    "  <g id=\"swatHead\">",
    "    <circle cx=\"46\" cy=\"41\" r=\"31.5\" fill=\"url(#swatRim)\" stroke=\"#050b12\" stroke-width=\"1.2\"/>",
    "    <circle cx=\"46\" cy=\"41\" r=\"30.2\" fill=\"none\" stroke=\"url(#swatSteel)\" stroke-width=\"1\" opacity=\".85\"/>",
    "    <circle cx=\"46\" cy=\"41\" r=\"27\" fill=\"url(#swatMesh)\" stroke=\"#060d16\" stroke-width=\"1\"/>",
    "    <g clip-path=\"url(#swatMeshClip)\">",
    "      <g stroke=\"#93adc7\" stroke-width=\".85\" opacity=\".5\">",
    "        <path d=\"M20 27 H72 M20 34 H72 M20 41 H72 M20 48 H72 M20 55 H72\"/>",
    "        <path d=\"M32 15 V67 M39 15 V67 M46 15 V67 M53 15 V67 M60 15 V67\"/>",
    "      </g>",
    "      <g fill=\"none\" stroke=\"#7dd3fc\" stroke-width=\"1.05\" stroke-linecap=\"round\" stroke-linejoin=\"round\" filter=\"url(#swatArcGlow)\" opacity=\".85\">",
    "        <path d=\"M28 34 L34 37 L31 42 L39 44 L36 49 L43 52\"/>",
    "        <path d=\"M57 25 L53 30 L59 34 L55 39 L61 42 L58 48 L65 50\"/>",
    "      </g>",
    "    </g>",
    "    <circle cx=\"46\" cy=\"41\" r=\"27.1\" fill=\"none\" stroke=\"#67e8f9\" stroke-width=\"1\" opacity=\".5\" filter=\"url(#swatArcGlow)\"/>",
    "    <g fill=\"#c8d8e8\" opacity=\".85\">",
    "      <circle cx=\"46\" cy=\"10\" r=\"1.6\"/><circle cx=\"77\" cy=\"41\" r=\"1.6\"/><circle cx=\"46\" cy=\"72\" r=\"1.6\"/><circle cx=\"15\" cy=\"41\" r=\"1.6\"/>",
    "    </g>",
    "  </g>",
    "</svg>",
  ].join('\n');
  var ledEls = [];
  var chargeRingEl = null; // LED, у которого сейчас рисуется прогресс текущего заряда
  var chargeT = 0;
  var denyTimer = 0;
  // v69: одноразовая подсказка «Удерживайте ПКМ, чтобы зарядить». Показывается
  // при первой разрядке батареи (и остаётся на первую попытку сухого удара),
  // следует за мухобойкой и больше в этом забеге не появляется.
  var emptyHintEl = null;
  var emptyHintTimer = 0;
  var emptyHintArmed = true;
  var emptyHintTf = '';
  // viewBox 92×168: центр вращения в нижней части рукояти, центр сетки (46,41).
  var SWAT_PIVOT_X = 46;
  var SWAT_PIVOT_Y = 156;
  var SWAT_REACH = 115; // 156 − 41: на пике маха центр сетки совпадает с курсором
  var SWAT_ORBIT = 90;     // градусов: поворот всей мухобойки вокруг курсора (ССW)

  // v43: один и тот же блокнот из webp во всех состояниях. Контур его бумаги
  // снят по кромке (координаты 2048×1152; TL, TR, BR, BL). Раньше в игре брали
  // бумагу старого фона, а в финале — новую; теперь HUD всегда ложится на эту.
  var PAPER_QUAD = [
    { x: -6.56, y: 806.40 },
    { x: 246.13, y: 703.85 },
    { x: 412.09, y: 1035.83 },
    { x: 146.82, y: 1154.07 }
  ];
  var PAPER_FIT = .95; // 5% поля: лист остаётся внутри экрана на всех вьюпортах
  // v41: новый cutout обрезан по alpha и лежит в той же системе координат
  // 2048×1152, что и старый: x=-29 (5px слева), y=684; 462×498 при 1:1.
  // Сам файл 924×996 (2× для резкости) — CSS растягивает его на этот bbox.
  var NOTEBOOK_ART = { x: -29, y: 684, w: 462, h: 498 };
  var FINALE_ROT = 20.68; // deg: подъём поворачивает весь блокнот, а не отдельный лист
  var FINALE_SCALE = 1.18;

  function state() { return window.BUGS.state.runtime; }
  function cfgById(id) { return window.BUGS.config.byId(id); }
  function toasts() { return window.BUGS.toasts; }
  function i18n() { return window.BUGS.i18n; }

  // v43: пауза на время подсказки (?). Игровые setTimeout-ы (дрожь дубликата и
  // взрыв босса) тоже должны стоять, а не догонять после продолжения.
  var gameTimers = [];
  function startGameTimer(rec, delay) {
    rec.started = performance.now();
    rec.id = setTimeout(function () {
      var i = gameTimers.indexOf(rec);
      if (i >= 0) gameTimers.splice(i, 1);
      rec.id = 0;
      rec.fn();
    }, delay);
  }
  function gameTimeout(fn, ms) {
    var rec = { fn: fn, remain: ms, started: 0, id: 0 };
    gameTimers.push(rec);
    startGameTimer(rec, ms);
    return rec;
  }
  function pauseGameTimers(now) {
    for (var i = 0; i < gameTimers.length; i++) {
      var r = gameTimers[i];
      if (!r.id) continue;
      clearTimeout(r.id);
      r.id = 0;
      r.remain = Math.max(0, r.remain - (now - r.started));
    }
  }
  function resumeGameTimers() {
    for (var i = 0; i < gameTimers.length; i++) {
      var r = gameTimers[i];
      if (!r.id) startGameTimer(r, r.remain);
    }
  }
  function clearGameTimers() {
    for (var i = 0; i < gameTimers.length; i++) if (gameTimers[i].id) clearTimeout(gameTimers[i].id);
    gameTimers = [];
  }

  var helpStartedAt = 0;

  function pauseHunt() {
    if (state().paused) return;
    state().paused = true;
    helpStartedAt = performance.now();
    document.body.classList.add('bugs-help');
    pauseGameTimers(helpStartedAt);
    if (timerEl && state().startTime != null) timerEl.textContent = window.BUGS.formatTime(helpStartedAt - state().startTime);
  }

  function resumeHunt() {
    if (!state().paused) return;
    var now = performance.now();
    if (state().startTime != null) state().startTime += now - helpStartedAt;
    state().paused = false;
    helpStartedAt = 0;
    document.body.classList.remove('bugs-help');
    resumeGameTimers();
    if (timerEl && state().startTime != null) timerEl.textContent = window.BUGS.formatTime(now - state().startTime);
  }

  function setHelpOpen(open) {
    if (!hudEl) return;
    var next = !!open;
    if (hudEl.classList.contains('is-help-open') === next) return;
    hudEl.classList.toggle('is-help-open', next);
    var hb = hudEl.querySelector('.bug-note-help-btn');
    if (hb) hb.setAttribute('aria-expanded', next ? 'true' : 'false');
    var htitle = hudEl.querySelector('.bug-note-help-title');
    if (htitle) htitle.textContent = i18n().t('bugs.journal.help', 'How to play') + (next ? ' · ' + i18n().t('bugs.journal.paused', 'Пауза') : '');
    if (next) pauseHunt(); else resumeHunt();
    publishHudZone();
  }

  function closeHelp() {
    if (hudEl && hudEl.classList.contains('is-help-open')) setHelpOpen(false);
  }

  function goalText() {
    if (state().completed) {
      return i18n().t('bugs.goal.done', 'Desk cleared!\n10/10 · {time}')
        .replace('{time}', window.BUGS.formatTime(totalTimeMs()));
    }
    if (bossSpawned) {
      var bb = bossMain();
      if (bb && bb.boss) {
        if (bossClones().length) return i18n().t('bugs.goal.findReal', 'Find the real one');
        if (bb.boss.round === 1) return i18n().t('bugs.goal.wave1', 'Wave 1\nBoss can\nrestore\nhealth');
        if (bb.boss.round === 2) return i18n().t('bugs.goal.wave2', 'Wave 2\nDefeat the boss');
        if (bb.boss.round === 3) return i18n().t('bugs.goal.wave3', 'Wave 3\nDefeat the boss');
      }
      return i18n().t('bugs.goal.boss', 'Only the critical bug is left. Hit it in the window.');
    }
    return i18n().t('bugs.goal.start', 'Catch all the bugs and clear the desk');
  }

  function syncGoal() {
    if (!goalEl) return;
    var txt = goalText();
    if (goalEl.textContent !== txt) goalEl.textContent = txt;
    goalEl.classList.toggle('is-done', !!state().completed);
  }

  // v46: базовое время + штраф = итог. Штраф живёт в state().runtime и не
  // зависит от паузы, подсказки и переходов интерфейса.
  function totalTimeMs() { return resultTimeMs + (state().penaltyMs || 0); }

  function renderFinaleTimes() {
    if (!finaleTimesEl) return;
    var rt = state();
    var base = resultTimeMs || 0;
    var pen = rt.penaltyMs || 0;
    var vals = {
      base: window.BUGS.formatTime(base),
      wrong: String(rt.wrongHits || 0),
      penalty: '+' + window.BUGS.formatTime(pen),
      total: window.BUGS.formatTime(base + pen)
    };
    var nodes = finaleTimesEl.querySelectorAll('[data-time]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = vals[nodes[i].getAttribute('data-time')] || '';
  }

  // Решаем гомографию единичного квадрата → 4 точки (TL, TR, BR, BL).
  function homographyUnitQuad(p) {
    var u = [0, 1, 1, 0], v = [0, 0, 1, 1], m = [], i, c, r;
    for (i = 0; i < 4; i++) {
      m.push([u[i], v[i], 1, 0, 0, 0, -u[i] * p[i].x, -v[i] * p[i].x, p[i].x]);
      m.push([0, 0, 0, u[i], v[i], 1, -u[i] * p[i].y, -v[i] * p[i].y, p[i].y]);
    }
    for (c = 0; c < 8; c++) {
      var piv = c;
      for (r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
      if (piv !== c) { var tmp = m[c]; m[c] = m[piv]; m[piv] = tmp; }
      var d = m[c][c] || 1;
      for (i = c; i <= 8; i++) m[c][i] /= d;
      for (r = 0; r < 8; r++) { if (r === c) continue; var f = m[r][c]; if (!f) continue; for (i = c; i <= 8; i++) m[r][i] -= f * m[c][i]; }
    }
    var h = [];
    for (i = 0; i < 8; i++) h.push(m[i][8]);
    return h;
  }
  // CSS matrix3d для прямоугольника w×h → экранный четырёхугольник.
  function noteMatrix3d(w, h, quad) {
    var k = homographyUnitQuad(quad);
    var m = [k[0] / w, k[3] / w, 0, k[6] / w, k[1] / h, k[4] / h, 0, k[7] / h, 0, 0, 1, 0, k[2], k[5], 0, 1];
    return 'matrix3d(' + m.map(function (v) { return (Math.abs(v) < 1e-14 ? 0 : v).toFixed(9); }).join(',') + ')';
  }
  function paperQuadScreen(ob) {
    var cx = 0, cy = 0, i;
    for (i = 0; i < 4; i++) { cx += PAPER_QUAD[i].x; cy += PAPER_QUAD[i].y; }
    cx /= 4; cy /= 4;
    return PAPER_QUAD.map(function (p) { return ob.project(cx + (p.x - cx) * PAPER_FIT, cy + (p.y - cy) * PAPER_FIT); });
  }
  // Центр объединённого габарита «блокнот + лист» до подъёма. Он же —
  // transform-origin wrapper-а, чтобы вся физическая группа шла в центр.
  function publishRigOrigin(ob) {
    if (!rigEl || !notebookArtEl || !hudEl || !ob || !ob.project) return;
    // Чистая геометрия (без getBoundingClientRect): та же формула верна и после
    // resize уже в финале, когда wrapper.transform.active.
    var q = paperQuadScreen(ob);
    var ax = ob.project(NOTEBOOK_ART.x, NOTEBOOK_ART.y);
    var bx = ob.project(NOTEBOOK_ART.x + NOTEBOOK_ART.w, NOTEBOOK_ART.y + NOTEBOOK_ART.h);
    if (!q || q.length !== 4 || !ax || !bx) return;
    var xl = Math.min(q[0].x, q[1].x, q[2].x, q[3].x, ax.x), xr = Math.max(q[0].x, q[1].x, q[2].x, q[3].x, bx.x);
    var yt = Math.min(q[0].y, q[1].y, q[2].y, q[3].y, ax.y), yb = Math.max(q[0].y, q[1].y, q[2].y, q[3].y, bx.y);
    var cx = (xl + xr) / 2, cy = (yt + yb) / 2;
    var st = document.documentElement.style;
    st.setProperty('--bug-rig-ox', cx.toFixed(2) + 'px');
    st.setProperty('--bug-rig-oy', cy.toFixed(2) + 'px');
    st.setProperty('--bug-rig-dx', (window.innerWidth / 2 - cx).toFixed(2) + 'px');
    st.setProperty('--bug-rig-dy', (window.innerHeight / 2 - cy).toFixed(2) + 'px');
  }

  // 25.12.2026: прямоугольник блокнота для behaviors (не пускать жуков под HUD).
  function publishHudZone() {
    if (!hudEl) return;
    var rootStyle = document.documentElement.style;
    // v34: HUD лежит НА блокноте из фона оверлея, поэтому привязываем его к
    // координатам картинки. project() уже учитывает left/bottom cover-кадрирование.
    var ob = window.BUGS.obstacles;
    if (ob && ob.project) {
      var anchorPx = ob.project(20, 810);
      var unit = ob.project(1, 0), zero = ob.project(0, 0);
      var imgScale = unit.x - zero.x;
      rootStyle.setProperty('--bug-note-left', anchorPx.x.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-note-top', anchorPx.y.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-note-scale', imgScale.toFixed(5));
      var goalPx = ob.project(859, 772);
      rootStyle.setProperty('--bug-goal-left', goalPx.x.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-goal-top', goalPx.y.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-goal-scale', imgScale.toFixed(5));
      // v39: лист HUD кладём НА настоящую бумагу тем же гомографическим переносом.
      if (hudEl.offsetWidth && hudEl.offsetHeight) {
        rootStyle.setProperty('--bug-note-tf', noteMatrix3d(hudEl.offsetWidth, hudEl.offsetHeight, paperQuadScreen(ob)));
      }
      var artPx = ob.project(NOTEBOOK_ART.x, NOTEBOOK_ART.y);
      rootStyle.setProperty('--bug-note-art-left', artPx.x.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-note-art-top', artPx.y.toFixed(2) + 'px');
      rootStyle.setProperty('--bug-note-art-width', (NOTEBOOK_ART.w * imgScale).toFixed(2) + 'px');
      rootStyle.setProperty('--bug-note-art-height', (NOTEBOOK_ART.h * imgScale).toFixed(2) + 'px');
      publishRigOrigin(ob);
    }
    var r = hudEl.getBoundingClientRect();
    // Резервируем и полосу тостов над блокнотом (до 2 шт. по 4.5 с): иначе
    // всплывающая карточка на минуту закрывает жука. Сами тосты ставятся CSS
    // относительно этих переменных (они в документе, а не внутри hudEl).
    var reserve = 0; // попапов нет: над блокнотом больше не нужна пустая полоса
    // v43: зона-исключение для жуков — контур листа (PAPER_QUAD .95) + весь
    // физический блокнот (борт/зажим; cutout теперь лежит над жуками). Считаем
    // из геометрии, а не из getBoundingClientRect: во время .68s transform
    // (подъём/возврат ?) rect промежуточный и толкал бы жуков по неверной зоне.
    var z;
    if (ob && ob.project) {
      var qz = paperQuadScreen(ob);
      var za = ob.project(NOTEBOOK_ART.x, NOTEBOOK_ART.y);
      var zb = ob.project(NOTEBOOK_ART.x + NOTEBOOK_ART.w, NOTEBOOK_ART.y + NOTEBOOK_ART.h);
      var zleft = Math.min(qz[0].x, qz[1].x, qz[2].x, qz[3].x, za.x);
      var zright = Math.max(qz[0].x, qz[1].x, qz[2].x, qz[3].x, zb.x);
      var ztop = Math.min(qz[0].y, qz[1].y, qz[2].y, qz[3].y, za.y);
      var zbottom = Math.max(qz[0].y, qz[1].y, qz[2].y, qz[3].y, zb.y);
      z = { left: zleft, top: Math.max(0, ztop - reserve), right: zright, bottom: zbottom,
        width: zright - zleft, height: zbottom - Math.max(0, ztop - reserve), vw: window.innerWidth, vh: window.innerHeight };
    } else {
      z = { left: r.left, top: Math.max(0, r.top - reserve), right: r.right, bottom: r.bottom,
        width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
    }
    window.BUGS.hudZone = z;
    rootStyle.setProperty('--bug-hud-top', Math.round(r.top) + 'px');
    rootStyle.setProperty('--bug-hud-left', Math.round(r.left) + 'px');
    rootStyle.setProperty('--bug-hud-width', Math.round(r.width) + 'px');
  }

  /* ---------- слой и счётчик ---------- */

  function lockPageScroll() {
    if (savedBodyOverflow) return;
    savedBodyOverflow = {
      value: document.body.style.getPropertyValue('overflow'),
      priority: document.body.style.getPropertyPriority('overflow')
    };
    document.body.style.overflow = 'hidden';
  }

  function restorePageScroll() {
    if (!savedBodyOverflow) return;
    if (savedBodyOverflow.value) document.body.style.setProperty('overflow', savedBodyOverflow.value, savedBodyOverflow.priority);
    else document.body.style.removeProperty('overflow');
    savedBodyOverflow = null;
  }

  function create() {
    if (layer) return layer;

    layer = document.createElement('div');
    layer.className = 'bug-layer';
    layer.setAttribute('aria-hidden', 'false');
    document.body.appendChild(layer);
    lockPageScroll(); // блокируем скролл фона, сохранив его исходный inline-overflow
    // флаг для CSS/JS: во время игры в lite прячем «фонарик» курсора (лишний слой и rAF)
    document.body.classList.add('bugs-active');

    // ОБЪЕКТЫ ОТДЕЛЬНЫМ СЛОЕМ (25.12.2026): тот же кадр-маска, что лежит в фоне,
    // но выше жуков. Так предмет, имеющий высоту, перекрывает их, а не наоборот.
    objLayer = document.createElement('div');
    objLayer.className = 'bug-object-layer';
    objLayer.setAttribute('aria-hidden', 'true');
    layer.appendChild(objLayer);
    // в lite пыль (9 fps, свой rAF-цикл) на время игры ставим на паузу: меньше
    // конкурирующих кадров, ровнее 30 fps; после игры возвращается
    if (isLite() && window.__dustStop) window.__dustStop();

    hudEl = document.createElement('div');
    hudEl.className = 'bug-hud-bottom bug-note-hud';

    // 25.12.2026: HUD переехал на блокнот слева. Шапка с названием, цель,
    // статистика, чек-лист пойманных жуков, подсказка и две служебные кнопки.
    var noteHeadEl = document.createElement('div');
    noteHeadEl.className = 'bug-note-head';
    var noteHeadingEl = document.createElement('div');
    noteHeadingEl.className = 'bug-note-heading';
    var noteKickerEl = document.createElement('span');
    noteKickerEl.className = 'bug-note-kicker';
    noteKickerEl.textContent = i18n().t('bugs.journal.kicker', 'QA // BUG REPORT');
    var noteTitleEl = document.createElement('span');
    noteTitleEl.className = 'bug-note-title';
    noteTitleEl.textContent = i18n().t('bugs.journal.title', 'Bug hunt log');
    noteHeadingEl.appendChild(noteKickerEl);
    noteHeadingEl.appendChild(noteTitleEl);

    var noteToolsEl = document.createElement('div');
    noteToolsEl.className = 'bug-note-tools';
    var helpBtnEl = document.createElement('button');
    helpBtnEl.type = 'button';
    helpBtnEl.className = 'bug-note-tool bug-note-help-btn';
    helpBtnEl.setAttribute('aria-label', i18n().t('bugs.journal.help', 'How to play'));
    helpBtnEl.setAttribute('aria-expanded', 'false');
    helpBtnEl.textContent = '?';
    helpBtnEl.title = i18n().t('bugs.journal.help', 'How to play');
    var foldBtnEl = document.createElement('button');
    foldBtnEl.type = 'button';
    foldBtnEl.className = 'bug-note-tool bug-note-tool--fold';
    foldBtnEl.setAttribute('aria-label', i18n().t('bugs.journal.fold', 'Fold'));
    foldBtnEl.setAttribute('aria-expanded', 'true');
    foldBtnEl.textContent = '\u2212';
    foldBtnEl.title = i18n().t('bugs.journal.fold', 'Fold');
    noteToolsEl.appendChild(helpBtnEl);
    noteToolsEl.appendChild(foldBtnEl);
    noteHeadEl.appendChild(noteHeadingEl);
    noteHeadEl.appendChild(noteToolsEl);

    // Карандашный рисунок жука — часть листа, не кнопка и не цель.
    var noteSketchEl = document.createElement('span');
    noteSketchEl.className = 'bug-note-sketch';
    noteSketchEl.setAttribute('aria-hidden', 'true');
    noteSketchEl.innerHTML = "<svg viewBox=\"0 0 72 52\" xmlns=\"http://www.w3.org/2000/svg\" aria-hidden=\"true\"><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20 31c0-10 5-18 15-18s16 8 16 18c0 9-6 15-16 15s-15-6-15-15Z\"/><path d=\"M35.5 14c-.5 8-.5 22 .5 32\"/><path d=\"M23 18C18 15 15 12 11 7M48 18c5-4 7-8 9-13\"/><path d=\"M20 29 7 24M20 35 6 36M23 43l-10 6M51 29l13-5M52 35l13 2M49 43l10 6\"/><path d=\"M28 24q3-2 6 0M39 24q3-2 6 0\"/><path d=\"M32 36q4 3 8 0\"/><path d=\"M58 8l3 6M61 6l-4 8\"/></g><path d=\"M7 48c16 3 37 3 54-2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.15\" opacity=\".5\"/></svg>";
    noteHeadEl.appendChild(noteSketchEl);

    objectiveEl = document.createElement('div');
    objectiveEl.className = 'bug-objective';
    objectiveEl.textContent = i18n().t('bugs.journal.controls', 'Click: swat · ESC: exit');

    // Нативная кнопка выхода — работает с Enter/Space и доступна с клавиатуры.
    exitEl = document.createElement('button');
    exitEl.type = 'button';
    exitEl.className = 'bug-exit';
    exitEl.setAttribute('aria-label', i18n().t('bugs.exitLabel', 'Exit game'));
    exitEl.textContent = i18n().t('bugs.exit', 'Exit');
    exitEl.addEventListener('click', onExitClick);

    againEl = document.createElement('button');
    againEl.type = 'button';
    againEl.className = 'bug-again';
    againEl.textContent = i18n().t('bugs.journal.again', 'Play again');
    againEl.addEventListener('click', function () {
      if (state().completed) startReplay();
    });

    hudRowEl = document.createElement('div');
    hudRowEl.className = 'bug-hud-row';
    timerEl = document.createElement('div');
    timerEl.className = 'bug-timer';
    timerEl.setAttribute('data-label', i18n().t('bugs.journal.time', 'TIME'));
    timerEl.textContent = window.BUGS.formatTime(0);
    counterEl = document.createElement('div');
    counterEl.className = 'bug-counter';
    counterEl.setAttribute('aria-live', 'polite');
    counterEl.setAttribute('data-label', i18n().t('bugs.journal.caught', 'CAPTURED'));
    counterEl.textContent = '0/10';
    hudRowEl.appendChild(timerEl);
    hudRowEl.appendChild(counterEl);

    // Журнал: строки-чекбоксы. До поимки имя скрыто, после — появляется с цветной точкой.
    var noteLogWrapEl = document.createElement('div');
    noteLogWrapEl.className = 'bug-note-logwrap';
    var noteLogLabelEl = document.createElement('div');
    noteLogLabelEl.className = 'bug-note-loglabel';
    noteLogLabelEl.textContent = i18n().t('bugs.journal.log', 'CAPTURED');
    var noteLogEl = document.createElement('ol');
    noteLogEl.className = 'bug-note-log';
    noteLogEl.setAttribute('aria-label', i18n().t('bugs.journal.log', 'CAPTURED'));
    noteRows = [];
    var noteBugList = window.BUGS.config.bugs;
    for (var nri = 0; nri < noteBugList.length; nri++) {
      var ne = noteBugList[nri];
      var nr = document.createElement('li');
      nr.className = 'bug-note-line';
      nr.style.setProperty('--note-color', ne.color);
      nr.dataset.bug = ne.id;
      nr.setAttribute('aria-label', i18n().t('bugs.journal.uncaught', 'Not caught') + ': ' + i18n().name(ne));
      nr.title = i18n().name(ne) + ': ' + i18n().toast(ne);
      var nrCheck = document.createElement('span');
      nrCheck.className = 'bug-note-check';
      nrCheck.setAttribute('aria-hidden', 'true');
      var nrIdx = document.createElement('span');
      nrIdx.className = 'bug-note-idx';
      nrIdx.textContent = (nri + 1 < 10 ? '0' : '') + (nri + 1);
      var nrDot = document.createElement('span');
      nrDot.className = 'bug-note-dot';
      nrDot.setAttribute('aria-hidden', 'true');
      var nrName = document.createElement('span');
      nrName.className = 'bug-note-name';
      nrName.textContent = i18n().name(ne);
      nr.appendChild(nrCheck);
      nr.appendChild(nrIdx);
      nr.appendChild(nrDot);
      nr.appendChild(nrName);
      noteLogEl.appendChild(nr);
      noteRows.push({ id: ne.id, el: nr, nameEl: nrName, entry: ne, on: false });
    }
    noteLogWrapEl.appendChild(noteLogLabelEl);
    noteLogWrapEl.appendChild(noteLogEl);

    // v38: подробный итог. Показывается только после 10/10: заголовок окончания
    // и разбивка по серьёзности — те данные, которые раньше были в попапе.
    var finaleSummaryEl = document.createElement('div');
    finaleSummaryEl.className = 'bug-finale-summary';
    finaleSummaryEl.setAttribute('role', 'status');
    var finaleTitleEl = document.createElement('div');
    finaleTitleEl.className = 'bug-finale-title';
    finaleTitleEl.textContent = i18n().t('bugs.journal.finished', 'Hunt complete');
    var finaleBreakdownEl = document.createElement('div');
    finaleBreakdownEl.className = 'bug-finale-breakdown';
    var severityCounts = { critical: 0, major: 0, minor: 0, cosmetic: 0 };
    for (var sci = 0; sci < noteBugList.length; sci++) {
      var sev = noteBugList[sci].severity;
      if (severityCounts[sev] !== undefined) severityCounts[sev] += 1;
    }
    var breakdownText = i18n().t('bugs.popup.breakdown', '{critical} critical · {major} major · {minor} minor · {cosmetic} cosmetic')
      .replace('{critical}', severityCounts.critical)
      .replace('{major}', severityCounts.major)
      .replace('{minor}', severityCounts.minor)
      .replace('{cosmetic}', severityCounts.cosmetic);
    var breakdownParts = breakdownText.split('·');
    for (var bpi = 0; bpi < breakdownParts.length; bpi++) {
      var bpart = document.createElement('span');
      bpart.textContent = breakdownParts[bpi].trim();
      finaleBreakdownEl.appendChild(bpart);
    }
    finaleSummaryEl.appendChild(finaleTitleEl);

    // v46: итоговая таблица времени. Базовое время — resultTimeMs; штраф и число
    // ошибочных попаданий — в state().runtime (живут при паузе и открытом блокноте).
    finaleTimesEl = document.createElement('div');
    finaleTimesEl.className = 'bug-finale-times';
    var timeDefs = [
      ['base', 'bugs.finale.base', 'Completion time'],
      ['wrong', 'bugs.finale.wrong', 'Wrong hits'],
      ['penalty', 'bugs.finale.penalty', 'Penalty time'],
      ['total', 'bugs.finale.total', 'Final time']
    ];
    for (var tdi = 0; tdi < timeDefs.length; tdi++) {
      var tRow = document.createElement('div');
      tRow.className = 'bug-finale-time' + (timeDefs[tdi][0] === 'total' ? ' is-total' : '');
      var tLab = document.createElement('span');
      tLab.className = 'bug-finale-time-label';
      tLab.textContent = i18n().t(timeDefs[tdi][1], timeDefs[tdi][2]) + ':';
      var tVal = document.createElement('b');
      tVal.className = 'bug-finale-time-val';
      tVal.setAttribute('data-time', timeDefs[tdi][0]);
      tVal.textContent = '0';
      tRow.appendChild(tLab);
      tRow.appendChild(tVal);
      finaleTimesEl.appendChild(tRow);
    }
    finaleSummaryEl.appendChild(finaleTimesEl);
    finaleSummaryEl.appendChild(finaleBreakdownEl);

    var helpEl = document.createElement('div');
    helpEl.className = 'bug-note-help';
    var helpTitleEl = document.createElement('div');
    helpTitleEl.className = 'bug-note-help-title';
    helpTitleEl.textContent = i18n().t('bugs.journal.help', 'How to play');
    var helpTextEl = document.createElement('div');
    helpTextEl.className = 'bug-note-help-text';
    helpTextEl.textContent = i18n().t('bugs.journal.helpText', '');
    helpEl.appendChild(helpTitleEl);
    helpEl.appendChild(helpTextEl);

    var noteBodyEl = document.createElement('div');
    noteBodyEl.className = 'bug-note-body';
    noteBodyEl.appendChild(objectiveEl);
    noteBodyEl.appendChild(hudRowEl);
    noteBodyEl.appendChild(finaleSummaryEl);
    noteBodyEl.appendChild(noteLogWrapEl);
    noteBodyEl.appendChild(helpEl);
    var noteActionsEl = document.createElement('div');
    noteActionsEl.className = 'bug-note-actions';
    noteActionsEl.appendChild(againEl);
    noteActionsEl.appendChild(exitEl);
    hudEl.appendChild(noteHeadEl);
    hudEl.appendChild(noteBodyEl);
    hudEl.appendChild(noteActionsEl);

    // v49: экран интро. Тот же блокнот по центру (is-complete/bugs-complete),
    // но вместо HUD и итогов — только текст и кнопка «[ НАЧАТЬ ОХОТУ ]».
    introEl = document.createElement('div');
    introEl.className = 'bug-intro';
    introEl.setAttribute('role', 'dialog');
    introEl.setAttribute('aria-modal', 'true');
    introEl.setAttribute('aria-labelledby', 'bug-intro-title');

    var introTitleEl = document.createElement('h2');
    introTitleEl.id = 'bug-intro-title';
    introTitleEl.className = 'bug-intro-title';
    introTitleEl.textContent = i18n().t('bugs.intro.title', 'THESE BUGS AGAIN!');

    var introLeadEl = document.createElement('p');
    introLeadEl.className = 'bug-intro-p bug-intro-lead';
    introLeadEl.textContent = i18n().t('bugs.intro.lead', 'Looks like they have crawled all over the desk again. We need to tidy up before they ruin everything for good.');

    var introControlEl = document.createElement('p');
    introControlEl.className = 'bug-intro-p bug-intro-control';
    introControlEl.textContent = i18n().t('bugs.intro.control', 'LMB — swat. Every swing, even a miss, spends one of five charges.');

    var introEnergyEl = document.createElement('p');
    introEnergyEl.className = 'bug-intro-p bug-intro-energy';
    introEnergyEl.textContent = i18n().t('bugs.intro.energy', 'Recharge by holding RMB: charges build up while the button is held. Release to keep the charge gained. You cannot strike while charging.');

    var introGoalEl = document.createElement('p');
    introGoalEl.className = 'bug-intro-p bug-intro-goal';
    introGoalEl.textContent = i18n().t('bugs.intro.goal', 'Find and swat every bug.');

    var introFakesEl = document.createElement('p');
    introFakesEl.className = 'bug-intro-p bug-intro-fakes';
    introFakesEl.textContent = i18n().t('bugs.intro.fakes', 'Do not hit copies - every wrong hit adds a second.');

    introBtnEl = document.createElement('button');
    introBtnEl.type = 'button';
    introBtnEl.className = 'bug-intro-start';
    introBtnEl.textContent = i18n().t('bugs.intro.start', '[ START THE HUNT ]');
    introBtnEl.addEventListener('click', function () { beginIntroOut(); });

    introBackEl = document.createElement('button');
    introBackEl.type = 'button';
    introBackEl.className = 'bug-intro-back';
    introBackEl.textContent = i18n().t('bugs.intro.back', 'Back to the resume');
    introBackEl.addEventListener('click', function () {
      if (introLeaving) return;
      onExitClick(); // тот же выход, что ESC / «Выйти»: снять оверлей и вернуть резюме
    });

    introEl.appendChild(introTitleEl);
    introEl.appendChild(introLeadEl);
    introEl.appendChild(introControlEl);
    introEl.appendChild(introEnergyEl);
    introEl.appendChild(introGoalEl);
    introEl.appendChild(introFakesEl);
    introEl.appendChild(introBtnEl);
    introEl.appendChild(introBackEl);
    hudEl.appendChild(introEl);

    function setNoteFolded(folded) {
      hudEl.classList.toggle('is-folded', folded);
      foldBtnEl.textContent = folded ? '+' : '\u2212';
      foldBtnEl.setAttribute('aria-label', i18n().t(folded ? 'bugs.journal.unfold' : 'bugs.journal.fold', folded ? 'Unfold' : 'Fold'));
      foldBtnEl.title = i18n().t(folded ? 'bugs.journal.unfold' : 'bugs.journal.fold', folded ? 'Unfold' : 'Fold');
      foldBtnEl.setAttribute('aria-expanded', folded ? 'false' : 'true');
      if (folded) setHelpOpen(false);
      publishHudZone();
    }
    helpBtnEl.addEventListener('click', function () {
      if (hudEl.classList.contains('is-folded')) setNoteFolded(false);
      setHelpOpen(!hudEl.classList.contains('is-help-open'));
    });
    foldBtnEl.addEventListener('click', function () {
      setNoteFolded(!hudEl.classList.contains('is-folded'));
    });

    // v39: HUD и вырезанный физический блокнот — одна движущаяся группа.
    rigEl = document.createElement('div');
    rigEl.className = 'bug-notebook-rig';
    notebookArtEl = document.createElement('div');
    notebookArtEl.className = 'bug-notebook-art';
    notebookArtEl.setAttribute('aria-hidden', 'true');
    rigEl.appendChild(notebookArtEl);
    rigEl.appendChild(hudEl);
    document.body.appendChild(rigEl);
    publishHudZone();
    // v43: после подъёма/возврата блокнота (?) пересчитываем hudZone по ФАКТИЧЕСКОМУ
    // положению HUD: во время .68s transform getBoundingClientRect ещё старый.
    rigEl.addEventListener('transitionend', function (e) {
      if (e.target === rigEl && e.propertyName === 'transform') publishHudZone();
    });

    // Цель пишется на жёлтом стикере, который уже лежит на столе в фоне.
    goalEl = document.createElement('div');
    goalEl.className = 'bug-goal-note';
    goalEl.setAttribute('role', 'status');
    goalEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(goalEl);
    syncGoal();

    // v38: подложка под итогом. Стоит после стикера (значит, выше него),
    // но ниже HUD z-index 3001: размывает фон, сам блокнот остаётся резким.
    finaleVeilEl = document.createElement('div');
    finaleVeilEl.className = 'bug-finale-veil';
    finaleVeilEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(finaleVeilEl);
    window.addEventListener('resize', publishHudZone);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(publishHudZone);

    // прицел + мухобойка (визуал курсора)
    aimEl = document.createElement('div');
    aimEl.className = 'bug-aim';
    aimEl.innerHTML =
      '<svg width="28" height="28" viewBox="0 0 28 28">' +
        '<circle cx="14" cy="14" r="9" fill="none" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="14" y1="2" x2="14" y2="6" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="14" y1="22" x2="14" y2="26" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="2" y1="14" x2="6" y2="14" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="22" y1="14" x2="26" y2="14" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<circle cx="14" cy="14" r="1.5" fill="#fbbf24"/>' +
      '</svg>';
    document.body.appendChild(aimEl);

    swatterEl = document.createElement('div');
    swatterEl.className = 'bug-swatter';
    swatterEl.setAttribute('role', 'img');
    // v67: электрическая мухобойка с полупрозрачной решёткой и LED на рукояти.
    // Отдельного плавающего индикатора больше нет: заряды показывают 5 LED.
    swatterEl.innerHTML = SWATTER_SVG;
    document.body.appendChild(swatterEl);
    ledEls = Array.prototype.slice.call(swatterEl.querySelectorAll('.bug-led'));
    emptyHintEl = document.createElement('div');
    emptyHintEl.className = 'bug-empty-hint';
    emptyHintEl.setAttribute('role', 'status');
    emptyHintEl.setAttribute('aria-live', 'polite');
    emptyHintEl.setAttribute('aria-hidden', 'true');
    emptyHintEl.textContent = i18n().t('bugs.energy.emptyHint', 'Hold RMB to recharge');
    document.body.appendChild(emptyHintEl);
    emptyHintArmed = true;
    emptyHintTf = '';
    syncChargeUI();

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mouseleave', onWindowBlur); // курсор ушёл за окно при зажатой ПКМ
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('contextmenu', onContextMenu);

    var start = state().startTime || performance.now();
    timerInterval = setInterval(function () {
      if (!timerEl || state().paused || state().intro) return;
      timerEl.textContent = window.BUGS.formatTime(performance.now() - (state().startTime || start));
    }, 200);

    return layer;
  }

  /* ---------- спавн ---------- */

  function spawn() {
    resetChargeState();
    bugs = [];
    halvesCaught = {};
    bossSpawned = false;
    var list = window.BUGS.config.bugs;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === 'boss') continue; // босс спавнится отдельно (§18.3)
      spawnOne(list[i], 'normal', null);
    }
    resultTimeMs = 0;
    updateCounter();
    syncGoal();
  }

  function spawnOne(entry, role, parent, pos) {
    var p = pos || randomPosAway();
    // «Тихоня» (tiny, обычная роль) спавнится в зоне карточки сайта
    if (entry.id === 'tiny' && role === 'normal') {
      var z = window.BUGS.behaviors.textZone();
      if (z) {
        p.x = Math.max(z.left, Math.min(z.right, p.x));
        p.y = Math.max(z.top, Math.min(z.bottom, p.y));
        // после зажима в зону точка могла попасть в недоступный карман — переподбираем
        var tz = 0, q = null;
        while (obstacleBlocked(p) && tz++ < 80) {
          q = randomPosAway();
          p.x = Math.max(z.left, Math.min(z.right, q.x));
          p.y = Math.max(z.top, Math.min(z.bottom, q.y));
        }
      }
    }
    // Явная точка (половинки после split) тоже должна быть свободна и в связной зоне.
    if (pos && obstacleBlocked(p)) p = randomPosAway();
    var el = document.createElement('div');
    el.className = 'bug bug-shape-' + entry.shape;
    el.dataset.id = entry.id;
    el.dataset.role = role || 'normal';
    if (parent) el.dataset.parent = parent;
    if (entry.severity === 'critical') el.classList.add('bug-boss');
    el.style.setProperty('--bug-color', entry.color);
    // хаотичные анимации: у каждого жука свой темп и фаза (нет общего паттерна)
    el.style.setProperty('--idle-duration', (2.2 + Math.random() * 2.4).toFixed(2) + 's');
    el.style.setProperty('--idle-delay', (-Math.random() * 3).toFixed(2) + 's');
    el.style.setProperty('--leg-duration', (0.24 + Math.random() * 0.22).toFixed(2) + 's');
    el.style.setProperty('--ant-duration', (1.8 + Math.random() * 1.6).toFixed(2) + 's');
    el.style.setProperty('--blink-duration', (3 + Math.random() * 3).toFixed(2) + 's');
    el.style.setProperty('--blink-delay', (-Math.random() * 4).toFixed(2) + 's');
    el.style.setProperty('--look-duration', (4 + Math.random() * 3).toFixed(2) + 's');
    var size = BASE * entry.size;
    el.style.width = size + 'px';
    el.style.height = size + 'px';

    // объёмная модель: панцирь + глаза + усики/рога + 6 ножек
    var legsHtml = '';
    for (var li = 0; li < 6; li++) legsHtml += '<span class="bug-leg"></span>';
    el.innerHTML =
      '<div class="bug-inner">' +
        '<div class="bug-legs">' + legsHtml + '</div>' +
        '<div class="bug-body">' +
          '<div class="bug-shell"></div>' +
          '<div class="bug-eyes">' +
            '<span class="bug-eye"><span class="pupil"></span></span>' +
            '<span class="bug-eye"><span class="pupil"></span></span>' +
          '</div>' +
          '<div class="bug-antennae"><span></span><span></span></div>' +
          '<div class="bug-horns"><span></span><span></span></div>' +
        '</div>' +
      '</div>';

    layer.appendChild(el);

    var bug = {
      key: entry.id + '-' + Math.random().toString(36).slice(2, 7),
      cfg: entry,
      el: el,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      timer: entry.behavior === 'sleep' ? 3 : 0, // спящий стоит 3с до первого телепорта
      hits: 0,
      scale: 1,
      role: role || 'normal',
      parent: parent || null
    };
    el.dataset.key = bug.key;
    bugs.push(bug);
    place(bug);
    return bug;
  }

  function obstacleBlocked(p, radius) {
    // не спавним под блокнотом-HUD (и с запасом на тело/тень)
    // радиус по умолчанию следует за масштабом жуков: увеличенные жуки
    // не должны спавниться вплотную к блокноту и предметам
    var rad = radius || Math.round(BASE / 2);
    var hpad = 18 + Math.max(0, rad - 16);
    var z = window.BUGS.hudZone;
    if (z && p.x > z.left - hpad && p.x < z.right + hpad && p.y > z.top - hpad && p.y < z.bottom + hpad) return true;
    var ob = window.BUGS.obstacles;
    return !!(ob && (ob.hits(p.x, p.y, rad) || (ob.walkable && !ob.walkable(p.x, p.y, rad))));
  }

  // 25.12.2026: не просто «первая свободная точка», а лучший из кандидатов по
  // расстоянию до уже посаженных жуков — это даёт ровную стартовую раскладку без куч.
  function randomPosAway() {
    var best = null, bestMin = -1, i, p, d;
    for (i = 0; i < 96; i++) {
      p = window.BUGS.behaviors.randomPos();
      if (obstacleBlocked(p)) continue;
      d = minDistTo(p);
      if (d > bestMin) { best = p; bestMin = d; }
    }
    return best || window.BUGS.behaviors.randomPos();
  }

  function minDistTo(p) {
    var min = Infinity;
    for (var i = 0; i < bugs.length; i++) {
      var d = Math.hypot(p.x - bugs[i].x, p.y - bugs[i].y);
      if (d < min) min = d;
    }
    return min;
  }

  // Радиус для столкновений: чуть меньше полного силуэта, чтобы жук мог частично
  // спрятаться за предметом (для этого есть foreground-слой).
  function collisionRadius(bug) {
    // v58: боссу/клонам нужен полный радиус силуэта с запасом на idle-качание
    // (верх тела уходит от центра на 0.48–0.50 коробки). 0.36 оставлял четверть
    // тела под предметами; обычные жуки с ним двигались аккуратно и остаются как были.
    var share = (bug.boss || bug.role === 'clone') ? 0.50 : 0.36;
    return Math.max(8, BASE * bug.cfg.size * (bug.scale || 1) * share);
  }

  // Тёплая лампа из нового фона (координата 2048×1152). Тень жука направлена ОТ неё,
  // длина/размытие растут с расстоянием: под лампой тень короткая, в углу длиннее.
  var LAMP_IMG = { x: 1583, y: 60 };
  function updateShadow(bug) {
    var fxLow = isFxLow();
    if (fxLow) {
      var now = performance.now();
      if (bug._shadowAt && now - bug._shadowAt < 120) return;
      bug._shadowAt = now;
    }
    var lp = window.BUGS.obstacles ? window.BUGS.obstacles.project(LAMP_IMG.x, LAMP_IMG.y)
                                  : { x: window.innerWidth * .77, y: window.innerHeight * .05 };
    var dx = bug.x - lp.x, dy = bug.y - lp.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var reach = Math.min(14, 3.5 + len * 0.012);
    var sx = dx / len * reach, sy = dy / len * reach;
    var blur = Math.min(6, 2.6 + len * 0.0035);
    var lf = window.BUGS.lightmap ? window.BUGS.lightmap.factors(bug.x, bug.y) : { b: 1, s: 1 };
    var lb = lf.b, ls = lf.s;
    if (fxLow) {
      sx = Math.round(sx); sy = Math.round(sy); blur = Math.round(blur);
      lb = Math.round(lb * 20) / 20; ls = Math.round(ls * 20) / 20;
    }
    var key = sx.toFixed(1) + '|' + sy.toFixed(1) + '|' + blur.toFixed(1) + '|' + lb.toFixed(3) + '|' + ls.toFixed(3);
    if (bug._shadowKey === key) return;
    bug._shadowKey = key;
    bug.el.style.setProperty('--shadow-dx', sx.toFixed(1) + 'px');
    bug.el.style.setProperty('--shadow-dy', sy.toFixed(1) + 'px');
    bug.el.style.setProperty('--shadow-blur', blur.toFixed(1) + 'px');
    bug.el.style.setProperty('--shadow-rot', (Math.atan2(sy, sx) * 180 / Math.PI).toFixed(0) + 'deg');
    bug.el.style.setProperty('--light-b', lb.toFixed(3));
    bug.el.style.setProperty('--light-s', ls.toFixed(3));
  }

  function place(bug) {
    var size = BASE * bug.cfg.size;
    var sc = bug.scale || 1;
    var tf = 'translate(' + Math.round(bug.x) + 'px,' + Math.round(bug.y) + 'px)' +
      ' scale(' + sc + ')' +
      ' translate(' + Math.round(-size / 2) + 'px,' + Math.round(-size / 2) + 'px)';
    // пишем transform только при изменении: у спящих/медленных жуков позиция
    // округляется до пикселя и совпадает несколько кадров подряд — не трогаем DOM
    if (bug._tf !== tf) { bug._tf = tf; bug.el.style.transform = tf; }

    // боксы босса: следуют за жуком (без масштаба), ширина растёт по раундам
    if (bug.boss && bug.barsEl) positionBossBars(bug);

    // визуальные состояния с гистерезисом (чтобы анимации не дёргались от флуктуаций);
    // классы переключаем только при реальной смене состояния (без лишних мутаций)
    var speed = Math.hypot(bug.vx || 0, bug.vy || 0);
    var newMoving = bug._moving ? speed > 12 : speed > 40;
    if (bug._moving !== newMoving) { bug._moving = newMoving; bug.el.classList.toggle('is-moving', newMoving); }
    var newAirborne = bug._airborne ? speed > 100 : speed > 160;
    if (bug._airborne !== newAirborne) { bug._airborne = newAirborne; bug.el.classList.toggle('is-airborne', newAirborne); }
    // спящий: закрытые глаза + zzz, пока не бежит
    if (bug.cfg.behavior === 'sleep') {
      var sleeping = bug.state !== 'awake';
      if (bug._sleeping !== sleeping) { bug._sleeping = sleeping; bug.el.classList.toggle('is-sleeping', sleeping); }
    }
    // поворот в сторону движения (пишем --facing только при смене направления,
    // чтобы не мутировать inline-стиль на каждом кадре)
    var facing = bug.vx > 12 ? '1' : (bug.vx < -12 ? '-1' : null);
    if (facing && facing !== bug.facing) {
      bug.facing = facing;
      bug.el.style.setProperty('--facing', facing);
    }
    // шлейф ускорения (только у flee-жука) — длина зависит от скорости,
    // угол вдоль движения + смещение назад
    var trail = bug.trail || 0;          // 0..1
    var boosting = trail > 0;
    if (bug._boosting !== boosting) { bug._boosting = boosting; bug.el.classList.toggle('is-boosting', boosting); }
    if (trail > 0 && (bug.vx || bug.vy)) {
      var ang = Math.atan2(bug.vy, bug.vx);
      var spd = Math.hypot(bug.vx, bug.vy);
      bug.el.style.setProperty('--trail-rot', (ang * 180 / Math.PI).toFixed(1) + 'deg');
      bug.el.style.setProperty('--trail-len', trail.toFixed(3));
      // смещаем шлейф назад; длина и отступ пропорциональны скорости
      bug.el.style.setProperty('--trail-ox', (-bug.vx / spd * 30 * trail).toFixed(1) + 'px');
      bug.el.style.setProperty('--trail-oy', (-bug.vy / spd * 30 * trail).toFixed(1) + 'px');
    }
    updateShadow(bug);
  }

  // Мягкое расталкивание: не даём жукам слипаться в кучу уже в процессе движения.
  // Только позиция (без изменения state/mechanics), затем снова resolve + place.
  var SEP_MIN = 66 * BUG_SCALE;
  function separateBugs(dt) {
    var n = bugs.length, i, j, a, b, dx, dy, d, push, ux, uy, moved = false;
    if (n < 2) return;
    var ox = new Array(n), oy = new Array(n);
    for (i = 0; i < n; i++) { ox[i] = bugs[i].x; oy[i] = bugs[i].y; }
    var k = Math.min(1, dt * 3.5);
    for (i = 0; i < n; i++) {
      a = bugs[i];
      if (a.cfg.id === 'tiny') continue;
      for (j = i + 1; j < n; j++) {
        b = bugs[j];
        if (b.cfg.id === 'tiny') continue;
        dx = b.x - a.x; dy = b.y - a.y; d = Math.sqrt(dx * dx + dy * dy);
        // v45: босс и клоны крупные — им нужен свой радиус расталкивания,
        // иначе четыре одинаковых существа постоянно перекрывают друг друга.
        // v58: дистанция расталкивания = сумма боевых радиусов (у босса это 0.50·размер),
        // а не прежние 0.82 — иначе клоны впритык всё ещё перекрывали бы друг друга.
        var pairMin = Math.max(SEP_MIN, collisionRadius(a) + collisionRadius(b));
        if (d >= pairMin || d < 0.01) continue;
        push = (pairMin - d) * 0.5 * k; ux = dx / d; uy = dy / d;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        moved = true;
      }
    }
    if (!moved) return;
    for (i = 0; i < n; i++) {
      b = bugs[i];
      if (window.BUGS.obstacles) window.BUGS.obstacles.resolve(b, ox[i], oy[i], collisionRadius(b));
      place(b);
    }
  }

  /* ---------- тик ---------- */

  function step(dt, cursor) {
    updateAim(cursor, dt);

    var beh = window.BUGS.behaviors;
    if (beh.noteCursor) beh.noteCursor(cursor, dt);
    var i, b, fn;
    if (REDUCED) {
      // §10: жуки статичны, но босс должен проживать фазы (окна/HP) — §18.3
      for (i = 0; i < bugs.length; i++) {
        b = bugs[i];
        if (b.cfg.behavior === 'boss' && beh.boss) {
          beh.boss(b, dt, cursor);
          place(b);
        }
      }
    } else {
      for (i = 0; i < bugs.length; i++) {
        b = bugs[i];
        fn = b.split ? beh.split : beh[b.cfg.behavior]; // половинка: разлёт → scurry
        var prevX = b.x, prevY = b.y;
        if (fn) fn(b, dt, cursor);
        if (window.BUGS.obstacles) window.BUGS.obstacles.resolve(b, prevX, prevY, collisionRadius(b));
        place(b);
      }
      separateBugs(dt);
    }

    // обработка флагов босса (события, поднятые в behaviors)
    for (i = 0; i < bugs.length; i++) {
      b = bugs[i];
      if (!b.boss) continue;
      if (b.boss.repReady) { b.boss.repReady = false; finishReplication(b); }
      if (b.boss.barsDirty) { b.boss.barsDirty = false; updateBossBars(b); }
    }
  }

  /* ---------- прицел и мухобойка ---------- */

  var aimSig = '', swatSig = '';

  var chargeRingLastAt = 0, chargeRingLastVal = '';
  function updateChargeFill(force) {
    if (isFxLow() && !force) {
      var now = performance.now();
      if (now - chargeRingLastAt < 55) return;
      chargeRingLastAt = now;
    }
    var rt = state();
    var ring = (ledEls.length && rt.charging && rt.energy < CHARGE_MAX) ? ledEls[rt.energy].querySelector('.bug-led-ring') : null;
    if (chargeRingEl && chargeRingEl !== ring) {
      chargeRingEl.style.strokeDasharray = '0 ' + (2 * Math.PI * parseFloat(chargeRingEl.getAttribute('r') || '0')).toFixed(2);
      chargeRingLastVal = '';
    }
    chargeRingEl = ring;
    if (!ring) return;
    // Следующий LED набирается дугой по окружности: dasharray = доля × длина окружности.
    var C = 2 * Math.PI * parseFloat(ring.getAttribute('r') || '0');
    var frac = Math.max(0, Math.min(1, chargeT / CHARGE_SEG_MS));
    var val = (frac * C).toFixed(2) + ' ' + C.toFixed(2);
    if (chargeRingLastVal !== val || !isFxLow()) {
      chargeRingLastVal = val;
      ring.style.strokeDasharray = val;
    }
  }

  // v69: подсказка про зарядку. Ставится сбоку от мухобойки (справа, у края —
  // слева) и следует за ней, пока видима. Не перехватывает клики.
  function positionEmptyHint() {
    if (!emptyHintEl || !swatterEl || !emptyHintEl.classList.contains('is-visible')) return;
    var sr = swatterEl.getBoundingClientRect();
    var w = emptyHintEl.offsetWidth || 210, h = emptyHintEl.offsetHeight || 34;
    var vw = window.innerWidth, vh = window.innerHeight;
    var x = sr.right + 10;
    if (x + w > vw - 8) x = sr.left - w - 10;
    if (x < 8) x = Math.max(8, Math.min(vw - w - 8, sr.left + sr.width / 2 - w / 2));
    var y = sr.top + sr.height * 0.42 - h / 2;
    if (y < 8) y = 8;
    if (y + h > vh - 8) y = vh - h - 8;
    var tf = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    if (tf !== emptyHintTf) { emptyHintTf = tf; emptyHintEl.style.transform = tf; }
  }

  function showEmptyHint() {
    if (!emptyHintEl) return;
    emptyHintArmed = false;
    if (emptyHintTimer) { clearTimeout(emptyHintTimer); emptyHintTimer = 0; }
    emptyHintEl.classList.remove('is-visible');
    emptyHintEl.setAttribute('aria-hidden', 'false');
    void emptyHintEl.offsetWidth; // перезапуск анимации появления
    emptyHintEl.classList.add('is-visible');
    positionEmptyHint();
    emptyHintTimer = setTimeout(function () {
      emptyHintTimer = 0;
      if (emptyHintEl) {
        emptyHintEl.classList.remove('is-visible');
        emptyHintEl.setAttribute('aria-hidden', 'true');
      }
    }, 3800);
  }

  function hideEmptyHint() {
    if (emptyHintTimer) { clearTimeout(emptyHintTimer); emptyHintTimer = 0; }
    if (!emptyHintEl) return;
    emptyHintEl.classList.remove('is-visible');
    emptyHintEl.setAttribute('aria-hidden', 'true');
  }

  function syncChargeUI() {
    var rt = state();
    var energy = Math.max(0, Math.min(CHARGE_MAX, rt.energy == null ? CHARGE_MAX : rt.energy));
    var charging = !!rt.charging;
    if (swatterEl) {
      swatterEl.classList.toggle('is-charging', charging);
      swatterEl.classList.toggle('is-empty', !charging && energy <= 0);
      var label = i18n().t(charging ? 'bugs.energy.charging' : 'bugs.energy.label', '');
      if (label) swatterEl.setAttribute('aria-label', label.replace('{n}', String(energy)).replace('{max}', String(CHARGE_MAX)));
      for (var i = 0; i < ledEls.length; i++) {
        ledEls[i].classList.toggle('is-on', i < energy);
        ledEls[i].classList.toggle('is-charging', charging && i === energy);
      }
    }
    // Первая разрядка батареи: показываем подсказку один раз за забег.
    if (!charging && energy <= 0 && emptyHintArmed && !rt.completed && !rt.paused && !rt.intro) showEmptyHint();
    updateChargeFill(true);
  }

  // Зарядка идёт только в игровом тике: на паузе/в подсказке step не вызывается,
  // значит таймер зарядки замирает вместе с охотой и не «догоняет» после неё.
  function tickCharge(dt) {
    var rt = state();
    if (!rt.charging) return;
    if (rt.energy >= CHARGE_MAX) {
      rt.charging = false;
      chargeT = 0;
      syncChargeUI();
      return;
    }
    chargeT += (dt || 0.016) * 1000; // dt в секундах, CHARGE_SEG_MS — в миллисекундах
    if (chargeT >= CHARGE_SEG_MS) {
      while (chargeT >= CHARGE_SEG_MS && rt.energy < CHARGE_MAX) {
        chargeT -= CHARGE_SEG_MS;
        rt.energy++;
      }
      if (rt.energy >= CHARGE_MAX) {
        rt.energy = CHARGE_MAX;
        rt.charging = false;
        chargeT = 0;
      }
      syncChargeUI();
      return;
    }
    updateChargeFill();
  }

  function startCharge() {
    var rt = state();
    if (rt.completed || rt.paused || rt.intro) return;
    if (rt.charging || rt.energy >= CHARGE_MAX) return;
    rt.charging = true;
    chargeT = 0;
    if (denyTimer) { clearTimeout(denyTimer); denyTimer = 0; }
    if (swatterEl) swatterEl.classList.remove('is-denied');
    hideEmptyHint(); // игрок начал заряжать — подсказка больше не нужна
    syncChargeUI();
  }

  // v66: зарядка идёт только пока удерживают ПКМ. Отпускание останавливает
  // зарядку, но уже набранные целые заряды остаются в батарее.
  function stopCharge() {
    var rt = state();
    if (!rt.charging) return;
    rt.charging = false;
    chargeT = 0; // недобранная доля заряда сгорает; целые заряды сохранены
    syncChargeUI();
  }

  function denySwat() {
    if (!swatterEl) return;
    if (emptyHintArmed) showEmptyHint(); // подсказка и по первой попытке удара без заряда
    swatterEl.classList.remove('is-denied');
    void swatterEl.offsetWidth;
    swatterEl.classList.add('is-denied');
    if (denyTimer) clearTimeout(denyTimer);
    denyTimer = setTimeout(function () {
      denyTimer = 0;
      if (swatterEl) swatterEl.classList.remove('is-denied');
    }, 420);
  }

  function resetChargeState() {
    var rt = state();
    rt.energy = CHARGE_MAX;
    rt.energyMax = CHARGE_MAX;
    rt.charging = false;
    chargeT = 0;
    if (denyTimer) { clearTimeout(denyTimer); denyTimer = 0; }
    if (swatterEl) swatterEl.classList.remove('is-denied');
    emptyHintArmed = true; // новый забег — снова одна подсказка на первую разрядку
    hideEmptyHint();
    syncChargeUI();
  }

  function updateAim(cursor, dt) {
    if (!aimEl || !swatterEl) return;
    tickCharge(dt);

    // прицел строго под курсором (пишем, только если курсор реально сдвинулся)
    var aimT = 'translate(' + cursor.x + 'px,' + cursor.y + 'px) translate(-50%, -50%)';
    if (aimT !== aimSig) { aimSig = aimT; aimEl.style.transform = aimT; }

    // угол мухобойки: в покое +60° (под правую руку); мах — быстрый «шлепок»
    var angle = 60;
    if (swatting) {
      swatT += dt || 0.016;
      var dur = 0.2;
      if (swatT >= dur) {
        swatting = false;
        angle = 60;
      } else {
        var p = swatT / dur;
        // |cos| даёт ускорение к удару: резкий хлопок на пике и отскок
        angle = 60 * Math.abs(Math.cos(p * Math.PI));
        // удар засчитываем на пике маха (голова на прицеле)
        if (p >= 0.5 && !swatHitDone) {
          swatHitDone = true;
          hitAt(cursor.x, cursor.y);
          swatImpact(cursor.x, cursor.y);
        }
      }
    }

    // рукоять по окружности вокруг прицела (ССW на SWAT_ORBIT); при 0° голова на прицеле
    var orbRad = SWAT_ORBIT * Math.PI / 180;
    var gripX = cursor.x + Math.sin(orbRad) * SWAT_REACH;
    var gripY = cursor.y + Math.cos(orbRad) * SWAT_REACH;
    var swatTf = 'translate(' + (gripX - SWAT_PIVOT_X) + 'px,' + (gripY - SWAT_PIVOT_Y) + 'px) rotate(' + (angle - SWAT_ORBIT) + 'deg)';
    if (swatTf !== swatSig) { swatSig = swatTf; swatterEl.style.transform = swatTf; }
    positionEmptyHint(); // подсказка едет рядом с мухобойкой
  }

  function swat() {
    var rt = state();
    if (rt.charging || rt.energy <= 0) return; // нет заряда или идёт зарядка — маха нет
    rt.energy--;
    swatting = true;
    swatT = 0;
    swatHitDone = false;
    syncChargeUI();
  }

  function hitAt(x, y) {
    // попадание: прямой хит или aim assist (прощение промаха на ~18px)
    var bug = nearestBug(x, y);
    if (!bug) return;
    handleCatch(bug);
  }

  // ближайший жук в радиусе «хитбокс + aim assist»
  function nearestBug(x, y) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < bugs.length; i++) {
      var b = bugs[i];
      if (b.el && b.el.style.pointerEvents === 'none') continue; // невидимый (blink)
      var d = Math.hypot(x - b.x, y - b.y);
      var r = hitRadius(b) + AIM_ASSIST;
      if (d <= r && d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  function hitRadius(b) {
    if (b.boss) return BOSS_HIT_RADII[Math.min((b.boss.round || 1) - 1, 2)] || BOSS_HIT_RADII[0];
    return (BASE * b.cfg.size + 16 * BUG_SCALE) / 2; // элемент + inset 9.6px с каждой стороны
  }

  function swatImpact(x, y) {
    var fxLow = isFxLow();
    // ударная волна в точке шлепка
    var ring = document.createElement('div');
    ring.className = 'bug-impact';
    if (fxLow) {
      ring.style.setProperty('--ix', Math.round(x) + 'px');
      ring.style.setProperty('--iy', Math.round(y) + 'px');
    } else {
      ring.style.left = x + 'px';
      ring.style.top = y + 'px';
    }
    document.body.appendChild(ring);
    setTimeout(function () { ring.remove(); }, 360);

    // v67: тонкие молнии-разряды расходятся от точки удара (без замкнутого
    // кольца-«зубьев»). В reduced-motion не создаём; в lite оставляем одну волну.
    if (!REDUCED) {
      if (fxLow) {
        var lshock = document.createElement('div');
        lshock.className = 'bug-shock bug-shock--lite';
        lshock.style.setProperty('--sx', Math.round(x) + 'px');
        lshock.style.setProperty('--sy', Math.round(y) + 'px');
        var lbolts = electricBolts((++shockSeq) * 2654435761, 7, 5.5, 27, 3);
        var lpaths = '';
        for (var lb = 0; lb < lbolts.length; lb++) lpaths += '<path d="' + lbolts[lb] + '"/>';
        lshock.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + lpaths + '</svg>';
        document.body.appendChild(lshock);
        setTimeout(function () { lshock.remove(); }, 340);
        return;
      }
      var waves = isLite() ? 1 : 2;
      for (var w = 0; w < waves; w++) {
        var isB = w === 1;
        var shock = document.createElement('div');
        shock.className = 'bug-shock ' + (w === 0 ? 'bug-shock--a' : 'bug-shock--b');
        shock.style.left = x + 'px';
        shock.style.top = y + 'px';
        var bolts = electricBolts((++shockSeq) * 2654435761, isB ? 4 : 6, 5.5, isB ? 23 : 29, isB ? 2.3 : 3);
        var paths = '';
        for (var b = 0; b < bolts.length; b++) paths += '<path pathLength="1" d="' + bolts[b] + '"/>';
        shock.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + paths + '</svg>';
        document.body.appendChild(shock);
        (function (node, delay) {
          setTimeout(function () { node.remove(); }, delay);
        })(shock, w === 0 ? 480 : 560);
      }
    }
  }

  // v67: генератор тонких молний для SVG 64×64. Каждая — незамкнутая ломаная
  // от центра удара наружу; часть лучей даёт короткие ответвления. LCG с seed
  // делает каждый удар немного другим, но воспроизводимым.
  var shockSeq = 0;
  function electricBolts(seed, count, r0, r1, jitter) {
    var s = (seed >>> 0) || 1;
    function rnd() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    }
    var out = [];
    for (var bi = 0; bi < count; bi++) {
      var a = (bi / count) * Math.PI * 2 + (rnd() * 0.9 - 0.45);
      var endR = r1 * (0.72 + rnd() * 0.28);
      var startR = r0 + rnd() * 2.5;
      var steps = 5 + Math.floor(rnd() * 2);
      var pts = [];
      var ux = Math.cos(a), uy = Math.sin(a);
      for (var i = 0; i <= steps; i++) {
        var t = i / steps;
        var rr = startR + (endR - startR) * t;
        // боковое смещение: пик в середине, на концах ломаной — ноль
        var amp = jitter * (0.25 + 0.75 * Math.sin(t * Math.PI));
        var side = (i === 0 || i === steps) ? 0 : (rnd() * 2 - 1) * amp;
        pts.push([32 + ux * rr - uy * side, 32 + uy * rr + ux * side]);
      }
      out.push('M' + pts.map(function (p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join('L'));
      if (rnd() < 0.7 && steps >= 5) {
        var from = pts[2 + Math.floor(rnd() * (steps - 3))];
        var dir = a + (rnd() < 0.5 ? -1 : 1) * (0.55 + rnd() * 0.35);
        var blen = 5 + rnd() * 5;
        var segs = 2 + Math.floor(rnd() * 2);
        var branch = [];
        for (var k = 1; k <= segs; k++) {
          var kt = k / segs;
          var len = blen * kt;
          var off = (rnd() * 2 - 1) * jitter * 0.55 * Math.sin(kt * Math.PI);
          branch.push((from[0] + Math.cos(dir) * len - Math.sin(dir) * off).toFixed(2) + ' ' + (from[1] + Math.sin(dir) * len + Math.cos(dir) * off).toFixed(2));
        }
        out.push('M' + from[0].toFixed(2) + ' ' + from[1].toFixed(2) + 'L' + branch.join('L'));
      }
    }
    return out;
  }

  function onMouseDown(e) {
    var rt = state();
    if (rt.completed || rt.paused || rt.intro) return; // итог/подсказка/интро: только их кнопки
    // v43: клики по самому HUD (?, −, «Выйти», «Ещё раз») не должны бить мухобойкой
    if (e.target && e.target.closest && e.target.closest('.bug-hud-bottom')) return;
    if (e.button === 2) { startCharge(); return; } // ПКМ: запуск зарядки, пока кнопка удерживается
    if (e.button !== 0) return;
    if (rt.charging) return; // пока заряжается, бить нельзя
    if (rt.energy <= 0) { denySwat(); return; } // пустая батарея: сухой клик
    swat(); // удар по ЛКМ
  }

  function onContextMenu(e) {
    e.preventDefault(); // не показывать контекстное меню
  }

  function onMouseUp(e) {
    if (e.button !== 2) return; // отпустили ПКМ — зарядка прекращается, заряды остаются
    stopCharge();
  }

  function onWindowBlur() {
    stopCharge(); // если фокус ушёл при зажатой ПКМ, не продолжаем зарядку в фоне
  }

  function onExitClick() {
    if (!exitEl || exitEl.classList.contains('is-pressed')) return;
    // вдавить кнопку и выйти через 150–200 мс после клика (§18.1).
    // Удар мухобойкой + волна уже сыграны document-обработчиком mousedown,
    // hitAt(cursor) на кнопке жуков не находит (она не .bug) — ловля не срабатывает.
    exitEl.classList.add('is-pressed');
    setTimeout(function () {
      if (onExit) onExit();
    }, 170);
  }

  /* ---------- ловля ---------- */

  function findBug(key) {
    for (var i = 0; i < bugs.length; i++) if (bugs[i].key === key) return bugs[i];
    return null;
  }

  function handleCatch(bug) {
    var c = bug.cfg;

    // v45: клон настоящего босса. Один удар — рассыпается; HP босса и счёт не меняются.
    if (c.behavior === 'bossClone') { killBossClone(bug); return; }

    // duplicate (split): дрожит, затем раздваивается на месте — две половинки
    // разлетаются в противоположные стороны (до разлёта неуязвимы).
    if (c.behavior === 'split') {
      if (bug.splitting) return; // уже раздваивается — повторный клик игнорируем
      splitBug(bug);
      return;
    }

    // decoy: инкремент + спавн двух приманок (extra, вне счётчика)
    if (c.behavior === 'decoy') {
      particlesAt(bug.x, bug.y, c.color);
      resolve(c.id);
      removeBug(bug);
      spawnOne(window.BUGS.config.spawned.extra, 'extra', c.id);
      spawnOne(window.BUGS.config.spawned.extra, 'extra', c.id);
      return;
    }

    // босс: Replication Protocol (v45) — три волны, клонирование
    if (c.behavior === 'boss') {
      var B = bug.boss;
      if (!B) return;
      if (B.phase === 'replicating') return; // идёт деление: в это окно не уязвим
      if (B.phase !== 'vulnerable') { bossArmorHit(bug); return; }
      B.failStreak = 0; // успешный удар сбрасывает серию провалов
      var hadClones = bossClones().length > 0;
      if (hadClones) clearBossClones(); // попал в настоящего — клоны исчезают
      B.hp++;
      updateBossBars(bug);
      if (B.hp >= 3) {
        completeRound(bug);
      } else {
        // v48: клоны волны 3 появляются сразу после роста/сброса HP, а не на
        // втором попадании. Повторно деление не запускается (repDone = true).
        if (hadClones) window.BUGS.behaviors.bossStartWindow(bug); // окно уязвимости возвращается
        flash(bug);
        place(bug);
      }
      return;
    }

    // половинка duplicate
    if (bug.role === 'half') {
      if (bug.split && bug.split.phase === 'driving') return; // неуязвима в разлёте
      removeBug(bug);
      var n = (halvesCaught[bug.parent] || 0) + 1;
      halvesCaught[bug.parent] = n;
      if (n >= 2) resolve(bug.parent);
      return;
    }

    // приманка decoy (extra) — вне счётчика
    if (bug.role === 'extra') {
      particlesAt(bug.x, bug.y, c.color);
      removeBug(bug);
      return;
    }

    // обычный жук
    particlesAt(bug.x, bug.y, c.color);
    resolve(c.id);
    removeBug(bug);
  }

  // duplicate: дрожь исходного жука → появление двух половинок на его месте →
  // разлёт в противоположные стороны (половинки неуязвимы, пока летят).
  function splitBug(bug) {
    var c = bug.cfg;
    bug.splitting = true;
    halvesCaught[c.id] = 0;
    var sx = bug.x, sy = bug.y;
    var angle = Math.random() * Math.PI * 2; // ось разлёта

    if (bug.el) {
      bug.el.style.pointerEvents = 'none';
      bug.el.classList.add('is-splitting');
    }

    gameTimeout(function () {
      if (!layer) return;
      removeBug(bug);
      spawnSplitHalf(sx, sy, angle, c.id);           // первая половинка
      spawnSplitHalf(sx, sy, angle + Math.PI, c.id); // вторая — в противоположную сторону
    }, SPLIT_SHAKE);
  }

  function spawnSplitHalf(x, y, angle, parentId) {
    var px = x, py = y;
    if (REDUCED) { px = x + Math.cos(angle) * 16; py = y + Math.sin(angle) * 16; }
    var h = spawnOne(window.BUGS.config.spawned.half, 'half', parentId, { x: px, y: py });
    if (REDUCED) {
      // reduced-motion: без разлёта — сразу обычная (ловимая) половинка
      h.split = { phase: 'free', t: 0, angle: angle };
      h.el.style.pointerEvents = 'auto';
    } else {
      h.split = { phase: 'driving', t: 0, angle: angle };
      h.el.style.pointerEvents = 'none';
      h.el.classList.add('is-split-half');
    }
    place(h);
    return h;
  }

  function resolve(id) {
    if (state().caught.has(id)) return; // идемпотентно (§15)
    state().caught.add(id);
    updateCounter();
    if (state().caught.size === 9 && !bossSpawned) spawnBoss();
    if (state().caught.size === 10 && onComplete) onComplete();
  }

  function removeBug(bug) {
    var i = bugs.indexOf(bug);
    if (i >= 0) bugs.splice(i, 1);
    if (bug.el) bug.el.remove();
    if (bug.barsEl) { bug.barsEl.remove(); bug.barsEl = null; }
  }

  function flash(bug) {
    if (!bug.el) return;
    bug.el.classList.remove('bug-flash');
    // force reflow to restart animation
    void bug.el.offsetWidth;
    bug.el.classList.add('bug-flash');
  }

  /* ---------- босс (§18.3) ---------- */

  // убрать оставшихся «пустышек» (приманки extra, половинки half) перед боем
  function clearBugs() {
    for (var i = bugs.length - 1; i >= 0; i--) {
      var b = bugs[i];
      particlesAt(b.x, b.y, b.cfg.color);
      if (b.el) b.el.remove();
    }
    bugs = [];
  }

  function spawnBoss() {
    bossSpawned = true;
    if (window.BUGS.behaviors.bossResetTrail) window.BUGS.behaviors.bossResetTrail();
    var c = cfgById('boss');

    shake(200);
    flashScreen();
    if (objectiveEl) objectiveEl.textContent = i18n().t('bugs.oneLeft', 'One left');
    syncGoal();

    clearBugs(); // бой один на один — убираем оставшихся пустышек
    var bug = spawnOne(c, 'normal', null);
    var corner = window.BUGS.behaviors.bossCorner(); // направление входа
    var sx = (corner.x < window.innerWidth / 2) ? -50 : window.innerWidth + 50;
    var sy = (corner.y < window.innerHeight / 2) ? -50 : window.innerHeight + 50;
    // цель — центр игровой зоны (с небольшим разбросом), чтобы бой шёл ближе к центру
    var tx = window.innerWidth / 2 + (Math.random() * 2 - 1) * window.innerWidth * 0.10;
    var ty = window.innerHeight / 2 + (Math.random() * 2 - 1) * window.innerHeight * 0.10;

    bug.boss = {
      round: 1,
      hp: 0,
      phase: 'spawning',
      spawnTimer: 0.7,
      windowTimer: 0,
      failStreak: 0,
      repDone: false,
      targetX: tx,
      targetY: ty,
      startX: sx,
      startY: sy
    };
    bug.scale = BOSS_SIZES[0] / BOSS_BASE; // раунд 1 (1.0 относительно config size 1.4)
    bug.x = sx;
    bug.y = sy;

    buildBossBars(bug);
    bug.el.classList.add('is-spawning');
    place(bug);
    syncGoal(); // уже с bug.boss: показываем «Волна 1 · Original»
  }

  var BOSS_BAR_W = [84, 112, 140]; // ширина бара по раундам — сегменты длиннее = жук «сильнее»

  // позиция и ширина боксов босса (отдельно от жука — без наследования scale)
  function positionBossBars(bug) {
    if (!bug.barsEl || !bug.boss) return;
    var size = BASE * bug.cfg.size;   // 42
    var sc = bug.scale || 1;
    var halfH = size * sc / 2;        // визуальная полувысота жука
    var barW = BOSS_BAR_W[Math.min(bug.boss.round - 1, 2)];
    var barH = 20;                    // высота двух баров + зазор
    var x = bug.x - barW / 2;
    var y = bug.y - halfH - barH - 8; // над головой
    var edge = 8;
    if (x < edge) x = edge;
    else if (x + barW > window.innerWidth - edge) x = window.innerWidth - edge - barW;
    var bw = barW + 'px';
    if (bug._barsW !== bw) { bug._barsW = bw; bug.barsEl.style.width = bw; }
    var btf = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    if (bug._barsTf !== btf) { bug._barsTf = btf; bug.barsEl.style.transform = btf; }
  }

  function buildBossBars(bug) {
    var barsEl = document.createElement('div');
    barsEl.className = 'bug-boss-bars';

    var hp = document.createElement('div');
    hp.className = 'bug-boss-hp';
    hp.setAttribute('role', 'img');
    hp.setAttribute('aria-label', i18n().t('bugs.bossHp', 'Boss health'));
    for (var i = 0; i < 3; i++) { var s1 = document.createElement('span'); s1.className = 'seg'; hp.appendChild(s1); }

    var rounds = document.createElement('div');
    rounds.className = 'bug-boss-rounds';
    rounds.setAttribute('role', 'img');
    rounds.setAttribute('aria-label', i18n().t('bugs.bossRounds', 'Rounds'));
    for (var j = 0; j < 3; j++) { var s2 = document.createElement('span'); s2.className = 'sec'; rounds.appendChild(s2); }

    barsEl.appendChild(hp);
    barsEl.appendChild(rounds);
    document.body.appendChild(barsEl); // отдельно от жука — не наследует его scale

    // контузия: кружащийся ореол (звёздочки) над головой — на жуке
    var dizzy = document.createElement('div');
    dizzy.className = 'bug-dizzy';
    dizzy.setAttribute('aria-hidden', 'true');
    for (var d = 0; d < 3; d++) { var st = document.createElement('span'); st.className = 'star'; dizzy.appendChild(st); }
    bug.el.appendChild(dizzy);

    // лечение: волны, сходящиеся к жуку — на жуке
    var waves = document.createElement('div');
    waves.className = 'bug-heal-waves';
    waves.setAttribute('aria-hidden', 'true');
    for (var w = 0; w < 3; w++) { var ring = document.createElement('span'); ring.className = 'ring'; waves.appendChild(ring); }
    bug.el.appendChild(waves);

    bug.barsEl = barsEl;
    bug.hpEl = hp;
    bug.roundsEl = rounds;
    updateBossBars(bug);
  }

  function updateBossBars(bug) {
    if (!bug.boss || !bug.hpEl || !bug.roundsEl) return;
    // HP: заполнено = оставшиеся жизни (3 − hp)
    var hp = bug.hpEl.children;
    var filledHp = 3 - bug.boss.hp;
    for (var i = 0; i < hp.length; i++) hp[i].classList.toggle('empty', i >= filledHp);
    // раунды: заполнено = оставшиеся (как HP) — убираем по одному за пройденный раунд
    var r = bug.roundsEl.children;
    var filledRounds = 3 - (bug.boss.round - 1);
    for (var j = 0; j < r.length; j++) r[j].classList.toggle('empty', j >= filledRounds);
  }

  // ---------- v45: Replication Protocol ----------
  // Волна 1 Original — один босс, 3 HP.
  // Волна 2 Replication — после 3-го попадания деление: 2 клона (всего 3 существа).
  // Волна 3 — сразу после роста: 3 клона (всего 4 существа), HP 3.
  // Клон гибнет от одного удара и не трогает HP босса. Попадание в настоящего
  // сразу убирает всех клонов и возвращает стандартное окно уязвимости.
  var REPL_TIME = 0.95;

  function bossMain() {
    for (var i = 0; i < bugs.length; i++) if (bugs[i].boss) return bugs[i];
    return null;
  }

  function bossClones() {
    var out = [];
    for (var i = 0; i < bugs.length; i++) if (bugs[i].role === 'clone') out.push(bugs[i]);
    return out;
  }

  function cloneSpot(boss, idx, total) {
    var bx = boss.x, by = boss.y;
    var brad = collisionRadius(boss);
    var base = Math.random() * Math.PI * 2;
    for (var t = 0; t < 60; t++) {
      var ang = base + idx * Math.PI * 2 / total + ((t % 9) - 4) * 0.16;
      var rad = 88 + (t % 6) * 22 + Math.random() * 12;
      var x = bx + Math.cos(ang) * rad;
      var y = by + Math.sin(ang) * rad;
      var edge = Math.max(28, brad + 2);
      if (x < edge || y < edge || x > window.innerWidth - edge || y > window.innerHeight - edge) continue;
      var p = { x: x, y: y };
      if (obstacleBlocked(p, brad)) continue;
      var near = 1e9;
      for (var k = 0; k < bugs.length; k++) {
        var dd = Math.hypot(bugs[k].x - x, bugs[k].y - y);
        if (dd < near) near = dd;
      }
      if (near < Math.max(72, brad * 2.05)) continue;
      return p;
    }
    var nav = window.BUGS.nav;
    var q = nav && nav.randomPoint(bx, by, 80, 220, null, brad);
    if (q) return q;
    return randomPosAway();
  }

  function spawnBossClone(boss, idx, total) {
    var c = window.BUGS.config.spawned.clone;
    var b = spawnOne(c, 'clone', null, cloneSpot(boss, idx, total));
    b.scale = boss.scale;
    b.cloneWave = boss.boss.round;
    b.el.classList.add('is-boss-clone');
    // Признак для внимательных: анимация панциря клона повторяет босса
    // с маленьким запозданием (те же duration/delay, сдвинутые на 0.14–0.22 с).
    var bd = parseFloat(boss.el.style.getPropertyValue('--idle-delay')) || 0;
    var bdur = parseFloat(boss.el.style.getPropertyValue('--idle-duration')) || 3;
    b.el.style.setProperty('--idle-duration', bdur.toFixed(2) + 's');
    b.el.style.setProperty('--idle-delay', (bd + 0.14 + idx * 0.04).toFixed(2) + 's');
    place(b);
    return b;
  }

  function startReplication(bug, count) {
    var B = bug.boss;
    if (!B) return;
    B.phase = 'replicating';
    B.repTimer = REPL_TIME;
    B.repDur = REPL_TIME;
    B.repCount = count;
    B.repReady = false;
    B.repDone = true; // клонирование в этой волне больше не повторится
    B.scaleFrom = bug.scale;
    bug.vx = 0; bug.vy = 0;
    if (bug.el) {
      bug.el.classList.remove('is-vulnerable', 'is-stunned', 'is-healing', 'is-crouching', 'is-airborne');
      bug.el.classList.add('is-replicating');
    }
    if (bug.barsEl) bug.barsEl.classList.add('is-masked');
    if (window.BUGS.behaviors.bossResetTrail) window.BUGS.behaviors.bossResetTrail();
    shake(420);
    flashScreen();
    syncGoal();
  }

  // v47: после деления оригинал пересаживается в случайного клона, а клон
  // занимает его прежнее место. Кто где стоял до деления — больше не подсказка.
  function shuffleBossWithClone(boss) {
    var list = bossClones();
    if (!list.length) return null;
    var pick = list[Math.floor(Math.random() * list.length)];
    var bx = boss.x, by = boss.y;
    boss.x = pick.x; boss.y = pick.y;
    pick.x = bx; pick.y = by;
    boss.vx = 0; boss.vy = 0;
    pick.vx = 0; pick.vy = 0;
    place(boss);
    place(pick);
    return pick;
  }

  function finishReplication(bug) {
    var B = bug.boss;
    if (!B) return;
    B.repReady = false;
    if (bug.el) bug.el.classList.remove('is-replicating');
    var count = B.repCount || 0;
    for (var i = 0; i < count; i++) spawnBossClone(bug, i, count);
    if (count > 0) {
      shuffleBossWithClone(bug);
      // сбрасываем след старой позиции: клоны не должны бежать к прежнему месту
      if (window.BUGS.behaviors.bossResetTrail) window.BUGS.behaviors.bossResetTrail();
    }
    window.BUGS.behaviors.bossStartWindow(bug);
    updateBossBars(bug);
    flashScreen();
    syncGoal();
  }


  // v47: штраф показываем не попапом, а красной иконкой песочных часов и
  // текстом прямо в месте взрыва клона (документ получает короткий float).
  var PENALTY_HOURGLASS_SVG = '<svg class="bug-penalty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M5 22h14"/><path d="M5 2h14"/>' +
    '<path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/>' +
    '<path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/></svg>';

  function penaltyPop(x, y) {
    var pop = document.createElement('div');
    pop.className = 'bug-penalty-pop';
    pop.setAttribute('aria-hidden', 'true');
    pop.style.left = Math.round(x) + 'px';
    pop.style.top = Math.round(y) + 'px';
    pop.innerHTML = PENALTY_HOURGLASS_SVG + '<span class="bug-penalty-text"></span>';
    pop.lastChild.textContent = i18n().t('bugs.finale.penaltyToast', '+00:01.0');
    document.body.appendChild(pop);
    setTimeout(function () { if (pop.parentNode) pop.parentNode.removeChild(pop); }, 1300);
  }

  function killBossClone(bug) {
    if (!bug) return;
    // v46: ошибочное попадание по клону = +1 сек к итоговому времени.
    // Считаем строго один раз на копию: removeBug вызывается ниже синхронно,
    // а флаг penaltyCounted страхует от повторного начисления анимацией.
    if (!bug.penaltyCounted) {
      bug.penaltyCounted = true;
      var rt = state();
      rt.wrongHits = (rt.wrongHits || 0) + 1;
      rt.penaltyMs = (rt.penaltyMs || 0) + 1000;
      penaltyPop(bug.x, bug.y);
    }
    particlesAt(bug.x, bug.y, bug.cfg.color, 16, 32);
    removeBug(bug);
    if (bossClones().length) return;
    var b = bossMain();
    if (!b || !b.boss) return;
    if (b.barsEl) b.barsEl.classList.remove('is-masked');
    if (b.boss.phase === 'vulnerable') window.BUGS.behaviors.bossStartWindow(b);
    syncGoal();
  }

  function clearBossClones() {
    var list = bossClones();
    if (!list.length) return;
    for (var i = 0; i < list.length; i++) {
      particlesAt(list[i].x, list[i].y, list[i].cfg.color, 12, 28);
      removeBug(list[i]);
    }
    var b = bossMain();
    if (b && b.barsEl) b.barsEl.classList.remove('is-masked');
    syncGoal();
  }

  function bossArmorHit(bug) {
    if (!bug.el) return;
    bug.el.classList.remove('is-blocked');
    void bug.el.offsetWidth;
    bug.el.classList.add('is-blocked');
    gameTimeout(function () { if (bug.el) bug.el.classList.remove('is-blocked'); }, 300);
  }

  // завершение волны (3 попадания по настоящему боссу)
  function completeRound(bug) {
    var B = bug.boss;
    if (B.round >= 3) { explodeBoss(bug); return; }
    B.round++;
    B.hp = 0;
    B.failStreak = 0;
    B.repDone = false; // новая волна — своё (одно) клонирование
    B.scaleTo = BOSS_SIZES[B.round - 1] / BOSS_BASE;
    updateBossBars(bug);
    syncGoal();
    // v48: с каждой новой волной число клонов = её номер. Волна 2 — 2 клона,
    // волна 3 — сразу 3 клона после роста и сброса HP (раньше они ждали 2-го
    // попадания, из-за чего начало волны 3 проходило без клонов).
    startReplication(bug, B.round);
  }

  function explodeBoss(bug) {
    bug.boss.phase = 'exploding';
    bug.boss.scaleFrom = bug.scale;
    bug.boss.scaleTo = BOSS_SIZES[3] / BOSS_BASE; // 2.9×
    bug.boss.growTimer = 0.3; // плавный рост до взрыва
    if (bug.barsEl) bug.barsEl.style.opacity = '0';
    // после плавного роста — вспышка + частицы + тряска, затем попап (не одновременно)
    gameTimeout(function () {
      if (!layer) return;
      flashScreen();
      shake(300);
      particlesAt(bug.x, bug.y, bug.cfg.color, 26, 44);
      removeBug(bug);
      gameTimeout(function () {
        if (layer) resolve('boss');
      }, 620);
    }, 360); // 0.3с роста + буфер
  }

  function shake(ms) {
    if (REDUCED || isLite() || !layer) return;
    layer.classList.remove('bug-shake');
    void layer.offsetWidth;
    layer.style.setProperty('--shake-dur', ms + 'ms');
    layer.classList.add('bug-shake');
  }

  var fxFlashEl = null, fxFlashTimer = 0;
  function flashScreen() {
    if (REDUCED) return;
    if (isFxLow()) {
      if (!fxFlashEl) {
        fxFlashEl = document.createElement('div');
        fxFlashEl.className = 'bug-screenflash';
      }
      if (fxFlashTimer) clearTimeout(fxFlashTimer);
      document.body.appendChild(fxFlashEl);
      if (fxFlashEl.animate) fxFlashEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340, easing: 'ease-out' });
      fxFlashTimer = setTimeout(function () {
        fxFlashTimer = 0;
        if (fxFlashEl) fxFlashEl.remove();
      }, 350);
      return;
    }
    var f = document.createElement('div');
    f.className = 'bug-screenflash';
    document.body.appendChild(f);
    setTimeout(function () { f.remove(); }, 450);
  }

  /* ---------- счётчик ---------- */

  function syncNoteRows() {
    if (!noteRows.length) return;
    var caught = state().caught;
    for (var i = 0; i < noteRows.length; i++) {
      var nr = noteRows[i], on = caught.has(nr.id);
      if (on === nr.on) continue;
      nr.on = on;
      nr.el.classList.toggle('is-caught', on);
      nr.nameEl.textContent = i18n().name(nr.entry);
      nr.el.setAttribute('aria-label', (on ? i18n().t('bugs.journal.caught', 'Caught') : i18n().t('bugs.journal.uncaught', 'Not caught')) + ': ' + i18n().name(nr.entry));
      if (on) {
        if (isFxLow()) {
          nr.el.classList.add('is-fresh');
        } else {
          nr.el.classList.remove('is-fresh');
          void nr.el.offsetWidth;
          nr.el.classList.add('is-fresh');
        }
      } else {
        nr.el.classList.remove('is-fresh');
      }
    }
  }

  function updateCounter() {
    if (!counterEl) return;
    counterEl.textContent = state().caught.size + '/10';
    if (!isFxLow()) {
      counterEl.classList.remove('bump');
      void counterEl.offsetWidth;
      counterEl.classList.add('bump');
    }
    syncNoteRows();
  }

  /* ---------- частицы ---------- */

  // Пул переиспользуемых узлов частиц: вместо создания/удаления div на каждый
  // удар берём свободный узел из пула и возвращаем его по таймауту. Визуально
  // идентично (та же CSS-анимация bug-particle), но без выбросов на GC при
  // спаме кликов и взрыве босса.
  var particlePool = [];

  function getParticle() {
    var p;
    for (var i = 0; i < particlePool.length; i++) {
      if (!particlePool[i]._busy) {
        p = particlePool[i];
        p._busy = true;
        return p;
      }
    }
    p = document.createElement('div');
    p.className = 'bug-particle';
    particlePool.push(p);
    p._busy = true;
    return p;
  }

  function releaseParticle(node) {
    if (node.isConnected) node.remove();
    node._busy = false;
  }

  function particlesAt(x, y, color, count, spread) {
    if (REDUCED) return;
    var n = count || 8;
    // в lite меньше частиц: каждая — отдельный compositor-слой на 0.5 с
    if (isLite()) n = count ? Math.min(n, 12) : 6;
    var sp = spread || 24;
    for (var i = 0; i < n; i++) {
      var p = getParticle();
      p.style.background = color;
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      var a = Math.random() * Math.PI * 2;
      var d = sp * 0.6 + Math.random() * sp;
      p.style.setProperty('--dx', (Math.cos(a) * d) + 'px');
      p.style.setProperty('--dy', (Math.sin(a) * d) + 'px');
      if (isFxLow()) {
        p.style.animation = '';
        document.body.appendChild(p);
      } else {
        // перезапуск CSS-анимации: сброс → reflow → восстановление
        p.style.animation = 'none';
        document.body.appendChild(p);
        void p.offsetWidth;
        p.style.animation = '';
      }
      (function (node) {
        setTimeout(function () { releaseParticle(node); }, 520);
      })(p);
    }
  }

  /* ---------- жизненный цикл ---------- */

  /* ---------- v49: интро перед охотой ---------- */

  // Показываем блокнот по центру тем же ходом, что и итог (is-complete +
  // bugs-complete: подъём rig, вуаль, пустой стол). Жуков ещё нет, игровой
  // цикл не запущен, таймер стоит на 0.0s.
  function showIntro() {
    if (!hudEl || introActive) return;
    introActive = true;
    introLeaving = false;
    if (hudEl.classList.contains('is-help-open')) setHelpOpen(false);
    if (timerEl) timerEl.textContent = window.BUGS.formatTime(0);
    if (counterEl) counterEl.textContent = '0/10';
    // v51: при открытии игры блокнот уже в центре, без подъёма из угла.
    // На время установки конечного состояния глушим transition rig/veil, затем
    // снимаем подавление (свойства уже конечные, поэтому анимация не стартует).
    document.body.classList.add('bugs-intro-instant');
    hudEl.classList.add('is-complete', 'is-intro');
    document.body.classList.add('bugs-intro');
    publishHudZone();
    document.body.classList.add('bugs-complete');
    void hudEl.offsetWidth;
    document.body.classList.remove('bugs-intro-instant');
    if (introBtnEl) {
      introBtnEl.disabled = false;
      try { introBtnEl.focus({ preventScroll: true }); } catch (e) { introBtnEl.focus(); }
    }
  }

  // Кнопка «[ НАЧАТЬ ОХОТУ ]»: блокнот плавно возвращается в угол (та же
  // .bugs-replaying-механика, что и у «Ещё раз»), затем спавним жуков и стартуем.
  function finishIntroOut() {
    if (introTimer) { clearTimeout(introTimer); introTimer = null; }
    introLeaving = false;
    document.body.classList.remove('bugs-intro', 'bugs-complete', 'bugs-replaying');
    if (hudEl) hudEl.classList.remove('is-complete', 'is-intro');
    publishHudZone(); // HUD снова в углу: пересчитать гомографию листа под геймплей
    spawn();
    if (typeof onIntroStart === 'function') onIntroStart();
  }

  function beginIntroOut() {
    if (!introActive || introLeaving) return;
    introLeaving = true;
    introActive = false;
    if (introBtnEl) { introBtnEl.disabled = true; introBtnEl.blur(); }
    if (introBackEl) introBackEl.disabled = true;
    if (REDUCED) { finishIntroOut(); return; }
    document.body.classList.add('bugs-replaying');
    introTimer = setTimeout(finishIntroOut, 620);
  }

  // v40: «Ещё раз» не обрывает финальную сцену мгновенно. Сначала снимаем
  // bugs-complete-состояние transform-а через .bugs-replaying: блокнот плавно
  // едет обратно в угол, вуаль растворяется. Затем пересоздаём охоту (0/10).
  function finishReplay() {
    if (!replaying) return;
    replaying = false;
    if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
    if (typeof onRestart === 'function') onRestart();
  }

  function startReplay() {
    if (replaying || !state().completed || typeof onRestart !== 'function') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onRestart();
      return;
    }
    replaying = true;
    document.body.classList.add('bugs-replaying');
    replayTimer = setTimeout(finishReplay, 620); // CSS: transform .58s
  }

  function setOnComplete(cb) { onComplete = cb; }
  function setOnExit(cb) { onExit = cb; }
  function setOnRestart(cb) { onRestart = cb; }
  function setOnIntroStart(cb) { onIntroStart = cb; }

  // Итог ловли остаётся в оверлее: блокнот не закрываем и не показываем попап.
  function complete(ms) {
    if (!hudEl) return;
    if (hudEl.classList.contains('is-help-open')) setHelpOpen(false);
    state().completed = true;
    resultTimeMs = ms || 0;
    renderFinaleTimes();
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (timerEl) timerEl.textContent = window.BUGS.formatTime(totalTimeMs()); // v56: крупный таймер = итог со штрафами
    if (counterEl) counterEl.textContent = '10/10';
    if (objectiveEl) objectiveEl.textContent = i18n().t('bugs.journal.doneLine', 'The desk is now clean');
    hudEl.classList.add('is-complete');
    hudEl.classList.remove('is-folded', 'is-help-open');
    swatting = false;
    state().charging = false;
    chargeT = 0;
    if (swatterEl) swatterEl.classList.remove('is-charging');
    hideEmptyHint();
    syncGoal();
    // Сначала пересчитываем гомографию под выросший лист и центр группы,
    // только потом включаем transform: так стартует переход из старой точки.
    publishHudZone();
    document.body.classList.add('bugs-complete');
  }

  function destroy() {
    window.removeEventListener('resize', publishHudZone);
    window.BUGS.hudZone = null;
    document.documentElement.style.removeProperty('--bug-note-left');
    document.documentElement.style.removeProperty('--bug-note-top');
    document.documentElement.style.removeProperty('--bug-note-scale');
    document.documentElement.style.removeProperty('--bug-goal-left');
    document.documentElement.style.removeProperty('--bug-goal-top');
    document.documentElement.style.removeProperty('--bug-goal-scale');
    document.documentElement.style.removeProperty('--bug-hud-top');
    document.documentElement.style.removeProperty('--bug-hud-left');
    document.documentElement.style.removeProperty('--bug-hud-width');
    document.documentElement.style.removeProperty('--bug-note-tf');
    document.documentElement.style.removeProperty('--bug-note-art-left');
    document.documentElement.style.removeProperty('--bug-note-art-top');
    document.documentElement.style.removeProperty('--bug-note-art-width');
    document.documentElement.style.removeProperty('--bug-note-art-height');
    document.documentElement.style.removeProperty('--bug-rig-ox');
    document.documentElement.style.removeProperty('--bug-rig-oy');
    document.documentElement.style.removeProperty('--bug-rig-dx');
    document.documentElement.style.removeProperty('--bug-rig-dy');
    noteRows = [];
    if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
    replaying = false;
    if (introTimer) { clearTimeout(introTimer); introTimer = null; }
    introActive = false; introLeaving = false;
    clearGameTimers();
    state().paused = false;
    helpStartedAt = 0;
    document.body.classList.remove('bugs-active', 'bugs-complete', 'bugs-replaying', 'bugs-help', 'bugs-intro');
    if (isLite() && window.__dustResume) window.__dustResume();
    if (layer) { layer.remove(); layer = null; }
    objLayer = null;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (hudEl) { hudEl.remove(); hudEl = null; objectiveEl = null; exitEl = null; againEl = null; hudRowEl = null; counterEl = null; timerEl = null; finaleTimesEl = null; }
    introEl = null; introBtnEl = null; introBackEl = null; onIntroStart = null;
    if (goalEl) { goalEl.remove(); goalEl = null; }
    if (rigEl) { rigEl.remove(); rigEl = null; notebookArtEl = null; }
    if (finaleVeilEl) { finaleVeilEl.remove(); finaleVeilEl = null; }
    resultTimeMs = 0;
    onRestart = null;
    if (aimEl) { aimEl.remove(); aimEl = null; }
    if (swatterEl) { swatterEl.remove(); swatterEl = null; }
    hideEmptyHint();
    if (emptyHintEl) { emptyHintEl.remove(); emptyHintEl = null; }
    emptyHintArmed = true;
    emptyHintTf = '';
    if (denyTimer) { clearTimeout(denyTimer); denyTimer = 0; }
    ledEls = [];
    chargeRingEl = null;
    chargeT = 0;
    state().energy = CHARGE_MAX;
    state().energyMax = CHARGE_MAX;
    state().charging = false;
    document.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('mouseleave', onWindowBlur);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('contextmenu', onContextMenu);
    swatting = false;
    restorePageScroll();
    for (var i = 0; i < bugs.length; i++) {
      if (bugs[i].barsEl) { bugs[i].barsEl.remove(); bugs[i].barsEl = null; }
    }
    bugs = [];
    halvesCaught = {};
    bossSpawned = false;
    // освобождаем пул частиц (погасить висящие таймеры не нужно — они уберут
    // узел по _busy, но чистим сами узлы, чтобы не копить их после выхода)
    for (var j = 0; j < particlePool.length; j++) {
      if (particlePool[j].isConnected) particlePool[j].remove();
      particlePool[j]._busy = false;
    }
  }

  function isActive() { return !!layer; }
  function getBugs() { return bugs; }

  return {
    create: create,
    spawn: spawn,
    step: step,
    destroy: destroy,
    setOnComplete: setOnComplete,
    setOnExit: setOnExit,
    setOnRestart: setOnRestart,
    setOnIntroStart: setOnIntroStart,
    showIntro: showIntro,
    complete: complete,
    closeHelp: closeHelp,
    isActive: isActive,
    getBugs: getBugs,
    randomPosAway: randomPosAway, // для телепорта sleeper: только связная доступная зона
    collisionRadius: collisionRadius
  };
})();
