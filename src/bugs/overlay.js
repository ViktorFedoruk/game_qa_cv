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
  function gaitLiteBlocked() { return document.documentElement.classList.contains('perf-lite'); }
  // v68: все жуки и боссы увеличены ещё на 35% относительно v37 (1.2 → 1.62).
  // От BUG_SCALE растут размер, хитбоксы, aim assist и дистанция между жуками.
  var BUG_SCALE = 1.62;
  var BASE = 30 * BUG_SCALE;  // 48.6px — базовый размер жука
  var SPR_ROW = { cosmetic: 0, tiny: 1, jumper: 2, sleeper: 3, racer: 4, flaky: 5, duplicate: 6, sly: 7, decoy: 8, boss: 9, bossClone: 9 };
  var SPR_FLIGHT_ROW = { jumper: 0, sleeper: 1, flaky: 2, boss: 3, bossClone: 3 };
  var SPR_BODY_PX = { cosmetic: 68, tiny: 87, jumper: 70, sleeper: 92, racer: 56, flaky: 72, duplicate: 94, sly: 50, decoy: 108, boss: 74 };
  var SPR_COLS = 14, SPR_ROWS = 10, SPR_CELL = 192, SPR_WALK_COUNT = 12, SPR_SPECIAL_COL = 13;
  // Отношение пути корпуса за полный цикл походки к cellPx спрайта (из IK-модели
  // docs/beetle-concepts/tools/render_walk8_sheet.py, поле SPR_STRIDE_RATIO).
  // Фаза цикла копится по реальному пройденному пути: phase += dist / stridePx —
  // поэтому темп лап всегда следует за скоростью корпуса, а при остановке замирает без сброса фазы.
  var SPR_STRIDE_RATIO = {
    cosmetic: 0.3664, tiny: 0.3557, jumper: 0.3311, sleeper: 0.3632, flaky: 0.3378,
    racer: 0.4541, duplicate: 0.3231, sly: 0.3453, decoy: 0.368, boss: 0.3484, bossClone: 0.3484
  };
  var GAIT_T_MIN = 0.28, GAIT_T_MAX = 1.05; // период полного цикла для CSS --leg-duration (фолбэк/диагностика)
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
  var BOSS_SIZES = [1.2, 1.36, 1.54, 1.85];  // волны 1–3: 1.2 умеренно крупнее обычных (0.8–1.0), далее плавный рост; 4-й элемент — рост перед взрывом
  var BOSS_HIT_RADII = [22, 24, 26].map(function (r) { return r * BUG_SCALE; }); // хитбокс босса, px (35.6/38.9/42.1)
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
  // Мухобойка «Графит и янтарь»: металлическая сетка, встроенная тень и 5 LED.
  var SWATTER_SVG = [
    "<svg class=\"bug-swatter-art\" width=\"92\" height=\"168\" viewBox=\"0 0 92 168\" fill=\"none\" aria-hidden=\"true\" focusable=\"false\">",
    "  <defs>",
    "    <radialGradient id=\"swatShadow\" cx=\"50%\" cy=\"50%\" r=\"50%\">",
    "      <stop offset=\"0\" stop-color=\"#01060d\" stop-opacity=\"0.42\"/>",
    "      <stop offset=\"0.55\" stop-color=\"#01060d\" stop-opacity=\"0.22\"/>",
    "      <stop offset=\"1\" stop-color=\"#01060d\" stop-opacity=\"0.01\"/>",
    "    </radialGradient>",
    "    <pattern id=\"swatFineMesh\" width=\"4.6\" height=\"4.6\" patternUnits=\"userSpaceOnUse\">",
    "      <path d=\"M0 1.2 H4.6 M1.2 0 V4.6\" stroke=\"#b8c9db\" stroke-width=\"0.48\"/>",
    "      <path d=\"M0 1.7 H4.6 M1.7 0 V4.6\" stroke=\"#04080e\" stroke-width=\"0.35\" opacity=\"0.6\"/>",
    "    </pattern>",
    "    <radialGradient id=\"swatLedOn\" cx=\"35%\" cy=\"30%\" r=\"75%\">",
    "      <stop offset=\"0\" stop-color=\"#fffbe8\"/>",
    "      <stop offset=\"0.45\" stop-color=\"#ffd166\"/>",
    "      <stop offset=\"1\" stop-color=\"#f59e0b\"/>",
    "    </radialGradient>",
    "    <filter id=\"swatLedGlow\" x=\"-250%\" y=\"-250%\" width=\"600%\" height=\"600%\">",
    "      <feGaussianBlur stdDeviation=\"1.4\" result=\"b\"/>",
    "      <feMerge><feMergeNode in=\"b\"/><feMergeNode in=\"SourceGraphic\"/></feMerge>",
    "    </filter>",
    "    <clipPath id=\"swatMeshClip\"><circle cx=\"46\" cy=\"41\" r=\"26.8\"/></clipPath>",
    "    <linearGradient id=\"swatBody\" x1=\"1\" y1=\"0\" x2=\"0\" y2=\"0\">",
    "      <stop offset=\"0\" stop-color=\"#45505f\"/><stop offset=\"0.14\" stop-color=\"#2c3542\"/>",
    "      <stop offset=\"0.55\" stop-color=\"#1c222c\"/><stop offset=\"1\" stop-color=\"#0f141c\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatRim\" x1=\"0.85\" y1=\"0.05\" x2=\"0.12\" y2=\"0.95\">",
    "      <stop offset=\"0\" stop-color=\"#b89668\"/><stop offset=\"0.16\" stop-color=\"#55606e\"/>",
    "      <stop offset=\"0.45\" stop-color=\"#2a323e\"/><stop offset=\"0.78\" stop-color=\"#1a2330\"/><stop offset=\"1\" stop-color=\"#46617d\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatBevel\" x1=\"0.8\" y1=\"0.1\" x2=\"0.2\" y2=\"0.9\">",
    "      <stop offset=\"0\" stop-color=\"#303946\"/><stop offset=\"0.5\" stop-color=\"#10161f\"/><stop offset=\"1\" stop-color=\"#090d14\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatSteel\" x1=\"1\" y1=\"0\" x2=\"0\" y2=\"1\">",
    "      <stop offset=\"0\" stop-color=\"#e8c693\"/><stop offset=\"0.22\" stop-color=\"#9da9b7\"/><stop offset=\"0.55\" stop-color=\"#4d5969\"/><stop offset=\"1\" stop-color=\"#202a36\"/>",
    "    </linearGradient>",
    "    <linearGradient id=\"swatCopper\" x1=\"1\" y1=\"0\" x2=\"0\" y2=\"0\">",
    "      <stop offset=\"0\" stop-color=\"#f3c58c\"/><stop offset=\"0.4\" stop-color=\"#c48246\"/><stop offset=\"1\" stop-color=\"#6e3f1e\"/>",
    "    </linearGradient>",
    "    <radialGradient id=\"swatMesh\" cx=\"38%\" cy=\"30%\" r=\"78%\">",
    "      <stop offset=\"0\" stop-color=\"#28435c\" stop-opacity=\"0.24\"/>",
    "      <stop offset=\"0.6\" stop-color=\"#122234\" stop-opacity=\"0.18\"/>",
    "      <stop offset=\"1\" stop-color=\"#09131f\" stop-opacity=\"0.30\"/>",
    "    </radialGradient>",
    "    <linearGradient id=\"swatMeshSheen\" x1=\"0.2\" y1=\"0\" x2=\"0.85\" y2=\"1\">",
    "      <stop offset=\"0\" stop-color=\"#b9d8f5\" stop-opacity=\"0.14\"/><stop offset=\"0.45\" stop-color=\"#ffffff\" stop-opacity=\"0.02\"/><stop offset=\"1\" stop-color=\"#f5b84b\" stop-opacity=\"0.06\"/>",
    "    </linearGradient>",
    "  </defs>",
    "  <ellipse cx=\"39\" cy=\"51\" rx=\"37\" ry=\"36\" fill=\"url(#swatShadow)\"/>",
    "  <ellipse cx=\"42\" cy=\"134\" rx=\"18\" ry=\"36\" fill=\"url(#swatShadow)\" opacity=\"0.7\"/>",
    "  <g id=\"swatNeckHandle\" stroke-linejoin=\"round\">",
    "    <path d=\"M41.6 63 L40.1 95 Q39.9 99.5 42 102.5 L50 102.5 Q52.1 99.5 51.9 95 L50.4 63 Z\" fill=\"url(#swatSteel)\" stroke=\"#070b12\" stroke-width=\"0.9\"/>",
    "    <path d=\"M43.2 68 L42.2 94\" stroke=\"#f7d7a8\" stroke-width=\"0.8\" stroke-linecap=\"round\" opacity=\"0.4\"/>",
    "    <rect x=\"39.6\" y=\"84.5\" width=\"12.8\" height=\"4\" rx=\"2\" fill=\"url(#swatCopper)\" stroke=\"#1b1008\" stroke-width=\"0.5\"/>",
    "    <rect x=\"34\" y=\"103\" width=\"24\" height=\"61\" rx=\"11.5\" fill=\"url(#swatBody)\" stroke=\"#060a11\" stroke-width=\"1\"/>",
    "    <rect x=\"34.8\" y=\"103.5\" width=\"22.4\" height=\"4.5\" rx=\"2.2\" fill=\"url(#swatSteel)\" opacity=\"0.85\"/>",
    "    <path d=\"M55.8 111 L55.8 156\" stroke=\"#e9b878\" stroke-width=\"1.1\" stroke-linecap=\"round\" opacity=\"0.35\"/>",
    "    <path d=\"M36.4 112 L36.4 154\" stroke=\"#67b8ff\" stroke-width=\"0.8\" stroke-linecap=\"round\" opacity=\"0.28\"/>",
    "    <rect x=\"39.2\" y=\"111.5\" width=\"13.6\" height=\"40\" rx=\"6.8\" fill=\"#070c14\" stroke=\"#3a4656\" stroke-width=\"0.8\"/>",
    "    <g id=\"swatLeds\" class=\"bug-leds\">",
    "      <g class=\"bug-led\" data-led=\"0\">",
    "        <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"118\" r=\"3.05\"/>",
    "        <circle class=\"bug-led-glow\" cx=\"46\" cy=\"118\" r=\"3.8\"/>",
    "        <circle class=\"bug-led-core\" cx=\"46\" cy=\"118\" r=\"2.0\"/>",
    "        <circle class=\"bug-led-ring\" cx=\"46\" cy=\"118\" r=\"2.65\" transform=\"rotate(-90 46 118)\"/>",
    "        <circle class=\"bug-led-hi\" cx=\"45.3\" cy=\"117.3\" r=\"0.55\"/>",
    "      </g>",
    "      <g class=\"bug-led\" data-led=\"1\">",
    "        <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"124.5\" r=\"3.05\"/>",
    "        <circle class=\"bug-led-glow\" cx=\"46\" cy=\"124.5\" r=\"3.8\"/>",
    "        <circle class=\"bug-led-core\" cx=\"46\" cy=\"124.5\" r=\"2.0\"/>",
    "        <circle class=\"bug-led-ring\" cx=\"46\" cy=\"124.5\" r=\"2.65\" transform=\"rotate(-90 46 124.5)\"/>",
    "        <circle class=\"bug-led-hi\" cx=\"45.3\" cy=\"123.8\" r=\"0.55\"/>",
    "      </g>",
    "      <g class=\"bug-led\" data-led=\"2\">",
    "        <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"131\" r=\"3.05\"/>",
    "        <circle class=\"bug-led-glow\" cx=\"46\" cy=\"131\" r=\"3.8\"/>",
    "        <circle class=\"bug-led-core\" cx=\"46\" cy=\"131\" r=\"2.0\"/>",
    "        <circle class=\"bug-led-ring\" cx=\"46\" cy=\"131\" r=\"2.65\" transform=\"rotate(-90 46 131)\"/>",
    "        <circle class=\"bug-led-hi\" cx=\"45.3\" cy=\"130.3\" r=\"0.55\"/>",
    "      </g>",
    "      <g class=\"bug-led\" data-led=\"3\">",
    "        <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"137.5\" r=\"3.05\"/>",
    "        <circle class=\"bug-led-glow\" cx=\"46\" cy=\"137.5\" r=\"3.8\"/>",
    "        <circle class=\"bug-led-core\" cx=\"46\" cy=\"137.5\" r=\"2.0\"/>",
    "        <circle class=\"bug-led-ring\" cx=\"46\" cy=\"137.5\" r=\"2.65\" transform=\"rotate(-90 46 137.5)\"/>",
    "        <circle class=\"bug-led-hi\" cx=\"45.3\" cy=\"136.8\" r=\"0.55\"/>",
    "      </g>",
    "      <g class=\"bug-led\" data-led=\"4\">",
    "        <circle class=\"bug-led-bezel\" cx=\"46\" cy=\"144\" r=\"3.05\"/>",
    "        <circle class=\"bug-led-glow\" cx=\"46\" cy=\"144\" r=\"3.8\"/>",
    "        <circle class=\"bug-led-core\" cx=\"46\" cy=\"144\" r=\"2.0\"/>",
    "        <circle class=\"bug-led-ring\" cx=\"46\" cy=\"144\" r=\"2.65\" transform=\"rotate(-90 46 144)\"/>",
    "        <circle class=\"bug-led-hi\" cx=\"45.3\" cy=\"143.3\" r=\"0.55\"/>",
    "      </g>",
    "    </g>",
    "    <g stroke=\"#05080e\" stroke-width=\"1.4\" opacity=\"0.7\" stroke-linecap=\"round\">",
    "      <path d=\"M40 154 H52 M40.6 157 H51.4 M42 160 H50\"/>",
    "    </g>",
    "    <path d=\"M40 163 Q46 166.5 52 163\" fill=\"none\" stroke=\"url(#swatSteel)\" stroke-width=\"2.1\" stroke-linecap=\"round\"/>",
    "  </g>",
    "  <g id=\"swatHead\">",
    "    <circle cx=\"46\" cy=\"41\" r=\"32\" fill=\"url(#swatRim)\" stroke=\"#060b12\" stroke-width=\"1\"/>",
    "    <circle cx=\"46\" cy=\"41\" r=\"29.2\" fill=\"none\" stroke=\"url(#swatSteel)\" stroke-width=\"0.9\" opacity=\"0.7\"/>",
    "    <circle cx=\"46\" cy=\"41\" r=\"28.1\" fill=\"url(#swatBevel)\"/>",
    "    <circle cx=\"46\" cy=\"41\" r=\"26.9\" fill=\"url(#swatMesh)\"/>",
    "    <g clip-path=\"url(#swatMeshClip)\">",
    "      <g opacity=\"0.44\">",
    "        <rect x=\"18\" y=\"13\" width=\"56\" height=\"56\" fill=\"url(#swatFineMesh)\"/>",
    "      </g>",
    "      <circle cx=\"46\" cy=\"41\" r=\"26.8\" fill=\"url(#swatMeshSheen)\"/>",
    "    </g>",
    "    <g class=\"bug-swatter-arc\" clip-path=\"url(#swatMeshClip)\" fill=\"none\" stroke=\"#dff6ff\" stroke-width=\"0.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" opacity=\"0\">",
    "      <path d=\"M28 35 L34 32 L32 38 L39 40\"/>",
    "      <path d=\"M55 26 L52 32 L59 35 L56 40 L63 43\" stroke=\"#aee7ff\"/>",
    "      <path d=\"M38 54 L43 49 L46 53 L51 48\" stroke=\"#ffffff\" stroke-width=\"0.65\"/>",
    "    </g>",
    "    <circle cx=\"46\" cy=\"41\" r=\"26.8\" fill=\"none\" stroke=\"#0b121c\" stroke-width=\"0.9\"/>",
    "    <path d=\"M64.5 17.5 A30 30 0 0 1 76.2 39\" stroke=\"#ffd79c\" stroke-width=\"1.3\" stroke-linecap=\"round\" opacity=\"0.7\"/>",
    "    <path d=\"M17.8 47 A29 29 0 0 1 26 23\" stroke=\"#7cc4ff\" stroke-width=\"1.1\" stroke-linecap=\"round\" opacity=\"0.38\"/>",
    "    <g fill=\"#1a232e\" stroke=\"#8b98a8\" stroke-width=\"0.4\">",
    "      <circle cx=\"46\" cy=\"10.6\" r=\"1.5\"/><circle cx=\"76.4\" cy=\"41\" r=\"1.5\"/><circle cx=\"46\" cy=\"71.4\" r=\"1.5\"/><circle cx=\"15.6\" cy=\"41\" r=\"1.5\"/>",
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

  function spriteAtlasReady() {
    return window.BUGS_SPRITE_ATLAS_READY === true ||
      !!(window.BUGS_ASSETS && typeof window.BUGS_ASSETS.spriteReady === 'function' && window.BUGS_ASSETS.spriteReady());
  }

  function sprCellPx(id, size) {
    var bodyPx = id === 'bossClone' ? SPR_BODY_PX.boss : (SPR_BODY_PX[id] || SPR_BODY_PX.boss);
    return Math.round(size * 0.86 / bodyPx * SPR_CELL * 100) / 100;
  }

  function gaitStridePx(visId, cellPx, scale) {
    var r = SPR_STRIDE_RATIO[visId] || 0.36;
    return r * (cellPx || 100) * (scale || 1);
  }

  function gaitPeriodFor(stridePx, speedPxS) {
    var v = Math.max(1, speedPxS || 0);
    return Math.max(GAIT_T_MIN, Math.min(GAIT_T_MAX, stridePx / v));
  }

  function makeSprLayer(cls, col, row, cellPx, rowsCount, bgImage, colsCount) {
    var d = document.createElement('div');
    d.className = 'bug-spr-frame ' + cls;
    d.style.width = cellPx + 'px';
    d.style.height = cellPx + 'px';
    d.style.marginLeft = (-cellPx / 2) + 'px';
    d.style.marginTop = (-cellPx / 2) + 'px';
    d.style.backgroundSize = (cellPx * (colsCount || SPR_COLS)) + 'px ' + (cellPx * (rowsCount || SPR_ROWS)) + 'px';
    d.style.backgroundPosition = (-col * cellPx) + 'px ' + (-row * cellPx) + 'px';
    if (bgImage) d.style.backgroundImage = 'url("' + bgImage + '")';
    return d;
  }

  function buildBugSprite(el, entry, size) {
    var visId = entry.spriteId || entry.id;
    var row = SPR_ROW[visId] !== undefined ? SPR_ROW[visId] : 0;
    var cellPx = sprCellPx(visId, size);
    var inner = document.createElement('div');
    inner.className = 'bug-inner';
    var rot = document.createElement('div');
    rot.className = 'bug-spr-rot';
    var body = document.createElement('div');
    body.className = 'bug-spr-body';
    body.appendChild(makeSprLayer('bug-spr-idle', 0, row, cellPx));
    for (var k = 1; k <= SPR_WALK_COUNT; k++) {
      body.appendChild(makeSprLayer('bug-spr-walk bug-spr-walk' + k, k, row, cellPx));
    }
    body.appendChild(makeSprLayer('bug-spr-special', SPR_SPECIAL_COL, row, cellPx));
    rot.appendChild(body);
    var flightRow = SPR_FLIGHT_ROW[visId] !== undefined ? SPR_FLIGHT_ROW[visId] : SPR_FLIGHT_ROW[entry.id];
    if (flightRow !== undefined) {
      var flight = document.createElement('div');
      flight.className = 'bug-spr-flight';
      var fRow = flightRow;
      for (var fi = 0; fi < 4; fi++) {
        flight.appendChild(makeSprLayer('bug-spr-fly bug-spr-fly' + fi, fi, fRow, cellPx, 4, undefined, 4));
      }
      rot.appendChild(flight);
    }
    inner.appendChild(rot);
    el.appendChild(inner);
    el.classList.add('bug-sprite-mode');
    return rot;
  }

  // Свободна ли точка от перекрытия панцирей уже живущих жуков (для стартовой посадки).
  function overlapsBugsAt(p, rBody) {
    for (var i = 0; i < bugs.length; i++) {
      var o = bugs[i];
      var dx = p.x - o.x, dy = p.y - o.y;
      var minD = rBody + bodySeparationRadius(o) + 1.5;
      if (dx * dx + dy * dy < minD * minD) return true;
    }
    return false;
  }

  // Локальный подбор соседней свободной точки вокруг заданной (не дальше maxR px от неё).
  function nearClearSpot(p, rBody, maxR) {
    for (var rad = 10; rad <= maxR; rad += 7) {
      for (var k = 0; k < 16; k++) {
        var a = k * Math.PI / 8 + rad * 0.31;
        var q = { x: p.x + Math.cos(a) * rad, y: p.y + Math.sin(a) * rad };
        if (q.x < 24 || q.y < 24 || q.x > window.innerWidth - 24 || q.y > window.innerHeight - 24) continue;
        if (!obstacleBlocked(q, rBody) && !overlapsBugsAt(q, rBody)) return q;
      }
    }
    return null;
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
    // Полюс разлёта половинок сохраняем как задан (они разлетаются сами), остальным
    // без куч: если точка уже занята чужим панцирем — сдвигаем рядом на свободное место.
    if (role !== 'half' && overlapsBugsAt(p, bodySepRadiusFor(entry.size, 1))) {
      var clearP = nearClearSpot(p, bodySepRadiusFor(entry.size, 1), pos ? 64 : 150);
      p = clearP || randomPosAway();
    }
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
    // Стартовый период — из длины шага модели на характерной скорости вида; в бегу place()
    // обновляет --leg-duration по фактической сглаженной скорости. Случайная фаза — не темп.
    var visIdGait = entry.spriteId || entry.id;
    var refSpeed = entry.id === 'racer' ? 170 : (entry.id === 'tiny' ? 52 : (entry.id === 'boss' ? 65 : 92));
    var cellPxGait = sprCellPx(visIdGait, BASE * entry.size);
    var initLegDur = (gaitPeriodFor(gaitStridePx(visIdGait, cellPxGait, 1), refSpeed)).toFixed(2) + 's';
    el.style.setProperty('--leg-duration', initLegDur);
    el.style.setProperty('--ant-duration', (1.8 + Math.random() * 1.6).toFixed(2) + 's');
    el.style.setProperty('--blink-duration', (3 + Math.random() * 3).toFixed(2) + 's');
    el.style.setProperty('--blink-delay', (-Math.random() * 4).toFixed(2) + 's');
    el.style.setProperty('--look-duration', (4 + Math.random() * 3).toFixed(2) + 's');
    var size = BASE * entry.size;
    el.style.width = size + 'px';
    el.style.height = size + 'px';

    // объёмная модель: спрайт-атлас (основной путь) или CSS-разметка (фолбэк)
    var sprRot = null;
    if (spriteAtlasReady()) {
      sprRot = buildBugSprite(el, entry, size);
    } else {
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
    }

    layer.appendChild(el);

    var bug = {
      key: entry.id + '-' + Math.random().toString(36).slice(2, 7),
      cfg: entry,
      el: el,
      sprRot: sprRot,
      sprAngle: 0,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      gaitPhase: Math.random(),       // случайная стартовая фаза шага (темп при этом общий от скорости)
      _gaitVel: 0,
      _gaitFrame: -1,
      _gaitInline: false,
      _legDurStr: initLegDur,
      _legDurAt: 0,
      _sprCellPx: cellPxGait,
      _walkEls: sprRot ? Array.prototype.slice.call(sprRot.querySelectorAll('.bug-spr-walk')) : null,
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
    for (i = 0; i < 48 && bestMin < 300; i++) {
      p = window.BUGS.behaviors.randomPos();
      if (obstacleBlocked(p)) continue;
      d = Math.min(300, minDistTo(p));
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

  // Радиус панциря на экране для взаимного неперекрытия тел. sprCellPx нормирует ячейку
  // через SPR_BODY_PX так, что ширина панциря на экране всегда равна 0.86·size·scale
  // (у tiny size 0.9 → панцирь мельче; у половинок/extra size 0.9 со своим spriteId тоже).
  // collisionRadius (мебель, клики, aim assist, navRadius) намеренно не меняем.
  function bodySepRadiusFor(size, scale) {
    return Math.max(9, BASE * size * (scale || 1) * 0.52);
  }
  function bodySeparationRadius(bug) {
    return bodySepRadiusFor(bug.cfg.size, bug.scale);
  }
  function sepMass(bug) {
    var m = bug.cfg.size * (bug.scale || 1);
    m = m * m;
    return bug.boss ? m * 2 : m;
  }
  // Кинематические/скрытые фазы, которым нельзя менять траекторию расталкиванием:
  // разлёт половинок SPLIT_DRIVE, скрытая фаза blink (flaky), вход/взрыв босса.
  function sepSkip(b) {
    if (b.split && b.split.phase === 'driving') return true;
    if (b.ai && b.ai.hidden) return true;
    if (b.boss && (b.boss.phase === 'spawning' || b.boss.phase === 'exploding')) return true;
    return false;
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

  var lastPlaceDt = 1 / 60;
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
    if (bug.sprRot) {
      var id = bug.cfg.id;
      var fly = false;
      if (id === 'jumper' || id === 'bossClone') fly = !!(bug.ai && bug.ai.phase === 'jump');
      else if (id === 'sleeper') fly = !!(bug.flying && bug.state === 'awake');
      else if (id === 'flaky') fly = !!(bug.flying && bug.ai && !bug.ai.hidden);
      else if (id === 'boss') fly = !!(bug.boss && bug.boss.phase === 'jumping' && !bug.el.classList.contains('is-stunned') && !bug.el.classList.contains('is-replicating'));
      fly = fly && !isLite();
      if (bug._sprFlying !== fly) { bug._sprFlying = fly; bug.el.classList.toggle('is-flying', fly); }
      var deg = Math.round(bug.sprAngle * 180 / Math.PI * 2) / 2;
      var rtf = 'rotate(' + deg + 'deg)';
      if (bug._sprRotTf !== rtf) { bug._sprRotTf = rtf; bug.sprRot.style.transform = rtf; }
      if (bug.cfg.id === 'jumper') {
        var jc = !!(bug.ai && bug.ai.phase === 'wind');
        if (bug._sprCrouch !== jc) { bug._sprCrouch = jc; bug.el.classList.toggle('is-crouching', jc); }
      }
      if (bug.cfg.id === 'flaky') {
        var hid = !!(bug.ai && bug.ai.hidden);
        if (bug._sprWasHidden && !hid) bug._sprSpecialUntil = performance.now() + 240;
        bug._sprWasHidden = hid;
        var spOn = !!(bug._sprSpecialUntil && performance.now() < bug._sprSpecialUntil);
        if (bug._sprSpecialOn !== spOn) { bug._sprSpecialOn = spOn; bug.el.classList.toggle('bug-spr-special-on', spOn); }
      }

      // Период --leg-duration от сглаженной фактической скорости (для фолбэка и диагностики;
      // видимый walk-кадр ниже выбирается напрямую по накопленной фазе без CSS-анимаций).
      var nowG = performance.now();
      if (nowG - bug._legDurAt >= 90) {
        bug._legDurAt = nowG;
        var legDurStr = gaitPeriodFor(gaitStridePx(bug.cfg.spriteId || bug.cfg.id, bug._sprCellPx, sc), bug._gaitVel || 0).toFixed(2) + 's';
        if (bug._legDurStr !== legDurStr) { bug._legDurStr = legDurStr; bug.el.style.setProperty('--leg-duration', legDurStr); }
      }

      // Походка: строго один видимый walk-слой без смешивания весов. Полный профиль — один
      // из 12 по накопленной фазе пути (idx = floor(ph*12)); fx-low — один из 6 ключевых
      // кадров (индексы 0,2,4,6,8,10). style перезаписывается только при смене видимого
      // слоя или первом входе в ходьбу (кэш _gaitInline/_gaitFrame).
      // Вне ходьбы и в perf-lite/REDUCED inline снимается — работает CSS
      // (idle, special, или статичный фолбэк walk1 при .is-moving).
      var clG = bug.el.classList;
      var hasSpecialG = clG.contains('is-sleeping') || clG.contains('is-crouching') || clG.contains('is-splitting') ||
        clG.contains('is-replicating') || clG.contains('bug-spr-special-on');
      var canGait = !REDUCED && !gaitLiteBlocked() && bug._moving && !fly && !hasSpecialG;
      if (canGait && bug._walkEls && bug._walkEls.length === SPR_WALK_COUNT) {
        var wEls = bug._walkEls, N = SPR_WALK_COUNT;
        var ph = ((bug.gaitPhase || 0) % 1 + 1) % 1;
        var domIdx;
        if (isFxLow()) {
          domIdx = (Math.floor(ph * 6) % 6) * 2;
        } else {
          domIdx = Math.floor(ph * N);
          if (domIdx >= N) domIdx = N - 1;
        }
        if (!bug._gaitInline || bug._gaitFrame !== domIdx) {
          // Перекрываем в т.ч. CSS-фолбэк .is-moving .bug-spr-walk1 { opacity: 1 }
          for (var wi = 0; wi < N; wi++) {
            wEls[wi].style.setProperty('opacity', wi === domIdx ? '1' : '0', 'important');
          }
          bug._gaitInline = true;
          bug._gaitFrame = domIdx;
        }
      } else if (bug._gaitInline && bug._walkEls) {
        for (var wc = 0; wc < bug._walkEls.length; wc++) bug._walkEls[wc].style.removeProperty('opacity');
        bug._gaitInline = false;
        bug._gaitFrame = -1;
      }
    }
    updateShadow(bug);
  }

  // Жёсткое неперекрытие панцирей: позиционная проекция радиусов bodySeparationRadius
  // с весами по массе (m ∝ (size·scale)^2), участвует и tiny. За тик — SEP_OUTER
  // совместных проходов «пары + границы/HUD ↔ obstacles.resolve» по SEP_ITERS итераций
  // пар, затем финальная доводка пар с проекцией кандидатов в допустимые точки
  // (границы, HUD, мебель) и касательным скольжением вдоль стен/краёв (фиксированное
  // число итераций, без бесконечных циклов и чтений layout). place/updateShadow
  // вызывает один раз вызывающий step после возврата позиций.
  var SEP_MARGIN = 24;   // как behaviors.MARGIN
  var SEP_OUTER = 4;
  var SEP_ITERS = 6;
  var SEP_PAD = 5.0;     // минимальный воздух между панцирями, px
  var SEP_FINAL_ITERS = 12;
  var SEP_PT = [0, 0];
  var SEP_CN = [0, 1, 0];
  var SPR_BODY_LEN_SPR = {
    cosmetic: 123.1, tiny: 121.4, jumper: 104.3, sleeper: 130.1, racer: 112.7,
    flaky: 124.8, duplicate: 115.9, sly: 110.4, decoy: 126.1, boss: 111.8, bossClone: 111.8
  };

  function sepClosestT(px, py, x0, y0, dx, dy) {
    var l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return 0;
    var t = ((px - x0) * dx + (py - y0) * dy) / l2;
    return t < 0 ? 0 : (t > 1 ? 1 : t);
  }

  // SEP_CN = [d, ux, uy]: расстояние между осями капсул и единичная нормаль от ближайшей
  // точки A к ближайшей точке B (без аллокаций). При пересечении отрезков d=0 и нормаль
  // берётся по вектору центров (или детерминированный угол при совпадении центров).
  function sepCapsuleInfo(ax, ay, asx, asy, bx, by, bsx, bsy, i, j) {
    var p0x = ax - asx, p0y = ay - asy, p1x = ax + asx, p1y = ay + asy;
    var q0x = bx - bsx, q0y = by - bsy, q1x = bx + bsx, q1y = by + bsy;
    var rax = 2 * asx, ray = 2 * asy, rbx = 2 * bsx, rby = 2 * bsy;
    var denom = rax * rby - ray * rbx;
    var intersect = false;
    if (denom > 1e-9 || denom < -1e-9) {
      var qpx = q0x - p0x, qpy = q0y - p0y;
      var t = (qpx * rby - qpy * rbx) / denom;
      var u = (qpx * ray - qpy * rax) / denom;
      intersect = t >= 0 && t <= 1 && u >= 0 && u <= 1;
    }
    var d = 0, nx = 0, ny = 0;
    if (!intersect) {
      var bestD2 = Infinity, bestDx = 0, bestDy = 0;
      var t1 = sepClosestT(p0x, p0y, q0x, q0y, rbx, rby);
      var cx1 = q0x + t1 * rbx, cy1 = q0y + t1 * rby;
      var dx1 = cx1 - p0x, dy1 = cy1 - p0y, d2 = dx1 * dx1 + dy1 * dy1;
      if (d2 < bestD2) { bestD2 = d2; bestDx = dx1; bestDy = dy1; }

      var t2 = sepClosestT(p1x, p1y, q0x, q0y, rbx, rby);
      var cx2 = q0x + t2 * rbx, cy2 = q0y + t2 * rby;
      var dx2 = cx2 - p1x, dy2 = cy2 - p1y;
      d2 = dx2 * dx2 + dy2 * dy2;
      if (d2 < bestD2) { bestD2 = d2; bestDx = dx2; bestDy = dy2; }

      var t3 = sepClosestT(q0x, q0y, p0x, p0y, rax, ray);
      var px3 = p0x + t3 * rax, py3 = p0y + t3 * ray;
      var dx3 = q0x - px3, dy3 = q0y - py3;
      d2 = dx3 * dx3 + dy3 * dy3;
      if (d2 < bestD2) { bestD2 = d2; bestDx = dx3; bestDy = dy3; }

      var t4 = sepClosestT(q1x, q1y, p0x, p0y, rax, ray);
      var px4 = p0x + t4 * rax, py4 = p0y + t4 * ray;
      var dx4 = q1x - px4, dy4 = q1y - py4;
      d2 = dx4 * dx4 + dy4 * dy4;
      if (d2 < bestD2) { bestD2 = d2; bestDx = dx4; bestDy = dy4; }

      d = Math.sqrt(bestD2);
      if (d > 1e-4) { nx = bestDx / d; ny = bestDy / d; }
    }
    if (d <= 1e-4) {
      d = 0;
      var cdx = bx - ax, cdy = by - ay, cd = Math.sqrt(cdx * cdx + cdy * cdy);
      if (cd > 1e-4) { nx = cdx / cd; ny = cdy / cd; }
      else {
        var a0 = (i * 2.399963 + j * 0.713) % (Math.PI * 2);
        nx = Math.cos(a0); ny = Math.sin(a0);
      }
    }
    SEP_CN[0] = d; SEP_CN[1] = nx; SEP_CN[2] = ny;
  }

  function sepClampHud(x, y, minX, minY, maxX, maxY, hl, hr, ht, hb) {
    x = Math.max(minX, Math.min(maxX, x));
    y = Math.max(minY, Math.min(maxY, y));
    if (x > hl && x < hr && y > ht && y < hb) {
      var bestD = Infinity, bx = x, by = y, found = false;
      if (hl >= minX && x - hl < bestD) { bestD = x - hl; bx = hl; by = y; found = true; }
      if (hr <= maxX && hr - x < bestD) { bestD = hr - x; bx = hr; by = y; found = true; }
      if (ht >= minY && y - ht < bestD) { bestD = y - ht; bx = x; by = ht; found = true; }
      if (hb <= maxY && hb - y < bestD) { bestD = hb - y; bx = x; by = hb; found = true; }
      if (found) {
        x = Math.max(minX, Math.min(maxX, bx));
        y = Math.max(minY, Math.min(maxY, by));
      }
    }
    SEP_PT[0] = x; SEP_PT[1] = y;
  }

  function sepPointBlocked(px, py, cr, ob, walk) {
    if (!ob) return false;
    if (ob.hits(px, py, cr)) return true;
    return !!(walk && ob.walkable && !ob.walkable(px, py, Math.max(14, cr * 0.72)));
  }

  function sepConstrain(x, y, cr, ob, minX, minY, maxX, maxY, hl, hr, ht, hb, walk) {
    sepClampHud(x, y, minX, minY, maxX, maxY, hl, hr, ht, hb);
    if (sepPointBlocked(SEP_PT[0], SEP_PT[1], cr, ob, walk)) {
      var ox = SEP_PT[0], oy = SEP_PT[1], ox2 = ox, oy2 = oy, bx = ox, by = oy, found = false, bestD2 = Infinity;
      for (var r = 2; r <= 36; r += 2) {
        if ((r - 1) * (r - 1) > bestD2 && found) break;
        for (var k = 0; k < 16; k++) {
          var a = k * Math.PI / 8;
          var qx = bx + Math.cos(a) * r, qy = by + Math.sin(a) * r;
          sepClampHud(qx, qy, minX, minY, maxX, maxY, hl, hr, ht, hb);
          var px = SEP_PT[0], py = SEP_PT[1];
          var mdx = px - ox, mdy = py - oy, d2 = mdx * mdx + mdy * mdy;
          if (d2 >= bestD2) continue;
          if (!sepPointBlocked(px, py, cr, ob, walk)) { bestD2 = d2; ox2 = px; oy2 = py; found = true; }
        }
      }
      if (found) { SEP_PT[0] = ox2; SEP_PT[1] = oy2; }
      else sepClampHud(bx, by, minX, minY, maxX, maxY, hl, hr, ht, hb);
    }
  }

  // Один подпункт пары (bug self относительно oth): выбираем ближайший к идеальному
  // сдвигу допустимый вариант, максимизирующий итоговую дистанцию до цели pairMin.
  function sepPolishOne(self, oth, dirX, dirY, step, pairD, x, y, segX, segY, cr, ob, bMinX, bMinY, bMaxX, bMaxY, walkOk, hl, hr, ht, hb) {
    var sx0 = x[self], sy0 = y[self], tx = x[oth], ty = y[oth];
    var asx = segX[self], asy = segY[self], bsx = segX[oth], bsy = segY[oth];
    var bestX = sx0, bestY = sy0;
    sepConstrain(sx0 + dirX * step, sy0 + dirY * step, cr[self], ob, bMinX[self], bMinY[self], bMaxX[self], bMaxY[self], hl, hr, ht, hb, walkOk[self]);
    bestX = SEP_PT[0]; bestY = SEP_PT[1];
    sepCapsuleInfo(bestX, bestY, asx, asy, tx, ty, bsx, bsy, self, oth);
    var bestScore = Math.min(SEP_CN[0], pairD), bmx = bestX - sx0, bmy = bestY - sy0, bestMove2 = bmx * bmx + bmy * bmy;
    if (bestScore >= pairD - 1e-3) { x[self] = bestX; y[self] = bestY; return; }
    for (var c = 1; c < 5; c++) {
      var rx = sx0, ry = sy0;
      if (c === 1) { rx += dirX * step; }
      else if (c === 2) { ry += dirY * step; }
      else if (c === 3) { rx += dirX * step * 0.4 - dirY * step * 0.75; ry += dirY * step * 0.4 + dirX * step * 0.75; }
      else { rx += dirX * step * 0.4 + dirY * step * 0.75; ry += dirY * step * 0.4 - dirX * step * 0.75; }
      sepConstrain(rx, ry, cr[self], ob, bMinX[self], bMinY[self], bMaxX[self], bMaxY[self], hl, hr, ht, hb, walkOk[self]);
      var qx = SEP_PT[0], qy = SEP_PT[1];
      sepCapsuleInfo(qx, qy, asx, asy, tx, ty, bsx, bsy, self, oth);
      var score = Math.min(SEP_CN[0], pairD);
      var mdx = qx - sx0, mdy = qy - sy0, move2 = mdx * mdx + mdy * mdy;
      if (score > bestScore + 0.15 || (score >= bestScore - 1e-4 && move2 < bestMove2 * 0.5)) {
        bestScore = score; bestMove2 = move2; bestX = qx; bestY = qy;
      }
      if (bestScore >= pairD - 1e-3) break;
    }
    x[self] = bestX; y[self] = bestY;
  }

  function separateBugs(dt) {
    var n = bugs.length, i, j;
    if (n < 2) return;
    var x = new Array(n), y = new Array(n), ox = new Array(n), oy = new Array(n);
    var rad = new Array(n), cr = new Array(n), im = new Array(n), on = new Array(n);
    var segLen = new Array(n), segX = new Array(n), segY = new Array(n);
    var bMinX = new Array(n), bMinY = new Array(n), bMaxX = new Array(n), bMaxY = new Array(n), walkOk = new Array(n);
    for (i = 0; i < n; i++) {
      var b0 = bugs[i];
      x[i] = ox[i] = b0.x; y[i] = oy[i] = b0.y;
      rad[i] = bodySeparationRadius(b0);
      cr[i] = collisionRadius(b0);
      im[i] = 1 / sepMass(b0);
      on[i] = !sepSkip(b0);
      var key0 = b0.cfg.spriteId || b0.cfg.id;
      var halfLpx = ((SPR_BODY_LEN_SPR[key0] || 115) / 192) * (b0._sprCellPx || 160) * (b0.scale || 1) / 2;
      var seg0 = Math.max(0, halfLpx * 1.04 - rad[i]);
      segLen[i] = seg0;
      var sa = b0.sprAngle || 0;
      segX[i] = Math.sin(sa) * seg0;
      segY[i] = -Math.cos(sa) * seg0;
    }
    var vw = window.innerWidth, vh = window.innerHeight;
    var maxX = vw - SEP_MARGIN, maxY = vh - SEP_MARGIN;
    for (i = 0; i < n; i++) {
      walkOk[i] = !bugs[i].boss;
      var isBossGrp = bugs[i].boss || bugs[i].role === 'clone';
      bMinX[i] = isBossGrp ? Math.max(SEP_MARGIN, vw * 0.12) : SEP_MARGIN;
      bMaxX[i] = isBossGrp ? Math.min(maxX, vw * 0.88) : maxX;
      bMinY[i] = isBossGrp ? Math.max(SEP_MARGIN, vh * 0.16) : SEP_MARGIN;
      bMaxY[i] = isBossGrp ? Math.min(maxY, vh * 0.84) : maxY;
    }
    var hz = window.BUGS.hudZone, hPad = 18;
    var hl = hz ? hz.left - hPad : -1e6, hr = hz ? hz.right + hPad : -1e5;
    var ht = hz ? hz.top - hPad : -1e6, hb = hz ? hz.bottom + hPad : -1e5;
    var ob = window.BUGS.obstacles;
    for (var pass = 0; pass < SEP_OUTER; pass++) {
      for (var it = 0; it < SEP_ITERS; it++) {
        for (i = 0; i < n; i++) {
          if (!on[i]) continue;
          for (j = i + 1; j < n; j++) {
            if (!on[j]) continue;
            var dx = x[j] - x[i], dy = y[j] - y[i];
            var pairMin = rad[i] + rad[j] + SEP_PAD;
            var reach = segLen[i] + segLen[j] + pairMin;
            var d2 = dx * dx + dy * dy;
            if (d2 >= reach * reach) continue;
            var pen, ux, uy;
            if (segLen[i] < 0.05 && segLen[j] < 0.05) {
              var d = Math.sqrt(d2);
              if (d > 1e-4) { ux = dx / d; uy = dy / d; }
              else {
                var a0 = (i * 2.399963 + j * 0.713) % (Math.PI * 2);
                ux = Math.cos(a0); uy = Math.sin(a0);
              }
              pen = pairMin - d;
            } else {
              sepCapsuleInfo(x[i], y[i], segX[i], segY[i], x[j], y[j], segX[j], segY[j], i, j);
              ux = SEP_CN[1]; uy = SEP_CN[2];
              pen = pairMin - SEP_CN[0];
            }
            if (pen <= 0) continue;
            var wSum = im[i] + im[j];
            var wi = im[i] / wSum, wj = im[j] / wSum;
            x[i] -= ux * pen * wi; y[i] -= uy * pen * wi;
            x[j] += ux * pen * wj; y[j] += uy * pen * wj;
          }
        }
      }
      for (i = 0; i < n; i++) {
        if (!on[i]) continue;
        sepClampHud(x[i], y[i], bMinX[i], bMinY[i], bMaxX[i], bMaxY[i], hl, hr, ht, hb);
        x[i] = SEP_PT[0]; y[i] = SEP_PT[1];
        var bi = bugs[i];
        bi.x = x[i]; bi.y = y[i];
        if (ob) {
          ob.resolve(bi, ox[i], oy[i], cr[i]);
          x[i] = bi.x; y[i] = bi.y;
        }
      }
    }
    // Финальная доводка после последнего ob.resolve: позиции сначала выводятся из
    // мебели/HUD/за границ, затем пары разводятся с проверкой допустимости каждого
    // кандидата (вдоль стен и краёв HUD развод идёт по касательной, а не сквозь соседа).
    for (i = 0; i < n; i++) {
      if (!on[i]) continue;
      sepConstrain(x[i], y[i], cr[i], ob, bMinX[i], bMinY[i], bMaxX[i], bMaxY[i], hl, hr, ht, hb, walkOk[i]);
      x[i] = SEP_PT[0]; y[i] = SEP_PT[1];
    }
    for (var fit = 0; fit < SEP_FINAL_ITERS; fit++) {
      for (i = 0; i < n; i++) {
        if (!on[i]) continue;
        for (j = i + 1; j < n; j++) {
          if (!on[j]) continue;
          var fdx = x[j] - x[i], fdy = y[j] - y[i];
          var fMin = rad[i] + rad[j] + SEP_PAD;
          var fReach = segLen[i] + segLen[j] + fMin;
          if (fdx * fdx + fdy * fdy >= fReach * fReach) continue;
          sepCapsuleInfo(x[i], y[i], segX[i], segY[i], x[j], y[j], segX[j], segY[j], i, j);
          var fpen = fMin - SEP_CN[0];
          if (fpen <= 0) continue;
          var fux = SEP_CN[1], fuy = SEP_CN[2];
          var fwSum = im[i] + im[j];
          var fwi = im[i] / fwSum, fwj = im[j] / fwSum;
          sepPolishOne(i, j, -fux, -fuy, fpen * fwi, fMin, x, y, segX, segY, cr, ob, bMinX, bMinY, bMaxX, bMaxY, walkOk, hl, hr, ht, hb);
          sepPolishOne(j, i, fux, fuy, fpen * fwj, fMin, x, y, segX, segY, cr, ob, bMinX, bMinY, bMaxX, bMaxY, walkOk, hl, hr, ht, hb);
        }
      }
    }
    for (i = 0; i < n; i++) {
      if (!on[i]) continue;
      bugs[i].x = x[i]; bugs[i].y = y[i];
    }
  }

  function updateSprAngle(bug) {
    if (!bug.sprRot || REDUCED) return;
    var vx = bug.vx || 0, vy = bug.vy || 0;
    if ((vx * vx + vy * vy) < 64) return;
    var dx = bug._stepX != null ? bug.x - bug._stepX : 0;
    var dy = bug._stepY != null ? bug.y - bug._stepY : 0;
    var d2 = dx * dx + dy * dy, target = null;
    if (d2 > 0.1225 && d2 < 1600) target = Math.atan2(dx, -dy);
    else if (window.BUGS.behaviors && !window.BUGS.behaviors[bug.cfg.behavior]) target = Math.atan2(vx, -vy);
    if (target !== null) {
      var cur = bug.sprAngle || 0;
      var d = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      var k = Math.min(1, lastPlaceDt * (bug.cfg.id === 'racer' ? 15 : 10));
      var next = cur + d * k;
      bug.sprAngle = ((next + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    }
  }

  /* ---------- тик ---------- */

  function step(dt, cursor) {
    lastPlaceDt = dt > 0 ? Math.min(0.05, dt) : 1 / 60;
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
        b._stepX = b.x; b._stepY = b.y;
        fn = b.split ? beh.split : beh[b.cfg.behavior]; // половинка: разлёт → scurry
        var prevX = b.x, prevY = b.y;
        if (fn) fn(b, dt, cursor);
        if (window.BUGS.obstacles) window.BUGS.obstacles.resolve(b, prevX, prevY, collisionRadius(b));
        // Фаза шага — строго по фактическому смещению после разрешения коллизий (а не по заданному vx/vy):
        // жук, упёршийся в препятствие и стоящий на месте, не перебирает лапами на полной скорости.
        // В perf-lite/REDUCED кадры статичны (walk1/idle/special) — фазу не копим.
        if (b.sprRot && dt > 0 && !gaitLiteBlocked()) {
          var gdx = b.x - prevX, gdy = b.y - prevY;
          var gdist = Math.sqrt(gdx * gdx + gdy * gdy);
          if (gdist < 40 && b._moving) { // отсекаем телепорты и пассивные микросдвиги стоящего жука (separation)
            var stride = gaitStridePx(b.cfg.spriteId || b.cfg.id, b._sprCellPx, b.scale || 1);
            b.gaitPhase = ((b.gaitPhase || 0) + gdist / stride) % 1;
            var vInst = gdist / dt;
            b._gaitVel = (b._gaitVel || 0) + (vInst - (b._gaitVel || 0)) * Math.min(1, dt * 12);
          }
        }
        updateSprAngle(b);
      }
      separateBugs(dt);
      for (i = 0; i < bugs.length; i++) place(bugs[i]);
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
      var bx = bug.x, by = bug.y;
      particlesAt(bx, by, c.color);
      resolve(c.id);
      removeBug(bug);
      var ang = Math.random() * Math.PI * 2;
      var nearFree = function (baseAngle, d) {
        for (var i = 0; i < 24; i++) {
          var a = baseAngle + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.42;
          var q = { x: bx + Math.cos(a) * d, y: by + Math.sin(a) * d };
          if (!obstacleBlocked(q)) return q;
        }
        return { x: bx, y: by };
      };
      spawnOne(window.BUGS.config.spawned.extra, 'extra', c.id, nearFree(ang, 30 + Math.random() * 14));
      spawnOne(window.BUGS.config.spawned.extra, 'extra', c.id, nearFree(ang + Math.PI * (0.85 + Math.random() * 0.3), 30 + Math.random() * 14));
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
      // barsEl лежит отдельно на body (не внутри b.el) — убираем явно.
      if (b.barsEl) { b.barsEl.remove(); b.barsEl = null; }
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
    bug.scale = BOSS_SIZES[0] / BOSS_BASE; // раунд 1 (BOSS_SIZES[0] / BOSS_BASE)
    bug.x = sx;
    bug.y = sy;

    buildBossBars(bug);
    bug.el.classList.add('is-spawning');
    place(bug);
    syncGoal(); // уже с bug.boss: показываем «Волна 1 · Original»
  }

  var BOSS_BAR_W = [76, 96, 116]; // ширина бара по раундам — сегменты длиннее = жук «сильнее»

  // позиция и ширина боксов босса (отдельно от жука — без наследования scale)
  function positionBossBars(bug) {
    if (!bug.barsEl || !bug.boss) return;
    var size = BASE * bug.cfg.size;   // 68.04 при size 1.4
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

  function bossZoneBox(rad) {
    var W = window.innerWidth, H = window.innerHeight;
    var pad = Math.max(28, (rad || 24) + 6);
    return {
      left: Math.max(pad, W * 0.5 - W * 0.38),
      right: Math.min(W - pad, W * 0.5 + W * 0.38),
      top: Math.max(pad, H * 0.5 - H * 0.34),
      bottom: Math.min(H - pad, H * 0.5 + H * 0.34)
    };
  }

  function bossZoneSpotOk(p, box, rad, minSep, ignoreBug) {
    if (p.x < box.left || p.x > box.right || p.y < box.top || p.y > box.bottom) return false;
    if (obstacleBlocked(p, rad)) return false;
    for (var i = 0; i < bugs.length; i++) {
      var o = bugs[i];
      if (o === ignoreBug) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y) < minSep) return false;
    }
    return true;
  }

  // Возвращает свободную точку внутри расширенной зоны босса рядом с заданной.
  function fitBossZoneSpot(p, rad, ignoreBug) {
    var box = bossZoneBox(rad);
    var minSep = Math.max(96, rad * 2.4);
    var q = { x: Math.max(box.left, Math.min(box.right, p.x)), y: Math.max(box.top, Math.min(box.bottom, p.y)) };
    if (bossZoneSpotOk(q, box, rad, minSep, ignoreBug)) return q;
    for (var r = 12; r <= 130; r += 12) {
      for (var k = 0; k < 16; k++) {
        var a = k * Math.PI / 8 + r * 0.17;
        var c = { x: q.x + Math.cos(a) * r, y: q.y + Math.sin(a) * r };
        c.x = Math.max(box.left, Math.min(box.right, c.x));
        c.y = Math.max(box.top, Math.min(box.bottom, c.y));
        if (bossZoneSpotOk(c, box, rad, minSep, ignoreBug)) return c;
      }
    }
    var nav = window.BUGS.nav;
    for (var t = 0; t < 16 && nav; t++) {
      var nq = nav.randomPoint(q.x, q.y, 0, 220, box, rad);
      if (nq && bossZoneSpotOk(nq, box, rad, minSep, ignoreBug)) return nq;
    }
    return q;
  }

  function cloneSpot(boss, idx, total) {
    var bx = boss.x, by = boss.y;
    var brad = collisionRadius(boss);
    var cloneCfg = window.BUGS.config.spawned.clone;
    var crad = Math.max(16, BASE * cloneCfg.size * (boss.scale || 1) * 0.5);
    var minD = Math.max(150, brad * 3);
    var box = bossZoneBox(crad);
    var base = Math.random() * Math.PI * 2;
    var n = total || 1;
    for (var t = 0; t < 90; t++) {
      var sectorSpread = Math.PI * 2 / n;
      var jitter = t < 50 ? (Math.random() - 0.5) * sectorSpread * 0.42 : (Math.random() - 0.5) * sectorSpread * 0.8;
      var ang = base + idx * sectorSpread + jitter + (t >= 50 ? (t - 50) * 0.19 : 0);
      var rad = t < 60 ? (180 + Math.random() * 160) : (190 + (t % 5) * 32 + Math.random() * 20);
      var p = { x: bx + Math.cos(ang) * rad, y: by + Math.sin(ang) * rad };
      if (!bossZoneSpotOk(p, box, crad, minD, null)) continue;
      return p;
    }
    var nav = window.BUGS.nav;
    for (var f = 0; f < 14 && nav; f++) {
      var q = nav.randomPoint(bx, by, 175, 340, box, crad);
      if (q && bossZoneSpotOk(q, box, crad, minD, null)) return q;
    }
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
    bug._sprFlying = false;
    if (bug.el) {
      bug.el.classList.remove('is-vulnerable', 'is-stunned', 'is-healing', 'is-crouching', 'is-airborne', 'is-flying');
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
    var brad = collisionRadius(boss);
    var bpos = fitBossZoneSpot({ x: boss.x, y: boss.y }, brad, boss);
    boss.x = bpos.x; boss.y = bpos.y;
    var ppos = fitBossZoneSpot({ x: pick.x, y: pick.y }, brad, pick);
    pick.x = ppos.x; pick.y = ppos.y;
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
    bug.boss.scaleTo = BOSS_SIZES[3] / BOSS_BASE; // рост перед взрывом (1.85 / 1.4)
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
    if (node._relTimer) { clearTimeout(node._relTimer); node._relTimer = 0; }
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
      // На случай переиспользования узла гасим прежний таймер освобождения.
      if (p._relTimer) { clearTimeout(p._relTimer); p._relTimer = 0; }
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
        node._relTimer = setTimeout(function () { releaseParticle(node); }, 520);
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
    // Освобождаем пул частиц вместе с их таймерами: иначе старый таймер после
    // быстрого перезапуска снимет узел, который уже выдан новой игре.
    for (var j = 0; j < particlePool.length; j++) releaseParticle(particlePool[j]);
    if (fxFlashTimer) { clearTimeout(fxFlashTimer); fxFlashTimer = 0; }
    if (fxFlashEl) { fxFlashEl.remove(); fxFlashEl = null; }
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
    spawnOne: spawnOne,
    randomPosAway: randomPosAway, // для телепорта sleeper: только связная доступная зона
    collisionRadius: collisionRadius,
    bodySeparationRadius: bodySeparationRadius,
    separateBugs: separateBugs
  };
})();
