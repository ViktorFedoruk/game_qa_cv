// src/bugs/behaviors.js
// Функции движения жуков: (bug, dt, cursor) => void, мутируют bug.x/bug.y
// и (для blink) bug.el.style.opacity / pointerEvents.
window.BUGS = window.BUGS || {};

window.BUGS.behaviors = (function () {
  'use strict';

  var MARGIN = 24;       // отступ от краёв viewport (§5.2)
  var BASE_SPEED = 90;   // px/s
  // Зона HUD приходит из overlay: window.BUGS.hudZone (блокнот слева, может
  // меняться при сворачивании). Раньше здесь был фиксированный правый нижний угол.
  var STEER = 4;         // 1/с: инерция доворота (плавность убегания)
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SPLIT_DRIVE = 0.7;  // с: длительность разлёта половинок (неуязвимы)
  var SPLIT_DIST = 220;   // px: дальность разлёта каждой половинки
  var SPLIT_CRUISE = 0.55;// доля пути, которую половинка летит на полной скорости
  // скорость, при которой за SPLIT_DRIVE половинка пролетает ~SPLIT_DIST
  // (полный разгон первые CRUISE, затем линейное торможение)
  var SPLIT_SPEED = SPLIT_DIST / (SPLIT_DRIVE * (SPLIT_CRUISE + (1 - SPLIT_CRUISE) / 2));

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // Прямоугольник блокнота-HUD с запасом на тень и усики.
  function inHud(x, y, pad) {
    var z = window.BUGS.hudZone;
    if (!z) return false;
    pad = pad || 0;
    return x > z.left - pad && x < z.right + pad && y > z.top - pad && y < z.bottom + pad;
  }

  function keepInBounds(bug) {
    bug.x = clamp(bug.x, MARGIN, window.innerWidth - MARGIN);
    bug.y = clamp(bug.y, MARGIN, window.innerHeight - MARGIN);

    // Блокнот-HUD занимает левый нижний угол: выталкиваем к ближайшей
    // доступной границе — вверх или вправо. Так жук не уходит под HUD.
    var z = window.BUGS.hudZone;
    if (!z) return;
    var pad = 18;
    var left = z.left - pad, right = z.right + pad, top = z.top - pad, bottom = z.bottom + pad;
    if (bug.x > left && bug.x < right && bug.y > top && bug.y < bottom) {
      var up = bug.y - top, toRight = right - bug.x;
      if (top < MARGIN) bug.x = right;
      else if (up <= toRight) bug.y = top;
      else bug.x = right;
    }
  }

  // случайная позиция внутри viewport, вне зоны блокнота-HUD
  function randomPos() {
    for (var tries = 0; tries < 30; tries++) {
      var x = MARGIN + Math.random() * (window.innerWidth - MARGIN * 2);
      var y = MARGIN + Math.random() * (window.innerHeight - MARGIN * 2);
      if (!inHud(x, y, 18)) return { x: x, y: y };
    }
    return { x: MARGIN + Math.random() * (window.innerWidth - MARGIN * 2), y: MARGIN + Math.random() * (window.innerHeight - MARGIN * 2) };
  }

  // зона карточки сайта (для «Тихони»), пересечённая с viewport.
  // Кэшируется по размеру viewport: во время игры скролл заблокирован и зона
  // статична, поэтому getBoundingClientRect() не должен вызываться каждый кадр.
  var zoneCache = null;
  var zoneW = -1, zoneH = -1;
  var zoneValid = false;

  function textZone() {
    var w = window.innerWidth, h = window.innerHeight;
    if (zoneValid && zoneW === w && zoneH === h) return zoneCache;
    zoneValid = true;
    zoneW = w; zoneH = h;
    var el = document.getElementById('siteCard');
    if (!el) { zoneCache = null; return null; }
    var r = el.getBoundingClientRect();
    var left = Math.max(r.left + MARGIN, MARGIN);
    var right = Math.min(r.right - MARGIN, w - MARGIN);
    var top = Math.max(r.top + MARGIN, MARGIN);
    var bottom = Math.min(r.bottom - MARGIN, h - MARGIN);
    zoneCache = (right - left < 40 || bottom - top < 40)
      ? null
      : { left: left, right: right, top: top, bottom: bottom };
    return zoneCache;
  }

  function bounce(bug) {
    if (bug.x <= MARGIN || bug.x >= window.innerWidth - MARGIN) bug.vx *= -1;
    if (bug.y <= MARGIN || bug.y >= window.innerHeight - MARGIN) bug.vy *= -1;
    keepInBounds(bug);
  }

  function ensureVelocity(bug) {
    if (!bug.vx && !bug.vy) {
      var a = Math.random() * Math.PI * 2;
      bug.vx = Math.cos(a) * BASE_SPEED;
      bug.vy = Math.sin(a) * BASE_SPEED;
    }
  }

  /* ---------- v44: общая карта движения и реакции на курсор ---------- */

  var cv = { x: -1000, y: -1000, vx: 0, vy: 0, valid: false };

  // Один раз за кадр (overlay.step): сглаженная скорость курсора для упреждения.
  function noteCursor(cursor, dt) {
    if (!cursor) return;
    var x = cursor.x, y = cursor.y;
    if (x < -500 || y < -500) { cv.valid = false; cv.vx = 0; cv.vy = 0; cv.x = x; cv.y = y; return; }
    if (!cv.valid) { cv.valid = true; cv.x = x; cv.y = y; cv.vx = 0; cv.vy = 0; return; }
    var dx = x - cv.x, dy = y - cv.y;
    if (dx * dx + dy * dy > 350 * 350) {
      cv.vx = 0; cv.vy = 0;            // телепорт курсора не считаем движением
    } else if (dt > 0) {
      var k = Math.min(1, dt * 16);
      cv.vx += (dx / dt - cv.vx) * k;
      cv.vy += (dy / dt - cv.vy) * k;
    }
    cv.x = x; cv.y = y;
  }

  function navm() { return window.BUGS.nav; }

  // Радиус сетки A* не меньше collisionsRadius: босс/клоны крупные и должны
  // планировать маршрут с учётом своего размера, обычные жуки остаются на 16 px.
  function navRadius(bug) {
    var ov = window.BUGS.overlay;
    return Math.max(16, (ov && ov.collisionRadius) ? ov.collisionRadius(bug) : 16);
  }

  function cursorDist(bug, cursor) {
    if (!cursor || cursor.x < -500) return 1e9;
    return Math.hypot(cursor.x - bug.x, cursor.y - bug.y);
  }

  // Упреждение: куда курсор доедет через sec секунд (не дальше 220 px).
  function cursorLead(cursor, sec) {
    var lx = cv.valid ? cv.vx * sec : 0, ly = cv.valid ? cv.vy * sec : 0;
    var len = Math.hypot(lx, ly);
    if (len > 220) { lx = lx / len * 220; ly = ly / len * 220; }
    return { x: cursor.x + lx, y: cursor.y + ly };
  }

  function setRoute(bug, pts) { bug.route = pts; bug.routeI = 0; }

  function routeTo(bug, tx, ty) {
    var n = navm();
    if (!n) return false;
    var pts = n.path(bug.x, bug.y, tx, ty, navRadius(bug));
    if (!pts || !pts.length) return false;
    setRoute(bug, pts);
    return true;
  }

  function routeToRandom(bug, minD, maxD, box) {
    var n = navm();
    if (!n) return false;
    for (var t = 0; t < 8; t++) {
      var p = n.randomPoint(bug.x, bug.y, minD, maxD, box, navRadius(bug));
      if (p && routeTo(bug, p.x, p.y)) return true;
    }
    return false;
  }

  // Точка отхода: из случайных клеток берём самую далёкую от (упредительного)
  // курсора с поправкой на длину пути, затем ведём туда A*-маршрутом.
  function escapeRoute(bug, cursor, opts) {
    opts = opts || {};
    var n = navm();
    if (!n || !cursor || cursor.x < -500) return false;
    var p = cursorLead(cursor, opts.lead != null ? opts.lead : 0.3);
    var minD = opts.minD != null ? opts.minD : 120;
    var maxD = opts.maxD != null ? opts.maxD : 420;
    var tries = opts.tries || 24;
    var penalty = opts.penalty != null ? opts.penalty : 0.25;
    var best = null, bestScore = -Infinity;
    for (var i = 0; i < tries; i++) {
      var q = n.randomPoint(bug.x, bug.y, minD, maxD, null, navRadius(bug));
      if (!q) continue;
      var score = Math.hypot(q.x - p.x, q.y - p.y) - Math.hypot(q.x - bug.x, q.y - bug.y) * penalty;
      if (score > bestScore) { bestScore = score; best = q; }
    }
    if (!best) return false;
    return routeTo(bug, best.x, best.y);
  }

  // Ведём по точкам маршрута. turn=0 — точно держим скорость, >0 — плавный
  // доворот (инерция). true — маршрут закончен.
  function followRoute(bug, dt, speed, turn) {
    var pts = bug.route;
    if (!pts || !pts.length) return true;
    var i = bug.routeI || 0;
    while (i < pts.length) {
      var p = pts[i];
      var dx = p.x - bug.x, dy = p.y - bug.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < 10) { i++; continue; }
      var tvx = dx / d * speed, tvy = dy / d * speed;
      if (turn) {
        var k = Math.min(1, turn * dt);
        bug.vx += (tvx - bug.vx) * k;
        bug.vy += (tvy - bug.vy) * k;
      } else { bug.vx = tvx; bug.vy = tvy; }
      bug.x += bug.vx * dt;
      bug.y += bug.vy * dt;
      bug.routeI = i;
      return false;
    }
    bug.route = null; bug.routeI = 0;
    return true;
  }

  function setTrail(bug, on) {
    var cur = Math.hypot(bug.vx || 0, bug.vy || 0);
    bug.trail = (on && cur > BASE_SPEED) ? Math.min(1, Math.max(0, (cur - BASE_SPEED) / (BASE_SPEED * 2))) : 0;
  }

  // Запасной ход, если карты нет или маршрут не построился: старое движение
  // по прямой с отскоком от стен (поведение не замирает).
  function legacyLinear(bug, dt) {
    ensureVelocity(bug);
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;
    bounce(bug);
  }

  // «Косметический»: неспешный чистюля. Ходит по дорожкам от точки к точке,
  // курсор замечает поздно (70 px) и коротко семенит в сторону.
  function linear(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { next: 0 });
    var dd = cursorDist(bug, cursor);
    if (dd < 70) {
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.22;
        escapeRoute(bug, cursor, { minD: 70, maxD: 220, lead: 0.12, tries: 10, penalty: 0.35 });
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.15, 0); setTrail(bug, false); return; }
      legacyLinear(bug, dt); return;
    }
    if (!bug.route) {
      if (!routeToRandom(bug, 90, 420)) { legacyLinear(bug, dt); return; }
    }
    followRoute(bug, dt, BASE_SPEED * 0.85, 0);
    setTrail(bug, false);
  }

  // «Тихоня» (tiny): живёт на карточке сайта. Дрейфует мелкими перебежками,
  // замирает, когда курсор рядом, а вплотную — срывается в дальний угол зоны.
  function routeInZone(bug, p, z) {
    var n = navm();
    if (!n) return false;
    var pts = n.path(bug.x, bug.y, p.x, p.y, navRadius(bug));
    if (!pts || !pts.length) return false;
    for (var i = 0; i < pts.length; i++) {
      var q = pts[i];
      if (q.x < z.left - 2 || q.x > z.right + 2 || q.y < z.top - 2 || q.y > z.bottom + 2) return false;
    }
    setRoute(bug, pts);
    return true;
  }

  function tinyBot(bug, dt, cursor) {
    var z = textZone();
    var n = navm();
    if (!z || !n) { legacyLinear(bug, dt); return; }
    var a = bug.ai || (bug.ai = { mode: 'drift', t: 0.6 + Math.random() * 0.8, cool: 0 });
    var dd = cursorDist(bug, cursor);

    if (a.mode === 'drift') {
      if (dd < 110) {
        a.mode = 'freeze'; a.t = 0.5 + Math.random() * 0.5;
        bug.vx = 0; bug.vy = 0; bug.route = null; bug.trail = 0;
        return;
      }
      a.t -= dt;
      if (!bug.route || a.t <= 0) {
        a.t = 1.6 + Math.random() * 1.4;
        var got = false;
        for (var k = 0; k < 12 && !got; k++) {
          var q = n.randomPoint(bug.x, bug.y, 20, 180, z, navRadius(bug));
          if (q) got = routeInZone(bug, q, z);
        }
        if (!got) { bug.vx = 0; bug.vy = 0; a.t = 0.7; return; }
      }
      if (followRoute(bug, dt, BASE_SPEED * 0.55, 0)) a.t = 0;
      return;
    }

    if (a.mode === 'freeze') {
      bug.vx = 0; bug.vy = 0; bug.route = null; bug.trail = 0;
      if (dd > 150) { a.mode = 'drift'; a.t = 0; return; }
      a.cool -= dt;
      if (dd < 62 && a.cool <= 0) {
        var best = null, bestS = -1;
        for (var j = 0; j < 16; j++) {
          var q2 = n.randomPoint(bug.x, bug.y, 30, 400, z, navRadius(bug));
          if (!q2) continue;
          var s = Math.hypot(q2.x - cursor.x, q2.y - cursor.y);
          if (s > bestS) { bestS = s; best = q2; }
        }
        if (best && routeInZone(bug, best, z)) { a.mode = 'dash'; a.t = 1.1; }
      }
      return;
    }

    // dash: короткий панический рывок в дальний уголок зоны
    a.t -= dt;
    if (!bug.route) { a.mode = 'freeze'; a.t = 0.4; return; }
    if (followRoute(bug, dt, BASE_SPEED * 1.7, 0) || a.t <= 0) {
      bug.route = null; bug.vx = 0; bug.vy = 0; a.mode = 'freeze'; a.t = 0.4; a.cool = 0.35;
    }
  }

  // Приманки (extra) — шустрые, но без собственной механики: короткий дрейф
  // по карте и побег от курсора ближе 100 px.
  function skitter(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { next: 0 });
    var dd = cursorDist(bug, cursor);
    if (dd < 100) {
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.25;
        escapeRoute(bug, cursor, { minD: 90, maxD: 300, lead: 0.2, tries: 14, penalty: 0.3 });
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.55, 0); setTrail(bug, true); return; }
    }
    if (!bug.route) { if (!routeToRandom(bug, 90, 360)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, BASE_SPEED * 1.05, 0);
    setTrail(bug, false);
  }

  function idle(bug, dt, cursor) {
    if (bug.cfg.id === 'tiny' && bug.role === 'normal') { tinyBot(bug, dt, cursor); return; }
    skitter(bug, dt, cursor);
  }

  // «Прыгун»: присел, прыгнул по маршруту, отдохнул. Курсор ближе 120 px
  // заставляет прыгнуть раньше и в сторону от курсора.
  function hop(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { phase: 'rest', t: 0.3 + Math.random() * 0.7 });
    var dd = cursorDist(bug, cursor);
    a.t -= dt;

    if (a.phase === 'rest') {
      bug.vx = 0; bug.vy = 0;
      if (dd < 120) { a.phase = 'wind'; a.t = 0.13; a.flee = true; }
      else if (a.t <= 0) { a.phase = 'wind'; a.t = 0.24 + Math.random() * 0.08; a.flee = false; }
      return;
    }
    if (a.phase === 'wind') {
      bug.vx = 0; bug.vy = 0;
      if (a.t <= 0) {
        var ok = false;
        if (a.flee) ok = escapeRoute(bug, cursor, { minD: 110, maxD: 270, lead: 0.2, tries: 18, penalty: 0.2 });
        for (var t = 0; t < 8 && !ok && !a.flee; t++) ok = routeToRandom(bug, 90, 230);
        if (ok) { a.phase = 'jump'; a.t = 1.4; }
        else { a.phase = 'rest'; a.t = 0.6; }
      }
      return;
    }
    // jump: летит по маршруту быстро, затем садится отдыхать
    if (!bug.route) { a.phase = 'rest'; a.t = 0.5; return; }
    var arrived = followRoute(bug, dt, BASE_SPEED * 3.4, 0);
    if (arrived || a.t <= 0) {
      a.phase = 'rest'; a.t = 0.5 + Math.random() * 0.55; a.flee = false;
      bug.route = null; bug.vx = 0; bug.vy = 0;
    }
  }

  // «Спящий»: спит, просыпается (по таймеру или от курсора ближе 62 px),
  // уползает по карте на новое место и снова засыпает. Уже не телепортируется.
  function sleep(bug, dt, cursor) {
    if (!bug.state) bug.state = 'asleep';
    bug.timer = (bug.timer || 0) - dt;
    var dd = cursorDist(bug, cursor);

    if (bug.state === 'asleep') {
      bug.vx = 0; bug.vy = 0;
      if (dd < 62 || bug.timer <= 0) {
        bug.state = 'awake';
        bug.timer = 4.5;
        var ok = dd < 62
          ? escapeRoute(bug, cursor, { minD: 140, maxD: 380, lead: 0.1, tries: 16, penalty: 0.3 })
          : routeToRandom(bug, 120, 380);
        if (!ok) { bug.state = 'asleep'; bug.timer = 1.5; }
      }
      return;
    }

    if (!bug.route) {
      if (!routeToRandom(bug, 120, 380)) { bug.state = 'asleep'; bug.timer = 2; return; }
      bug.timer = 4.5;
    }
    var arrived = followRoute(bug, dt, BASE_SPEED * 1.4, 0);
    if (arrived || bug.timer <= 0) {
      bug.state = 'asleep';
      bug.timer = 2.5 + Math.random() * 2.5;
      bug.route = null; bug.vx = 0; bug.vy = 0; bug.trail = 0;
    }
  }

  // «Гонщик»: кольцевая трасса вокруг стола. На прямой разгоняется, в
  // повороте инерция чуть сносит. Курсор ближе 120 px — резкий уход с трассы.
  function buildTrack(bug) {
    var n = navm();
    if (!n) return null;
    var W = window.innerWidth, H = window.innerHeight;
    var cx = W / 2, cy = H / 2;
    for (var attempt = 0; attempt < 8; attempt++) {
      var a0 = Math.random() * Math.PI * 2;
      var pts = [], ok = true, count = 4, k;
      for (k = 0; k < count; k++) {
        var ang = a0 + k * Math.PI * 2 / count;
        var p = n.nearestPoint(cx + Math.cos(ang) * W * 0.30, cy + Math.sin(ang) * H * 0.27, navRadius(bug));
        if (!p) { ok = false; break; }
        pts.push(p);
      }
      if (!ok) continue;
      for (k = 0; k < count && ok; k++) {
        var aa = pts[k], bb = pts[(k + 1) % count];
        if (!n.path(aa.x, aa.y, bb.x, bb.y, navRadius(bug))) ok = false;
      }
      if (!ok) continue;
      var best = 0, bestD = Infinity;
      for (k = 0; k < count; k++) {
        var d = Math.hypot(pts[k].x - bug.x, pts[k].y - bug.y);
        if (d < bestD) { bestD = d; best = k; }
      }
      var arr = pts.slice(best).concat(pts.slice(0, best));
      arr.push(arr.shift());        // ведём к следующей точке кольца
      return arr;
    }
    return null;
  }

  function dodge(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { leg: 0, next: 0, track: null, trackTried: false });
    var dd = cursorDist(bug, cursor);

    if (dd < 120) {
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.22;
        escapeRoute(bug, cursor, { minD: 160, maxD: 420, lead: 0.3, tries: 22, penalty: 0.2 });
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 2.4, 7); setTrail(bug, true); return; }
    }

    if (!a.trackTried) { a.trackTried = true; a.track = buildTrack(bug); }
    if (a.track) {
      if (!bug.route) {
        var dest = a.track[a.leg % a.track.length];
        a.leg++;
        routeTo(bug, dest.x, dest.y);
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.9, 7); setTrail(bug, false); return; }
    }
    if (!bug.route) routeToRandom(bug, 200, 520);
    if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.9, 7); setTrail(bug, false); }
    else legacyLinear(bug, dt);
  }

  // «Мерцающий»: виден ~0.7–1 с, пропадает на ~0.35–0.5 с. Если курсор
  // подошёл ближе 115 px — гаснет раньше и проявляется в другом месте.
  function blinkHide(bug, a, alarmed) {
    a.hidden = true;
    a.relocate = !!alarmed;
    a.t = alarmed ? 0.32 + Math.random() * 0.14 : 0.34 + Math.random() * 0.1;
    bug.vx = 0; bug.vy = 0; bug.route = null; bug.trail = 0;
    if (bug.el) { bug.el.style.opacity = '0'; bug.el.style.pointerEvents = 'none'; }
  }

  function blink(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { hidden: false, t: 0.7 + Math.random() * 0.3, relocate: false, scare: 0 });

    if (a.hidden) {
      a.t -= dt;
      bug.vx = 0; bug.vy = 0; bug.route = null;
      if (a.t <= 0) {
        if (a.relocate) {
          a.relocate = false;
          var n = navm(), best = null, bestS = -Infinity;
          for (var i = 0; i < 12; i++) {
            var q = n && n.randomPoint(bug.x, bug.y, 60, 150, null, navRadius(bug));
            if (!q) continue;
            var s = Math.hypot(q.x - cursor.x, q.y - cursor.y) - Math.hypot(q.x - bug.x, q.y - bug.y) * 0.2;
            if (s > bestS) { bestS = s; best = q; }
          }
          if (best) { bug.x = best.x; bug.y = best.y; }
        }
        a.hidden = false;
        a.t = 0.7 + Math.random() * 0.3;
        if (bug.el) { bug.el.style.opacity = '1'; bug.el.style.pointerEvents = 'auto'; }
      }
      return;
    }

    a.t -= dt;
    if (a.t <= 0) { blinkHide(bug, a, false); return; }
    // Реакция на курсор не мгновенная: сначала ~0.22 с «испуга», поэтому
    // быстрый клик успевает попасть, а задержаться рядом с ним нельзя.
    if (cursor && cursor.x > -500 && cursorDist(bug, cursor) < 115) {
      a.scare = (a.scare || 0) + dt;
      if (a.scare >= 0.22) { a.scare = 0; blinkHide(bug, a, true); return; }
    } else a.scare = 0;
    if (!bug.route) { if (!routeToRandom(bug, 70, 220)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, BASE_SPEED * 1.05, 0);
  }

  // «Ускользающий»: видит упреждение курсора, уходит по карте в самую
  // безопасную точку. Долго бежать не может: после ~2.2 с погони выдыхается
  // на секунду (скорость падает, шлейф гаснет) — это его окно.
  function flee(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { next: 0, panic: 0, tired: 0 });
    var dd = cursorDist(bug, cursor);
    var lead = cursorLead(cursor, 0.3);
    var danger = dd < 200 || Math.hypot(lead.x - bug.x, lead.y - bug.y) < 200;

    if (danger) {
      if (a.tired > 0) a.tired -= dt;
      else {
        a.panic += dt;
        if (a.panic > 2.2) { a.tired = 1.0; a.panic = 0; }
      }

      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.22 + Math.random() * 0.08;
        escapeRoute(bug, cursor, {
          minD: a.tired > 0 ? 100 : 170,
          maxD: a.tired > 0 ? 280 : 440,
          lead: a.tired > 0 ? 0.1 : 0.32,
          tries: 24, penalty: 0.22
        });
      }
      if (bug.route) {
        var spd = a.tired > 0 ? BASE_SPEED * 1.15 : BASE_SPEED * (1.85 + (dd < 80 ? 0.35 : 0));
        followRoute(bug, dt, spd, 7);
        setTrail(bug, !a.tired);
        if (bug.el) bug.el.classList.toggle('is-tired', a.tired > 0);
        return;
      }
    } else {
      a.panic = Math.max(0, a.panic - dt * 0.6);
      if (a.tired > 0) a.tired -= dt;
    }

    if (bug.el && a.tired <= 0) bug.el.classList.remove('is-tired');
    if (!bug.route) routeToRandom(bug, 140, 420);
    if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.05, 5); setTrail(bug, false); return; }
    legacyLinear(bug, dt);
  }

  // «Приманка»: притворяется сонной — замирает на 1–2 с, потом срывается
  // с места. Если курсор подошёл вплотную, убегает по карте сразу.
  function decoy(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { mode: 'walk', t: 1.2 + Math.random() * 1.2, next: 0 });
    var dd = cursorDist(bug, cursor);

    if (dd < 90) {
      a.mode = 'walk'; a.t = 1.0;
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.24;
        escapeRoute(bug, cursor, { minD: 120, maxD: 340, lead: 0.22, tries: 18, penalty: 0.28 });
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.65, 6); setTrail(bug, true); return; }
    }

    if (a.mode === 'feign') {
      bug.vx = 0; bug.vy = 0; bug.route = null; bug.trail = 0;
      a.t -= dt;
      if (a.t <= 0) { a.mode = 'walk'; a.t = 1.4 + Math.random() * 1.4; }
      return;
    }

    a.t -= dt;
    if (!bug.route) { if (!routeToRandom(bug, 70, 300)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, BASE_SPEED * 1.05, 0);
    setTrail(bug, false);
    if (a.t <= 0) { a.mode = 'feign'; a.t = 1.0 + Math.random() * 1.2; bug.vx = 0; bug.vy = 0; bug.route = null; }
  }

  // Половинки дубликата: после разлёта шныряют по карте и удирают от курсора.
  function scurry(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { next: 0 });
    var dd = cursorDist(bug, cursor);
    if (dd < 170) {
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = 0.28;
        escapeRoute(bug, cursor, { minD: 140, maxD: 330, lead: 0.2, tries: 16, penalty: 0.25 });
      }
      if (bug.route) { followRoute(bug, dt, BASE_SPEED * 1.65, 6); setTrail(bug, true); return; }
    }
    if (!bug.route) { if (!routeToRandom(bug, 80, 260)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, BASE_SPEED * 1.0, 5);
    setTrail(bug, false);
  }

  // раздвоение duplicate: половинки разлетаются в противоположные стороны;
  // пока разлетаются — неуязвимы, затем продолжают шнырять (scurry).
  function split(bug, dt, cursor) {
    var S = bug.split;
    if (!S || S.phase === 'free') { scurry(bug, dt, cursor); return; }
    S.t += dt;
    var p = Math.min(1, S.t / SPLIT_DRIVE);
    // сначала летит на полной скорости, затем плавно тормозит
    var speed = p < SPLIT_CRUISE
      ? SPLIT_SPEED
      : SPLIT_SPEED * (1 - (p - SPLIT_CRUISE) / (1 - SPLIT_CRUISE));
    bug.vx = Math.cos(S.angle) * speed;
    bug.vy = Math.sin(S.angle) * speed;
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;
    keepInBounds(bug);
    if (p >= 1) {
      S.phase = 'free';
      // приземление: половинка сразу получает живой случайный импульс,
      // чтобы не «застыла», а продолжала шнырять
      var a = Math.random() * Math.PI * 2;
      var s = 70 + Math.random() * 50;
      bug.vx = Math.cos(a) * s;
      bug.vy = Math.sin(a) * s;
      if (bug.el) {
        bug.el.classList.remove('is-split-half');
        bug.el.style.pointerEvents = 'auto';
      }
      bug.timer = 0;
    }
  }

  // ---------- Босс: трёхраундовая механика (§18.3) ----------
  // Состояние лежит в bug.boss: { round, hp, phase, spawnTimer, windowTimer,
  // stunTimer, healTimer, growTimer, scaleFrom, scaleTo, startX, startY }.
  // phase: spawning | vulnerable | stunned | healing | exploding.
  // После раунда: контузия (ореол) → лечение (HP + рост + зелёное свечение).
  var BOSS_SPEED = [1.0, 1.3, 1.6]; // множитель скорости по раундам
  var BOSS_STUN = 0.9;  // контузия (кружащийся ореол над головой), с
  var BOSS_HEAL = 3;          // лечение полное (заполнение HP + рост + волны), с
  var BOSS_HEAL_PARTIAL = 1.2; // лечение при провале окна (+1 сегмент), с
  var BOSS_GROW = 0.3;        // плавный рост перед взрывом, с
  var BOSS_WINDOW = 1.6;      // окно уязвимости (базовое), с
  var BOSS_WINDOW_MAX = 2.5;  // макс. окно (адаптивное, после серии провалов)

  // v45: история пути настоящего босса. Клоны повторяют её с запозданием
  // (лаг 0.24–0.52 с): так видно, что они подражают, а не живут сами.
  var bossHist = [];
  var bossClock = 0;
  var BOSS_HIST_MAX = 720;

  function bossResetTrail() { bossHist = []; }

  function bossHistAt(t) {
    for (var i = bossHist.length - 1; i >= 0; i--) {
      if (bossHist[i].t <= t) return bossHist[i];
    }
    return null;
  }

  // случайный угол, не под HUD (правый нижний резерв)
  function bossCorner() {
    var m = MARGIN + 60;
    var corners = [
      { x: m, y: m },                          // верхний левый
      { x: window.innerWidth - m, y: m },      // верхний правый
      { x: m, y: window.innerHeight - m }      // нижний левый
    ];
    return corners[Math.floor(Math.random() * corners.length)];
  }

  // Восстановление. recharge=true — раунд пройден (контузия → полное лечение
  // + рост); false — провал окна (сразу лечение +1 сегмента, без роста).
  function bossStartRecover(bug, recharge) {
    var B = bug.boss;
    B.recharge = !!recharge;
    if (recharge) {
      B.phase = 'stunned';
      B.stunTimer = BOSS_STUN;
      B.scaleFrom = bug.scale; // размер старого раунда (рост — на этапе лечения)
      if (bug.el) {
        bug.el.classList.remove('is-vulnerable');
        bug.el.classList.add('is-stunned');
      }
    } else {
      B.phase = 'healing';
      B.healTimer = BOSS_HEAL_PARTIAL;
      B.scaleFrom = bug.scale;
      B.scaleTo = bug.scale; // без роста
      if (bug.el) {
        bug.el.classList.remove('is-vulnerable');
        bug.el.classList.add('is-healing');
      }
    }
  }

  // удерживаем босса ближе к центру игровой зоны (не у краёв и не под HUD)
  function keepBossCentered(bug) {
    var cx = window.innerWidth / 2;
    var cy = window.innerHeight / 2;
    var rx = window.innerWidth * 0.30;
    var ry = window.innerHeight * 0.28;
    var minX = cx - rx, maxX = cx + rx;
    var minY = cy - ry, maxY = cy + ry;
    var hz = window.BUGS.hudZone;
    if (hz && bug.y > hz.top) minX = Math.max(minX, hz.right + 16); // не под блокнотом-HUD
    if (bug.x <= minX || bug.x >= maxX) bug.vx *= -1;
    if (bug.y <= minY || bug.y >= maxY) bug.vy *= -1;
    bug.x = clamp(bug.x, minX, maxX);
    bug.y = clamp(bug.y, minY, maxY);
  }

  // начало нового окна уязвимости
  function startWindow(bug) {
    var B = bug.boss;
    B.phase = 'vulnerable';
    // адаптивное окно: 2 провала подряд → +0.4с, ещё раз → +0.5с (макс 2.5с)
    var d = BOSS_WINDOW;
    if (B.failStreak >= 2) d += 0.4;
    if (B.failStreak >= 3) d += 0.5;
    B.windowTimer = Math.min(d, BOSS_WINDOW_MAX);
    // v54: новое окно — начинаем маршрут заново (паника/усталость живут в bug.ai).
    bug.route = null; bug.routeI = 0; bug.timer = 0;
    if (bug.ai) bug.ai.next = 0;
    if (bug.el) bug.el.classList.add('is-vulnerable');
  }

  // v54: умный босс. В уязвимости он ведёт себя как «ускользающий»: видит
  // упреждение курсора (0.3 с), уходит A*-маршрутом в безопасную точку, а
  // после 2.2 с непрерывной погони выдыхается на секунду (is-tired). Скорость
  // растёт по раундам (BOSS_SPEED), как у гонщика; окно и HP не меняются.
  function bossVulnerable(bug, dt, cursor) {
    var B = bug.boss;
    var mult = BOSS_SPEED[B.round - 1] || 1.0;
    var a = bug.ai || (bug.ai = { next: 0, panic: 0, tired: 0, round: B.round });
    if (a.round !== B.round) {
      a.round = B.round; a.next = 0; a.panic = 0; a.tired = 0;
      bug.route = null; bug.routeI = 0;
    }

    if (REDUCED) {
      // reduced-motion: без реакции на курсор — прежний лёгкий дрейф.
      bug.timer = (bug.timer || 0) - dt;
      if (bug.timer <= 0) {
        bug.timer = 2.5 + Math.random() * 3.5;
        var ra = Math.random() * Math.PI * 2;
        var rs = (8 + Math.random() * 32) * mult;
        bug.vx = Math.cos(ra) * rs;
        bug.vy = Math.sin(ra) * rs;
        if (Math.random() < 0.15) { bug.vx = 0; bug.vy = 0; }
      }
      bug.x += bug.vx * dt;
      bug.y += bug.vy * dt;
      keepBossCentered(bug);
      return;
    }

    var dd = cursorDist(bug, cursor);
    var hasCursor = !!cursor && cursor.x > -500;
    var lead = hasCursor ? cursorLead(cursor, 0.3) : null;
    var danger = hasCursor && (dd < 210 || Math.hypot(lead.x - bug.x, lead.y - bug.y) < 210);

    if (danger) {
      if (a.tired > 0) a.tired -= dt;
      else {
        a.panic += dt;
        if (a.panic > 2.2) { a.tired = 1.0; a.panic = 0; }
      }
      a.next -= dt;
      if (!bug.route || a.next <= 0) {
        a.next = a.tired > 0 ? 0.34 : 0.22 + Math.random() * 0.08;
        escapeRoute(bug, cursor, {
          minD: a.tired > 0 ? 90 : 170,
          maxD: a.tired > 0 ? 280 : 440,
          lead: a.tired > 0 ? 0.1 : 0.32,
          tries: 24, penalty: 0.22
        });
      }
      if (bug.route) {
        var spd = BASE_SPEED * (a.tired > 0 ? 0.95 : 1.45) * mult;
        if (dd < 80 && a.tired <= 0) spd *= 1.08; // короткий рывок, если курсор совсем рядом
        followRoute(bug, dt, spd, 7);
        setTrail(bug, a.tired <= 0);
        if (bug.el) bug.el.classList.toggle('is-tired', a.tired > 0);
        return;
      }
      // Запасной ход, если карты/маршрута нет — прямой уворот по-старому.
      var rdx = bug.x - cursor.x, rdy = bug.y - cursor.y;
      var rd = Math.sqrt(rdx * rdx + rdy * rdy) || 1;
      var rsc = BASE_SPEED * 1.05 * mult;
      bug.vx = rdx / rd * rsc; bug.vy = rdy / rd * rsc;
      bug.x += bug.vx * dt; bug.y += bug.vy * dt;
      keepBossCentered(bug);
      return;
    }

    a.panic = Math.max(0, a.panic - dt * 0.6);
    if (a.tired > 0) a.tired -= dt;
    if (bug.el && a.tired <= 0) bug.el.classList.remove('is-tired');

    if (!bug.route) routeToRandom(bug, 90, 360);
    if (bug.route) {
      followRoute(bug, dt, BASE_SPEED * 0.58 * mult, 5);
      setTrail(bug, false);
      return;
    }

    // Fallback — прежний ленивый дрейф, если маршрут не построился.
    bug.timer = (bug.timer || 0) - dt;
    if (bug.timer <= 0) {
      bug.timer = 2.5 + Math.random() * 3.5; // 2.5–6с в одном направлении
      var ang = Math.random() * Math.PI * 2;
      var sp = (8 + Math.random() * 32) * mult;
      bug.vx = Math.cos(ang) * sp;
      bug.vy = Math.sin(ang) * sp;
      if (Math.random() < 0.15) { bug.vx = 0; bug.vy = 0; }
    }
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;
    keepBossCentered(bug);
  }

  // v47: есть ли на столе живые копии босса
  function bossClonesAlive() {
    var ov = window.BUGS.overlay;
    if (!ov || !ov.getBugs) return false;
    var bs = ov.getBugs();
    for (var i = 0; i < bs.length; i++) if (bs[i].role === 'clone') return true;
    return false;
  }

  // v47: общий присед-прыжок (ускользание). Его же используют клоны как имитацию.
  // При клонах на экране вызывается из истечения окна БЕЗ лечения и heal-анимации.
  function bossBeginJump(bug, cursor) {
    var B = bug.boss;
    var ddx, ddy;
    if (cursor && Math.random() >= 0.3) {
      // прочь от курсора с лёгким случайным доворотом
      ddx = bug.x - cursor.x;
      ddy = bug.y - cursor.y;
      var dd = Math.hypot(ddx, ddy);
      if (dd < 8) { ddx = 1; ddy = 0; dd = 1; }
      var jang = Math.atan2(ddy, ddx) + (Math.random() * 2 - 1) * 0.6;
      ddx = Math.cos(jang);
      ddy = Math.sin(jang);
    } else {
      var ra = Math.random() * Math.PI * 2;
      ddx = Math.cos(ra);
      ddy = Math.sin(ra);
    }
    B.jumpX = ddx;
    B.jumpY = ddy;
    B.phase = 'crouching';
    B.crouchTimer = 0.18;
    if (bug.el) { bug.el.classList.remove('is-vulnerable', 'is-healing'); bug.el.classList.add('is-crouching'); }
    if (bug.barsEl) bug.barsEl.classList.remove('recharging');
  }

  function boss(bug, dt, cursor) {
    var B = bug.boss;
    if (!B) { bounce(bug); return; } // защитный фолбэк

    bossClock += dt;
    bossHist.push({ x: bug.x, y: bug.y, t: bossClock });
    if (bossHist.length > BOSS_HIST_MAX) bossHist.shift();

    // v45: анимация деления (0.95 с). В это время босс неподвижен и не уязвим;
    // по окончании behaviors ставит флаг repReady, а overlay создаёт клонов.
    if (B.phase === 'replicating') {
      B.repTimer -= dt;
      bug.vx = 0; bug.vy = 0;
      if (B.repDur > 0) {
        var rp = 1 - Math.max(0, B.repTimer) / B.repDur;
        var re = rp * rp * (3 - 2 * rp);
        bug.scale = B.scaleFrom + (B.scaleTo - B.scaleFrom) * re;
      }
      if (B.repTimer <= 0) B.repReady = true;
      return;
    }

    if (B.phase === 'spawning') {
      B.spawnTimer -= dt;
      if (REDUCED || B.spawnTimer <= 0) {
        bug.x = B.targetX; bug.y = B.targetY;
        if (bug.el) bug.el.classList.remove('is-spawning');
        startWindow(bug);
      } else {
        // выползает из угла за 0.7с (ease in-out)
        var p = 1 - B.spawnTimer / 0.7;
        var e = p * p * (3 - 2 * p);
        bug.x = B.startX + (B.targetX - B.startX) * e;
        bug.y = B.startY + (B.targetY - B.startY) * e;
      }
      return;
    }

    if (B.phase === 'vulnerable') {
      B.windowTimer -= dt;

      // окно истекло — провал.
      if (B.windowTimer <= 0) {
        B.failStreak++; // серия провалов (для адаптивного окна)
        if (bossClonesAlive()) {
          // v47: пока на экране копии, оригинал не лечится и не показывает
          // heal-анимацию (она выдавала настоящего). Вместо лечения — такой же
          // присед-прыжок, как у клонов, затем новое окно. HP не растёт.
          bossBeginJump(bug, cursor);
          return;
        }
        // v53: лечим и показываем heal-анимацию только когда есть что восстановить.
        // При полной шкале (hp === 0) пропуск окна — только прыжок и новое окно.
        if (B.hp > 0 && B.hp < 3) {
          var si = 3 - B.hp; // индекс восстанавливаемого сегмента (первый пустой)
          B.hp--;
          B.barsDirty = true;
          B.healSeg = si;
          if (bug.hpEl && bug.hpEl.children[si]) bug.hpEl.children[si].classList.add('recovering');
          bossStartRecover(bug, false); // регенерация + прыжок
          return;
        }
        bossBeginJump(bug, cursor); // восстанавливать нечего — без healing-анимации
        return;
      }

      bossVulnerable(bug, dt, cursor); // дрейф
      return;
    }

    if (B.phase === 'stunned') {
      // контузия: стоит на месте, над головой кружащийся ореол
      B.stunTimer -= dt;
      bug.vx = 0; bug.vy = 0;
      if (B.stunTimer <= 0) {
        B.phase = 'healing';
        B.healTimer = BOSS_HEAL;
        if (bug.el) { bug.el.classList.remove('is-stunned'); bug.el.classList.add('is-healing'); }
        if (bug.barsEl) bug.barsEl.classList.add('recharging');
      }
      return;
    }

    if (B.phase === 'healing') {
      // лечение: плавный рост + заполнение HP + сходящиеся волны
      B.healTimer -= dt;
      var hp = 1 - Math.max(0, B.healTimer) / BOSS_HEAL; // 0..1
      var he = hp * hp * (3 - 2 * hp); // ease in-out
      bug.scale = B.scaleFrom + (B.scaleTo - B.scaleFrom) * he;
      bug.vx = 0; bug.vy = 0;
      if (B.healTimer <= 0) {
        bug.scale = B.scaleTo;
        if (B.recharge) {
          B.hp = 0; // полный реген (раунд добит): снять «пустые» сегменты
          if (bug.hpEl) {
            var segs = bug.hpEl.children;
            for (var k = 0; k < segs.length; k++) segs[k].classList.remove('empty');
          }
        } else if (B.healSeg !== undefined && bug.hpEl && bug.hpEl.children[B.healSeg]) {
          bug.hpEl.children[B.healSeg].classList.remove('recovering');
        }
        B.recharge = false;
        bossBeginJump(bug, cursor);
      }
      return;
    }

    if (B.phase === 'crouching') {
      // приседание перед прыжком (сжатие тела через is-crouching)
      B.crouchTimer -= dt;
      bug.vx = 0; bug.vy = 0;
      if (B.crouchTimer <= 0) {
        var roundMult = [1.0, 1.2, 1.5][B.round - 1] || 1.0; // дальше с ростом раунда
        var burst = (430 + Math.random() * 180) * roundMult; // прыжок с разной дальностью
        bug.vx = B.jumpX * burst;
        bug.vy = B.jumpY * burst;
        B.phase = 'jumping';
        B.jumpTimer = 0.5;
        if (bug.el) bug.el.classList.remove('is-crouching');
      }
      return;
    }

    if (B.phase === 'jumping') {
      // прыжок: летит по инерции (ножки поджаты через is-airborne), неуязвим
      B.jumpTimer -= dt;
      bug.x += bug.vx * dt;
      bug.y += bug.vy * dt;
      keepBossCentered(bug);
      if (B.jumpTimer <= 0) {
        bug.timer = 0; // сразу новый случайный курс движения
        startWindow(bug);
      }
      return;
    }

    // exploding: плавный рост до взрыва (убирается из overlay)
    if (B.growTimer > 0) {
      B.growTimer -= dt;
      var gp = 1 - Math.max(0, B.growTimer) / BOSS_GROW;
      var ge = gp * gp * (3 - 2 * gp);
      bug.scale = B.scaleFrom + (B.scaleTo - B.scaleFrom) * ge;
    }
    bug.vx = 0; bug.vy = 0;
  }

  // v45: клон босса. Внешне неотличим, но путь повторяет за оригиналом с
  // запозданием 0.24–0.52 с, а «атаку» (присед → прыжок) лишь имитирует.
  function bossClone(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = {
      lag: 0.24 + Math.random() * 0.28,
      attacky: Math.random() < 0.6,
      next: 1.2 + Math.random() * 2.4,
      phase: 'drift',
      t: 0,
      dir: Math.random() * Math.PI * 2,
      dirT: 0
    });
    var wave = bug.cloneWave || 2;
    var mult = BOSS_SPEED[wave - 1] || 1.3;

    if (a.phase === 'crouch') {
      a.t -= dt;
      bug.vx = 0; bug.vy = 0;
      if (a.t <= 0) {
        a.phase = 'jump';
        a.t = 0.5;
        var burst = (430 + Math.random() * 180) * (wave === 3 ? 1.5 : 1.2) * 0.86;
        bug.vx = Math.cos(a.dir) * burst;
        bug.vy = Math.sin(a.dir) * burst;
        if (bug.el) bug.el.classList.remove('is-crouching');
      }
      return;
    }
    if (a.phase === 'jump') {
      a.t -= dt;
      bug.x += bug.vx * dt;
      bug.y += bug.vy * dt;
      keepBossCentered(bug);
      if (a.t <= 0) {
        a.phase = 'drift';
        a.next = 2.5 + Math.random() * 2.5;
        bug.vx *= 0.3; bug.vy *= 0.3;
      }
      return;
    }

    a.next -= dt;
    if (a.attacky && a.next <= 0) {
      a.phase = 'crouch'; a.t = 0.18; a.next = 3 + Math.random() * 2.5;
      if (cursor && cursor.x > -500) {
        a.dir = Math.atan2(cursor.y - bug.y, cursor.x - bug.x) + (Math.random() * 2 - 1) * 0.5;
      } else {
        a.dir = Math.random() * Math.PI * 2;
      }
      bug.vx = 0; bug.vy = 0;
      if (bug.el) bug.el.classList.add('is-crouching');
      return;
    }

    var tvx = 0, tvy = 0;
    var tgt = bossHistAt(bossClock - a.lag);
    if (tgt) {
      var dx = tgt.x - bug.x, dy = tgt.y - bug.y;
      var d = Math.hypot(dx, dy);
      if (d > 12) {
        var sp = Math.min(60 * mult, d * 2.2);
        tvx = dx / d * sp; tvy = dy / d * sp;
      }
    } else {
      a.dirT -= dt;
      if (a.dirT <= 0) { a.dirT = 0.6 + Math.random() * 0.9; a.dir = Math.random() * Math.PI * 2; }
      tvx = Math.cos(a.dir) * 46 * mult;
      tvy = Math.sin(a.dir) * 46 * mult;
    }

    if (cursor && cursor.x > -500) {
      var cdx = bug.x - cursor.x, cdy = bug.y - cursor.y;
      var cd2 = cdx * cdx + cdy * cdy;
      if (cd2 < 110 * 110) {
        var cd = Math.sqrt(cd2) || 1;
        tvx = cdx / cd * 72 * mult;
        tvy = cdy / cd * 72 * mult;
      }
    }

    var k = Math.min(1, dt * 3.5);
    bug.vx += (tvx - bug.vx) * k;
    bug.vy += (tvy - bug.vy) * k;
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;
    keepBossCentered(bug);
  }

  return {
    noteCursor: noteCursor,
    linear: linear,
    idle: idle,
    hop: hop,
    sleep: sleep,
    dodge: dodge,
    blink: blink,
    split: split,    // обычный duplicate — idle; половинки в разлёте — split
    flee: flee,
    decoy: decoy,    // притворно-сонный, с рывком от курсора
    boss: boss,      // три волны: Original → Replication → финал
    bossClone: bossClone, // v45: клон босса
    bossStartWindow: startWindow,
    bossResetTrail: bossResetTrail,
    bossStartRecover: bossStartRecover,
    bossCorner: bossCorner,
    randomPos: randomPos,
    textZone: textZone
  };
})();
