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

  function setRoute(bug, pts, gx, gy) {
    bug.route = pts; bug.routeI = 0;
    bug.routeGoal = gx != null ? { x: gx, y: gy } : null;
    bug._routeCheckT = 0.1;
  }

  function clearRoute(bug) {
    bug.route = null; bug.routeI = 0; bug.routeGoal = null;
  }

  function allBugs() {
    var ov = window.BUGS.overlay;
    return ov && ov.getBugs ? ov.getBugs() : null;
  }

  function neighborActive(o, self) {
    return o && o !== self && !o.dead && !(o.ai && o.ai.hidden) &&
      !(o.split && o.split.phase === 'driving') &&
      !(o.boss && (o.boss.phase === 'spawning' || o.boss.phase === 'exploding'));
  }

  function crowdCost(qx, qy, self, list, withPath) {
    if (!list) return 0;
    var cost = 0, bx = self.x, by = self.y;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!neighborActive(o, self)) continue;
      var dx = o.x - qx, dy = o.y - qy, d2 = dx * dx + dy * dy;
      if (d2 < 62500) {
        var t = 1 - Math.sqrt(d2) / 250;
        cost += 210 * t * t;
      }
      if (o.route && o.route.length) {
        var g = o.routeGoal || o.route[o.route.length - 1];
        var gdx = g.x - qx, gdy = g.y - qy, gd2 = gdx * gdx + gdy * gdy;
        if (gd2 < 19600) cost += 45 + 145 * (1 - Math.sqrt(gd2) / 140);
      }
      if (withPath) {
        var minD2 = Infinity;
        for (var s = 1; s <= 4; s++) {
          var k = s * 0.2;
          var px = bx + (qx - bx) * k - o.x, py = by + (qy - by) * k - o.y;
          var pd2 = px * px + py * py;
          if (pd2 < minD2) minD2 = pd2;
        }
        if (minD2 < 7225) cost += (85 - Math.sqrt(minD2)) * 1.6;
      }
    }
    return cost;
  }

  function stepLineClear(n, x0, y0, x1, y1, bodyR, nr) {
    if (!n) return true;
    if (n.lineClear(x0, y0, x1, y1, bodyR)) return true;
    var mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
    return !!(n.passable && n.passable(x1, y1, nr) && n.passable(mx, my, bodyR));
  }

  function chooseUnstickDir(bug, baseAngle, list, bodyR, nr) {
    var n = navm();
    var offs = UNSTICK_OFFS;
    var bestDX = -Math.sin(baseAngle), bestDY = Math.cos(baseAngle), bestS = -Infinity;
    for (var i = 0; i < offs.length; i++) {
      var a = baseAngle + offs[i];
      var ux = Math.cos(a), uy = Math.sin(a);
      var ex = bug.x + ux * 52, ey = bug.y + uy * 52;
      if (ex < 28 || ey < 28 || ex > window.innerWidth - 28 || ey > window.innerHeight - 28) continue;
      var clearLine = !!(n && n.lineClear(bug.x, bug.y, ex, ey, bodyR));
      var minD = 180;
      for (var j = 0; list && j < list.length; j++) {
        var o = list[j];
        if (!neighborActive(o, bug)) continue;
        var d = Math.hypot(o.x - ex, o.y - ey);
        if (d < minD) minD = d;
      }
      var s = minD - Math.abs(offs[i]) * 12 + (clearLine ? 0 : -10000);
      if (cv.valid && Math.hypot(cv.x - bug.x, cv.y - bug.y) < 320) {
        s += Math.min(420, Math.hypot(ex - cv.x, ey - cv.y)) * 1.4;
      }
      if (s > bestS) { bestS = s; bestDX = ux; bestDY = uy; }
    }
    bug._unstickDX = bestDX; bug._unstickDY = bestDY;
  }

  var UNSTICK_OFFS = [0, 0.7854, -0.7854, 1.5708, -1.5708, 2.3562, -2.3562, 3.1416];

  function unstickFollow(bug, dt, speed, list, bodyR, nr) {
    bug._unstickT -= dt;
    if (bug._unstickT <= 0) {
      bug._unstickT = 0; clearRoute(bug); bug._mcT = 0; bug._mcX = bug.x; bug._mcY = bug.y;
      return true;
    }
    var ux = bug._unstickDX || 1, uy = bug._unstickDY || 0;
    var n = navm();
    if (!stepLineClear(n, bug.x, bug.y, bug.x + ux * 34, bug.y + uy * 34, bodyR, nr)) {
      chooseUnstickDir(bug, Math.atan2(uy, ux), list, bodyR, nr);
      ux = bug._unstickDX; uy = bug._unstickDY;
    }
    var sp = speed * 0.88;
    var tvx = ux * sp, tvy = uy * sp, k = Math.min(1, 12 * dt);
    bug.vx = (bug.vx || 0) + (tvx - bug.vx) * k;
    bug.vy = (bug.vy || 0) + (tvy - bug.vy) * k;
    var vsp = Math.hypot(bug.vx, bug.vy);
    if (vsp > speed && vsp > 0) { bug.vx *= speed / vsp; bug.vy *= speed / vsp; }
    bug.x += bug.vx * dt; bug.y += bug.vy * dt;
    return false;
  }

  function routeTo(bug, tx, ty) {
    var n = navm();
    if (!n) return false;
    var pts = n.path(bug.x, bug.y, tx, ty, navRadius(bug));
    if (!pts || !pts.length) return false;
    setRoute(bug, pts, tx, ty);
    return true;
  }

  function routeToRandom(bug, minD, maxD, box) {
    var n = navm();
    if (!n || bug._unstickT > 0) return false;
    var nr = navRadius(bug), list = allBugs();
    var cands = [];
    for (var t = 0; t < 14; t++) {
      var p = n.randomPoint(bug.x, bug.y, minD, maxD, box, nr);
      if (p) cands.push({ x: p.x, y: p.y, s: crowdCost(p.x, p.y, bug, list, false) });
    }
    cands.sort(function (a, b) { return a.s - b.s; });
    for (var i = 0; i < cands.length && i < 4; i++) {
      if (routeTo(bug, cands[i].x, cands[i].y)) return true;
    }
    return false;
  }

  // Точка отхода: удаление от курсора с поправкой на соседей и занятость
  // коридора; A* вызывается только для лучших кандидатов.
  function escapeRoute(bug, cursor, opts) {
    if (bug._unstickT > 0) return false;
    opts = opts || {};
    var n = navm();
    if (!n || !cursor || cursor.x < -500) return false;
    var p = cursorLead(cursor, opts.lead != null ? opts.lead : 0.3);
    var minD = opts.minD != null ? opts.minD : 120;
    var maxD = opts.maxD != null ? opts.maxD : 420;
    var tries = opts.tries || 24;
    var penalty = opts.penalty != null ? opts.penalty : 0.25;
    var nr = navRadius(bug), list = allBugs();
    var cands = [];
    for (var i = 0; i < tries; i++) {
      var q = n.randomPoint(bug.x, bug.y, minD, maxD, null, nr);
      if (!q) continue;
      var score = Math.hypot(q.x - p.x, q.y - p.y) - Math.hypot(q.x - bug.x, q.y - bug.y) * penalty -
        crowdCost(q.x, q.y, bug, list, true) * (bug.boss ? 0.15 : 0.85);
      cands.push({ x: q.x, y: q.y, s: score });
    }
    cands.sort(function (a, b) { return b.s - a.s; });
    var maxAStar = bug.boss ? 10 : 4;
    for (var k = 0; k < cands.length && k < maxAStar; k++) {
      if (routeTo(bug, cands[k].x, cands[k].y)) return true;
    }
    return false;
  }

  function pointNearNeighbor(px, py, self, list) {
    for (var i = 0; list && i < list.length; i++) {
      var o = list[i];
      if (!neighborActive(o, self)) continue;
      var dx = o.x - px, dy = o.y - py, d2 = dx * dx + dy * dy;
      var lim = ((o.vx || 0) * (o.vx || 0) + (o.vy || 0) * (o.vy || 0)) < 1600 ? 34 : 25;
      if (d2 < lim * lim) return true;
    }
    return false;
  }

  var AV_OUT = [0, 0];
  function avoidSum(bug, ux, uy, list, side, avoidR, out) {
    var ax = 0, ay = 0;
    for (var i = 0; list && i < list.length; i++) {
      var o = list[i];
      if (!neighborActive(o, bug)) continue;
      var dx = o.x - bug.x, dy = o.y - bug.y, d2 = dx * dx + dy * dy;
      if (d2 >= avoidR * avoidR || d2 < 1) continue;
      var d = Math.sqrt(d2), fx = dx / d, fy = dy / d;
      var ahead = fx * ux + fy * uy;
      if (ahead < 0.05) continue;
      var w = (1 - d / avoidR) * ahead;
      ax += (-uy * side - fx * 0.6) * w;
      ay += (ux * side - fy * 0.6) * w;
    }
    out[0] = ax; out[1] = ay;
  }

  // Ведём по точкам маршрута с локальным обходом соседей, проверкой видимости
  // точки после внешних сдвигов и выходом из буксовки. turn=0 — без жёсткого рывка вектора.
  function followRoute(bug, dt, speed, turn) {
    var n = navm(), list = allBugs(), ov = window.BUGS.overlay;
    var bodyR = ov && ov.bodySeparationRadius ? ov.bodySeparationRadius(bug) : 22;
    var nr = navRadius(bug);
    if (bug._unstickT > 0) return unstickFollow(bug, dt, speed, list, bodyR, nr);
    var pts = bug.route;
    if (!pts || !pts.length) return true;
    var i = bug.routeI || 0;
    if (i >= pts.length) { clearRoute(bug); return true; }

    if (bug.routeGoal && n) {
      bug._routeCheckT = (bug._routeCheckT == null ? 0.1 : bug._routeCheckT) - dt;
      if (bug._routeCheckT <= 0) {
        bug._routeCheckT = 0.09 + Math.random() * 0.03;
        var cp = pts[i];
        if (!n.lineClear(bug.x, bug.y, cp.x, cp.y, nr)) {
          var goal = bug.routeGoal, goalD = Math.hypot(goal.x - cp.x, goal.y - cp.y), foundI = -1;
          for (var j = i + 1; j < pts.length && j <= i + 6; j++) {
            var np = pts[j];
            if (Math.hypot(goal.x - np.x, goal.y - np.y) < goalD &&
                n.lineClear(bug.x, bug.y, np.x, np.y, nr)) { foundI = j; break; }
          }
          if (foundI >= 0) { i = foundI; bug.routeI = i; }
          else {
            var gx = goal.x, gy = goal.y;
            if (routeTo(bug, gx, gy)) { pts = bug.route; i = bug.routeI || 0; }
            else { clearRoute(bug); bug.vx = 0; bug.vy = 0; return true; }
          }
        }
      }
    }

    var skipNear = Math.max(16, bodyR * 0.9);
    while (i < pts.length) {
      var p = pts[i];
      var dx = p.x - bug.x, dy = p.y - bug.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < 10) { i++; continue; }
      if (i < pts.length - 1 && n) {
        if (d < skipNear || (d < 140 && pointNearNeighbor(p.x, p.y, bug, list))) {
          var np2 = pts[i + 1];
          if (n.lineClear(bug.x, bug.y, np2.x, np2.y, nr)) { i++; continue; }
        }
      } else if (i === pts.length - 1 && d < 42 && pointNearNeighbor(p.x, p.y, bug, list)) {
        clearRoute(bug);
        bug._mcT = 0; bug._mcX = null;
        if (!bug.boss && !(bug._unstickT > 0)) {
          bug._unstickT = 0.4 + Math.random() * 0.15;
          chooseUnstickDir(bug, Math.atan2(dy, dx), list, bodyR, nr);
          unstickFollow(bug, dt, speed, list, bodyR, nr);
        } else { bug.vx *= 0.4; bug.vy *= 0.4; }
        return true;
      }
      var ux = dx / d, uy = dy / d;
      var avoidR = Math.min(130, Math.max(92, speed * 0.55 + bodyR));
      var committed = (bug._avoidSideT || 0) > 0;
      var side = committed ? (bug._avoidSide || 1) : (bug._avoidSide || 1);
      bug._avoidSideT = Math.max(0, (bug._avoidSideT || 0) - dt);
      avoidSum(bug, ux, uy, list, side, avoidR, AV_OUT);
      var dirX = ux + AV_OUT[0] * 1.3, dirY = uy + AV_OUT[1] * 1.3;
      var dl = Math.hypot(dirX, dirY) || 1;
      dirX /= dl; dirY /= dl;
      var probe = Math.min(36, Math.max(20, speed * 0.2)), sideClear = true;
      if (AV_OUT[0] !== 0 || AV_OUT[1] !== 0) {
        sideClear = stepLineClear(n, bug.x, bug.y, bug.x + dirX * probe, bug.y + dirY * probe, bodyR, nr);
        if (!sideClear && !committed) {
          avoidSum(bug, ux, uy, list, -side, avoidR, AV_OUT);
          dirX = ux + AV_OUT[0] * 1.3; dirY = uy + AV_OUT[1] * 1.3;
          dl = Math.hypot(dirX, dirY) || 1; dirX /= dl; dirY /= dl;
          side = -side;
          sideClear = stepLineClear(n, bug.x, bug.y, bug.x + dirX * probe, bug.y + dirY * probe, bodyR, nr);
        }
        bug._avoidSide = side; bug._avoidSideT = 0.65;
      }
      var align = dirX * ux + dirY * uy;
      var spd = speed * (align < 1 ? Math.max(0.5, 0.45 + align * 0.55) : 1);
      if (!sideClear && committed) spd *= 0.45;
      var tvx = dirX * spd, tvy = dirY * spd;
      var k = Math.min(1, (turn > 0 ? turn : 13) * dt);
      bug.vx = (bug.vx || 0) + (tvx - bug.vx) * k;
      bug.vy = (bug.vy || 0) + (tvy - bug.vy) * k;
      var vsp = Math.hypot(bug.vx, bug.vy);
      if (vsp > speed && vsp > 0) { bug.vx *= speed / vsp; bug.vy *= speed / vsp; }
      bug.x += bug.vx * dt;
      bug.y += bug.vy * dt;
      bug.routeI = i;

      if (bug.routeGoal && speed > 25 && dt > 0 && !bug.boss) {
        var goalNow = bug.routeGoal;
        if (Math.hypot(goalNow.x - bug.x, goalNow.y - bug.y) > 20) {
          if (bug._mcX == null) { bug._mcX = bug.x; bug._mcY = bug.y; bug._mcLX = bug.x; bug._mcLY = bug.y; bug._mcT = 0; bug._mcPath = 0; }
          bug._mcPath = (bug._mcPath || 0) + Math.hypot(bug.x - bug._mcLX, bug.y - bug._mcLY);
          bug._mcLX = bug.x; bug._mcLY = bug.y;
          bug._mcT = (bug._mcT || 0) + dt;
          if (bug._mcT >= 0.34) {
            var net = Math.hypot(bug.x - bug._mcX, bug.y - bug._mcY);
            var mPath = bug._mcPath || 0;
            bug._mcX = bug.x; bug._mcY = bug.y; bug._mcT = 0; bug._mcPath = 0;
            if (net < 8) {
              clearRoute(bug);
              bug._unstickT = 0.45 + Math.random() * 0.15;
              chooseUnstickDir(bug, Math.atan2(dy, dx), list, bodyR, nr);
              unstickFollow(bug, dt, speed, list, bodyR, nr);
            }
          }
        } else { bug._mcT = 0; bug._mcX = bug.x; bug._mcY = bug.y; bug._mcLX = bug.x; bug._mcLY = bug.y; bug._mcPath = 0; }
      }
      return false;
    }
    clearRoute(bug);
    return true;
  }

  function setTrail(bug, on) {
    var cur = Math.hypot(bug.vx || 0, bug.vy || 0);
    bug.trail = (on && cur > BASE_SPEED) ? Math.min(1, Math.max(0, (cur - BASE_SPEED) / (BASE_SPEED * 2))) : 0;
  }

  // Запасной ход, если карты нет или маршрут не построился: старое движение
  // по прямой с отскоком от стен (поведение не замирает).
  function legacyLinear(bug, dt) {
    if (bug._unstickT > 0) {
      var ov = window.BUGS.overlay;
      var bodyR = ov && ov.bodySeparationRadius ? ov.bodySeparationRadius(bug) : 22;
      var sp = Math.max(BASE_SPEED, Math.hypot(bug.vx || 0, bug.vy || 0));
      unstickFollow(bug, dt, sp, allBugs(), bodyR, navRadius(bug));
      keepInBounds(bug);
      return;
    }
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
    setRoute(bug, pts, p.x, p.y);
    return true;
  }

  function tinyBot(bug, dt, cursor) {
    if (bug._unstickT > 0) { followRoute(bug, dt, BASE_SPEED * 0.8, 0); return; }
    var z = textZone();
    var n = navm();
    if (!z || !n) { legacyLinear(bug, dt); return; }
    var a = bug.ai || (bug.ai = { mode: 'drift', t: 0.6 + Math.random() * 0.8, cool: 0 });
    var dd = cursorDist(bug, cursor);

    if (a.mode === 'drift') {
      if (dd < 110) {
        a.mode = 'freeze'; a.t = 0.5 + Math.random() * 0.5;
        bug.vx = 0; bug.vy = 0; clearRoute(bug); bug.trail = 0;
        return;
      }
      a.t -= dt;
      if (!bug.route || a.t <= 0) {
        a.t = 1.6 + Math.random() * 1.4;
        var nr = navRadius(bug), list = allBugs(), cands = [];
        for (var k = 0; k < 14; k++) {
          var q = n.randomPoint(bug.x, bug.y, 20, 180, z, nr);
          if (q) cands.push({ x: q.x, y: q.y, s: crowdCost(q.x, q.y, bug, list, false) * 0.85 });
        }
        cands.sort(function (c1, c2) { return c1.s - c2.s; });
        var got = false;
        for (var ci = 0; ci < cands.length && ci < 4 && !got; ci++) {
          got = routeInZone(bug, cands[ci], z);
        }
        if (!got) { bug.vx = 0; bug.vy = 0; clearRoute(bug); a.t = 0.7; return; }
      }
      if (followRoute(bug, dt, BASE_SPEED * 0.55, 0)) a.t = 0;
      return;
    }

    if (a.mode === 'freeze') {
      bug.vx = 0; bug.vy = 0; clearRoute(bug); bug.trail = 0; bug._unstickT = 0;
      if (dd > 150) { a.mode = 'drift'; a.t = 0; return; }
      a.cool -= dt;
      if (dd < 62 && a.cool <= 0) {
        var best = null, bestS = -1, nr2 = navRadius(bug), list2 = allBugs();
        for (var j = 0; j < 16; j++) {
          var q2 = n.randomPoint(bug.x, bug.y, 30, 400, z, nr2);
          if (!q2) continue;
          var s = Math.hypot(q2.x - cursor.x, q2.y - cursor.y) - crowdCost(q2.x, q2.y, bug, list2, false) * 0.7;
          if (s > bestS) { bestS = s; best = q2; }
        }
        if (best && routeInZone(bug, best, z)) { a.mode = 'dash'; a.t = 1.1; }
      }
      return;
    }

    // dash: короткий панический рывок в дальний уголок зоны
    a.t -= dt;
    if (!bug.route) { a.mode = 'freeze'; a.t = 0.4; clearRoute(bug); return; }
    if (followRoute(bug, dt, BASE_SPEED * 1.7, 0) || a.t <= 0) {
      clearRoute(bug); bug.vx = 0; bug.vy = 0; a.mode = 'freeze'; a.t = 0.4; a.cool = 0.35;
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
      bug.vx = 0; bug.vy = 0; clearRoute(bug); bug._unstickT = 0;
      if (dd < 120) { a.phase = 'wind'; a.t = 0.13; a.flee = true; }
      else if (a.t <= 0) { a.phase = 'wind'; a.t = 0.24 + Math.random() * 0.08; a.flee = false; }
      return;
    }
    if (a.phase === 'wind') {
      bug.vx = 0; bug.vy = 0; clearRoute(bug); bug._unstickT = 0;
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
      clearRoute(bug); bug.vx = 0; bug.vy = 0;
    }
  }

  // «Спящий»: спит, просыпается (по таймеру или от курсора ближе 62 px),
  // уползает по карте на новое место и снова засыпает. Уже не телепортируется.
  function sleep(bug, dt, cursor) {
    if (!bug.state) bug.state = 'asleep';
    bug.timer = (bug.timer || 0) - dt;
    var dd = cursorDist(bug, cursor);

    if (bug.state === 'asleep') {
      bug.flying = false;
      bug.vx = 0; bug.vy = 0; clearRoute(bug); bug._unstickT = 0;
      if (dd < 62 || bug.timer <= 0) {
        bug.state = 'awake';
        bug.timer = 4.5;
        var ok = dd < 62
          ? escapeRoute(bug, cursor, { minD: 140, maxD: 380, lead: 0.1, tries: 16, penalty: 0.3 })
          : routeToRandom(bug, 120, 380);
        if (!ok) { bug.state = 'asleep'; bug.timer = 1.5; bug.flying = false; clearRoute(bug); }
        else if (bug.state === 'awake') bug.flying = Math.random() < 0.7;
      }
      return;
    }

    if (!bug.route) {
      if (!routeToRandom(bug, 120, 380)) { bug.state = 'asleep'; bug.timer = 2; bug.flying = false; clearRoute(bug); return; }
      bug.timer = 4.5;
      bug.flying = Math.random() < 0.7;
    }
    var arrived = followRoute(bug, dt, bug.flying ? BASE_SPEED * 1.8 : BASE_SPEED * 1.4, 0);
    if (arrived || bug.timer <= 0) {
      bug.state = 'asleep';
      bug.timer = 2.5 + Math.random() * 2.5;
      clearRoute(bug); bug.vx = 0; bug.vy = 0; bug.trail = 0;
      bug.flying = false;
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
    bug.flying = false;
    bug.vx = 0; bug.vy = 0; clearRoute(bug); bug.trail = 0;
    if (bug.el) { bug.el.style.opacity = '0'; bug.el.style.pointerEvents = 'none'; }
  }

  function blink(bug, dt, cursor) {
    var a = bug.ai || (bug.ai = { hidden: false, t: 0.7 + Math.random() * 0.3, relocate: false, scare: 0, flyT: 0, nextFly: 0.25 + Math.random() * 0.35 });
    if (a.flyT == null) a.flyT = 0;
    if (a.nextFly == null) a.nextFly = 0.25 + Math.random() * 0.35;

    if (a.hidden) {
      a.t -= dt;
      bug.vx = 0; bug.vy = 0; clearRoute(bug);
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

    if (a.flyT > 0) {
      a.flyT -= dt;
      bug.flying = a.flyT > 0;
    } else {
      bug.flying = false;
      a.nextFly -= dt;
      if (a.nextFly <= 0) {
        a.flyT = 0.45 + Math.random() * 0.3;
        a.nextFly = 0.9 + Math.random() * 0.8;
        bug.flying = true;
      }
    }

    if (!bug.route) { if (!routeToRandom(bug, 70, 220)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, bug.flying ? BASE_SPEED * 1.45 : BASE_SPEED * 1.05, 0);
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
      bug.vx = 0; bug.vy = 0; clearRoute(bug); bug.trail = 0; bug._unstickT = 0;
      a.t -= dt;
      if (a.t <= 0) { a.mode = 'walk'; a.t = 1.4 + Math.random() * 1.4; }
      return;
    }

    a.t -= dt;
    if (!bug.route) { if (!routeToRandom(bug, 70, 300)) { legacyLinear(bug, dt); return; } }
    followRoute(bug, dt, BASE_SPEED * 1.05, 0);
    setTrail(bug, false);
    if (a.t <= 0) { a.mode = 'feign'; a.t = 1.0 + Math.random() * 1.2; bug.vx = 0; bug.vy = 0; clearRoute(bug); }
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
  var cloneSlotOwners = [];
  var cloneSlotBaseAng = Math.random() * Math.PI * 2;
  var cloneSlotSpin = 0.16;

  function bossResetTrail() {
    bossHist = [];
    cloneSlotOwners = [];
    cloneSlotBaseAng = Math.random() * Math.PI * 2;
    cloneSlotSpin = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.06);
  }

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

  function bossBodyRadius(bug) {
    var ov = window.BUGS.overlay;
    if (ov && ov.collisionRadius) return ov.collisionRadius(bug);
    return Math.max(16, (bug.cfg ? bug.cfg.size : 1.4) * (bug.scale || 1) * 24.3);
  }

  // Допустимая зона босса и клонов: 76%×68% экрана с отступом под размер тела.
  function bossCenterBox(bug, extraPad) {
    var W = window.innerWidth, H = window.innerHeight;
    var cx = W / 2, cy = H / 2;
    var pad = Math.max(MARGIN + 6, bossBodyRadius(bug) + 4) + (extraPad || 0);
    return {
      left: Math.max(pad, cx - W * 0.38),
      right: Math.min(W - pad, cx + W * 0.38),
      top: Math.max(pad, cy - H * 0.34),
      bottom: Math.min(H - pad, cy + H * 0.34)
    };
  }

  function findBossBug() {
    var ov = window.BUGS.overlay;
    if (!ov || !ov.getBugs) return null;
    var list = ov.getBugs();
    for (var i = 0; i < list.length; i++) if (list[i].boss) return list[i];
    return null;
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // удерживаем босса и клонов в широкой зоне (не у краёв и не под HUD)
  function keepBossCentered(bug) {
    var box = bossCenterBox(bug, 0);
    var minX = box.left, maxX = box.right, minY = box.top, maxY = box.bottom;
    var hz = window.BUGS.hudZone;
    if (hz) {
      var hPad = Math.max(16, bossBodyRadius(bug) * 0.65);
      var l = hz.left - hPad, r = hz.right + hPad, t = hz.top - hPad, b = hz.bottom + hPad;
      if (bug.x > l && bug.x < r && bug.y > t && bug.y < b) {
        var dl = bug.x - l, dr = r - bug.x, du = bug.y - t, dd = b - bug.y;
        var opts = [
          { d: dr, axis: 'x', v: r, ok: r <= maxX },
          { d: du, axis: 'y', v: t, ok: t >= minY },
          { d: dd, axis: 'y', v: b, ok: b <= maxY },
          { d: dl, axis: 'x', v: l, ok: l >= minX }
        ].sort(function (p, q) { return p.d - q.d; });
        for (var i = 0; i < opts.length; i++) {
          var o = opts[i];
          if (!o.ok) continue;
          if (o.axis === 'x') { bug.x = o.v; if ((o.v > l) ? bug.vx < 0 : bug.vx > 0) bug.vx = 0; }
          else { bug.y = o.v; if (o.v === t ? bug.vy > 0 : bug.vy < 0) bug.vy = 0; }
          break;
        }
      }
    }
    if (bug.x < minX) { bug.x = minX; if (bug.vx < 0) bug.vx = 0; }
    else if (bug.x > maxX) { bug.x = maxX; if (bug.vx > 0) bug.vx = 0; }
    if (bug.y < minY) { bug.y = minY; if (bug.vy < 0) bug.vy = 0; }
    else if (bug.y > maxY) { bug.y = maxY; if (bug.vy > 0) bug.vy = 0; }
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
    clearRoute(bug); bug.timer = 0;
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
      clearRoute(bug);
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
        keepBossCentered(bug);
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

    if (!bug.route) routeToRandom(bug, 140, 480, bossCenterBox(bug, 4));
    if (bug.route) {
      followRoute(bug, dt, BASE_SPEED * 0.58 * mult, 5);
      keepBossCentered(bug);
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

  function initCloneSlot(bug, a, wave) {
    var ov = window.BUGS.overlay;
    var all = ov && ov.getBugs ? ov.getBugs() : [];
    var siblings = all.filter(function (b) { return b.role === 'clone' && b.el && b.el.isConnected; });
    var total = Math.max(2, Math.min(4, Math.max(wave || 2, siblings.length)));
    cloneSlotOwners = cloneSlotOwners.filter(function (o) { return o.bug && o.bug.el && o.bug.el.isConnected; });
    var boss = findBossBug();
    var curAng = boss ? Math.atan2(bug.y - boss.y, bug.x - boss.x) : Math.random() * Math.PI * 2;
    if (boss && Math.hypot(bug.x - boss.x, bug.y - boss.y) < 16) curAng = Math.random() * Math.PI * 2;
    var step = Math.PI * 2 / total;
    var bestK = -1, bestDiff = Infinity;
    for (var k = 0; k < total; k++) {
      var taken = false;
      for (var o = 0; o < cloneSlotOwners.length; o++) if (cloneSlotOwners[o].sector === k) taken = true;
      if (taken) continue;
      var diff = Math.abs(wrapAngle(cloneSlotBaseAng + k * step - curAng));
      if (diff < bestDiff) { bestDiff = diff; bestK = k; }
    }
    if (bestK < 0) bestK = cloneSlotOwners.length % total;
    cloneSlotOwners.push({ bug: bug, sector: bestK });
    a.slotBase = cloneSlotBaseAng + bestK * step + (Math.random() * 2 - 1) * 0.12;
    a.slotOffset = 0;
    a.slotOffsetTo = 0;
    a.slotShiftT = 3 + Math.random() * 2;
    a.slotR = 285 + Math.random() * 45;
    a.slotRTo = a.slotR;
    a.anchorX = null;
    a.anchorY = null;
  }

  function cloneSlotPointOk(x, y, box, rad) {
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
    if (inHud(x, y, Math.max(18, rad * 0.55))) return false;
    var n = navm();
    if (n && n.passable) return n.passable(x, y, rad);
    var ob = window.BUGS.obstacles;
    return !(ob && ((ob.hits && ob.hits(x, y, rad)) || (ob.walkable && !ob.walkable(x, y, rad))));
  }

  function chooseCloneJumpDir(bug, baseAng, dist, cursor, slotAng) {
    var outerBox = bossCenterBox(bug, 4), ib = cloneSafeBox(36);
    var box = { left: Math.max(outerBox.left, ib.left), right: Math.min(outerBox.right, ib.right), top: Math.max(outerBox.top, ib.top), bottom: Math.min(outerBox.bottom, ib.bottom) };
    var rad = navRadius(bug), n = navm();
    if (n && n.ensure) n.ensure(rad);
    var list = window.BUGS.overlay && window.BUGS.overlay.getBugs ? window.BUGS.overlay.getBugs() : [];
    var bossB = null, clones = [];
    for (var li = 0; li < list.length; li++) {
      var lb = list[li];
      if (lb.boss) bossB = lb;
      else if (lb.role === 'clone' && lb !== bug && lb.el && lb.el.isConnected) clones.push(lb);
    }
    function landScore(ex, ey, clear, inBox, ang) {
      var cd = cursor && cursor.x > -500 ? Math.hypot(ex - cursor.x, ey - cursor.y) : 300;
      var dBoss = bossB && bossB !== bug ? Math.hypot(ex - bossB.x, ey - bossB.y) : 400;
      var dOther = 400;
      for (var ci = 0; ci < clones.length; ci++) {
        var cc = clones[ci];
        var dn = Math.hypot(ex - cc.x, ey - cc.y);
        if (cc.ai && cc.ai.goalX != null) dn = Math.min(dn, Math.hypot(ex - cc.ai.goalX, ey - cc.ai.goalY));
        dOther = Math.min(dOther, dn);
      }
      var score = (clear ? 1000 : -300) + (inBox ? 300 : -500) + Math.min(cd, 300) * 0.25 - Math.abs(wrapAngle(ang - baseAng)) * 20;
      if (slotAng != null) score -= Math.abs(wrapAngle(ang - slotAng)) * 18;
      if (dBoss < 235) score -= (235 - dBoss) * 4.5;
      if (dOther < 225) score -= (225 - dOther) * 4.5;
      score += Math.min(dBoss, dOther, 330) * 0.3;
      return score;
    }
    var offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.3, -2.3];
    var bestAng = baseAng, bestScore = -Infinity;
    for (var i = 0; i < offsets.length; i++) {
      var ang = baseAng + offsets[i];
      var ex = bug.x + Math.cos(ang) * dist, ey = bug.y + Math.sin(ang) * dist;
      var inBox = ex >= box.left && ex <= box.right && ey >= box.top && ey <= box.bottom;
      var clear = inBox && cloneSlotPointOk(ex, ey, box, rad) && (!n || !n.lineClear || n.lineClear(bug.x, bug.y, ex, ey, rad));
      var score = landScore(ex, ey, clear, inBox, ang);
      if (score > bestScore) { bestScore = score; bestAng = ang; }
    }
    if (bestScore < 400) {
      // Фолбэк — не к центру коробки (туда же, где босс), а в точку с максимальной
      // свободной дистанцией до босса и остальных клонов внутри допустимой зоны.
      for (var k = 0; k < 16; k++) {
        var kang = k * Math.PI / 8;
        for (var kd = 0; kd < 2; kd++) {
          var kdist = dist * (kd === 0 ? 0.7 : 0.45);
          var kx = clamp(bug.x + Math.cos(kang) * kdist, box.left, box.right);
          var ky = clamp(bug.y + Math.sin(kang) * kdist, box.top, box.bottom);
          if (!cloneSlotPointOk(kx, ky, box, rad)) continue;
          var kscore = landScore(kx, ky, true, true, kang) - Math.hypot(kx - bug.x, ky - bug.y) * 0.15;
          if (kscore > bestScore) { bestScore = kscore; bestAng = Math.atan2(ky - bug.y, kx - bug.x); }
        }
      }
    }
    if (bestScore < 400 && slotAng != null) return slotAng;
    return bestAng;
  }

  function cloneSafeBox(inset) {
    var W = window.innerWidth, H = window.innerHeight, ins = inset || 0;
    return {
      left: W * 0.5 - W * 0.38 + ins,
      right: W * 0.5 + W * 0.38 - ins,
      top: H * 0.5 - H * 0.34 + ins,
      bottom: H * 0.5 + H * 0.34 - ins
    };
  }

  function keepCloneCentered(bug) {
    keepBossCentered(bug);
    var b2 = cloneSafeBox(24);
    var tx = clamp(bug.x, b2.left, b2.right), ty = clamp(bug.y, b2.top, b2.bottom);
    if ((tx !== bug.x || ty !== bug.y) && cloneSlotPointOk(tx, ty, b2, navRadius(bug))) { bug.x = tx; bug.y = ty; }
  }

  // v45: клон босса. Внешне неотличим, повторяет лаговую точку босса со своим
  // широким сектором вокруг неё и имитирует присед (0.18 с) → прыжок (0.5 с).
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
    if (a.slotBase == null) initCloneSlot(bug, a, wave);

    if (a.phase === 'crouch') {
      a.t -= dt;
      bug.vx = 0; bug.vy = 0;
      if (a.t <= 0) {
        a.phase = 'jump';
        a.t = 0.5;
        var burst = a.burst || ((430 + Math.random() * 180) * (wave === 3 ? 1.5 : 1.2) * 0.86);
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
      keepCloneCentered(bug);
      if (a.t <= 0) {
        a.phase = 'drift';
        a.next = 2.5 + Math.random() * 2.5;
        clearRoute(bug); a.goalT = 0;
        bug.vx *= 0.3; bug.vy *= 0.3;
      }
      return;
    }

    a.next -= dt;
    if (a.attacky && a.next <= 0) {
      a.phase = 'crouch'; a.t = 0.18; a.next = 3 + Math.random() * 2.5;
      a.burst = (430 + Math.random() * 180) * (wave === 3 ? 1.5 : 1.2) * 0.86;
      var bossB = findBossBug();
      var baseAng = a.slotAng != null ? a.slotAng : a.slotBase;
      if (bossB) {
        var bdx = bug.x - bossB.x, bdy = bug.y - bossB.y;
        if (bdx * bdx + bdy * bdy > 24 * 24) baseAng = Math.atan2(bdy, bdx);
      }
      baseAng += (Math.random() * 2 - 1) * 0.5;
      a.dir = chooseCloneJumpDir(bug, baseAng, a.burst * 0.46, cursor, a.slotAng);
      bug.vx = 0; bug.vy = 0;
      if (bug.el) bug.el.classList.add('is-crouching');
      return;
    }

    a.slotShiftT -= dt;
    if (a.slotShiftT <= 0) {
      a.slotShiftT = 3 + Math.random() * 2;
      a.slotOffsetTo = (Math.random() * 2 - 1) * 0.3;
      a.slotRTo = 280 + Math.random() * 60;
    }
    a.slotOffset += (a.slotOffsetTo - a.slotOffset) * Math.min(1, dt * 0.45);
    a.slotR += (a.slotRTo - a.slotR) * Math.min(1, dt * 0.55);
    a.slotAng = a.slotBase + bossClock * cloneSlotSpin + a.slotOffset;

    var tvx = 0, tvy = 0;
    var tgt = bossHistAt(bossClock - a.lag);
    if (tgt) {
      var bc = bossCenterBox(bug, 4), sb = cloneSafeBox(48);
      var box = { left: Math.max(bc.left, sb.left), right: Math.min(bc.right, sb.right), top: Math.max(bc.top, sb.top), bottom: Math.min(bc.bottom, sb.bottom) };
      var rad = navRadius(bug), n = navm();
      var bossT = findBossBug();
      if (a.anchorX == null) { a.anchorX = tgt.x; a.anchorY = tgt.y; }
      var ak = Math.min(1, dt / 1.05);
      a.anchorX += (tgt.x - a.anchorX) * ak;
      a.anchorY += (tgt.y - a.anchorY) * ak;
      a.anchorX = clamp(a.anchorX, box.left, box.right);
      a.anchorY = clamp(a.anchorY, box.top, box.bottom);

      var allB = window.BUGS.overlay && window.BUGS.overlay.getBugs ? window.BUGS.overlay.getBugs() : [];
      var otherClones = [];
      for (var bi = 0; bi < allB.length; bi++) {
        var ob = allB[bi];
        if (ob !== bug && ob.role === 'clone' && ob.el && ob.el.isConnected) otherClones.push(ob);
      }
      function candScore(px, py, dBoss) {
        var angFromAnchor = Math.atan2(py - a.anchorY, px - a.anchorX);
        var angDiff = Math.abs(wrapAngle(angFromAnchor - a.slotAng));
        var score = Math.min(dBoss, 420) * 0.5 - angDiff * 80;
        if (dBoss < 250) score -= (250 - dBoss) * 4;
        for (var oi = 0; oi < otherClones.length; oi++) {
          var oc = otherClones[oi];
          var dNow = Math.hypot(px - oc.x, py - oc.y);
          var dGoal = oc.ai && oc.ai.goalX != null ? Math.hypot(px - oc.ai.goalX, py - oc.ai.goalY) : dNow;
          if (dGoal < 285) score -= (285 - dGoal) * 6;
          if (dNow < 200) score -= (200 - dNow) * 3;
          score += Math.min(dGoal, 470) * 0.7 + Math.min(dNow, 380) * 0.3;
        }
        if (a.banX != null && a.banT > bossClock) {
          var bd = Math.hypot(px - a.banX, py - a.banY);
          if (bd < 110) score -= (110 - bd) * 8;
        }
        if (a.goalX != null) score += Math.max(0, 1 - Math.hypot(px - a.goalX, py - a.goalY) / 260) * 110;
        score -= Math.hypot(px - bug.x, py - bug.y) * 0.06;
        return score;
      }
      function pushCand(px, py, minBossD) {
        var dB = bossT ? Math.hypot(px - bossT.x, py - bossT.y) : 400;
        if (dB < minBossD || !cloneSlotPointOk(px, py, box, rad)) return;
        cands.push({ x: px, y: py, score: candScore(px, py, dB) });
      }

      var moved = a.lastX != null ? Math.hypot(bug.x - a.lastX, bug.y - a.lastY) : 99;
      a.lastX = bug.x; a.lastY = bug.y;
      if (a.goalX != null && moved < 50 * dt) a.stuckT = (a.stuckT || 0) + dt;
      else a.stuckT = Math.max(0, (a.stuckT || 0) - dt * 2);
      a.goalT = (a.goalT || 0) - dt;
      var goalInvalid = a.goalX == null || a.goalX < box.left || a.goalX > box.right || a.goalY < box.top || a.goalY > box.bottom || !cloneSlotPointOk(a.goalX, a.goalY, box, rad);
      if (a.stuckT > 0.45) {
        goalInvalid = true;
        a.banX = a.goalX; a.banY = a.goalY; a.banT = bossClock + 2.5;
        a.stuckT = 0;
      }
      if (goalInvalid || a.goalT <= 0) {
        var offs = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.35, -1.35, 1.8, -1.8, 2.3, -2.3, 2.85, -2.85];
        var rScales = [0.85, 1.12, 1.42];
        var cands = [];
        for (var ti = 0; ti < offs.length; ti++) {
          for (var rs = 0; rs < rScales.length; rs++) {
            var sr = a.slotR * rScales[rs];
            pushCand(a.anchorX + Math.cos(a.slotAng + offs[ti]) * sr, a.anchorY + Math.sin(a.slotAng + offs[ti]) * sr, 205);
          }
        }
        var stX = (box.right - box.left) / 10, stY = (box.bottom - box.top) / 5;
        for (var gxi = 0; gxi <= 10; gxi++) {
          for (var gyi = 0; gyi <= 5; gyi++) {
            pushCand(box.left + gxi * stX, box.top + gyi * stY, 215);
          }
        }
        if (!cands.length && n && n.randomPoint) {
          for (var rp = 0; rp < 90 && cands.length < 18; rp++) {
            var qp = n.randomPoint(a.anchorX, a.anchorY, 110, 500, box, rad) || n.randomPoint(bug.x, bug.y, 180, 540, box, rad);
            if (qp) pushCand(qp.x, qp.y, 150);
          }
        }
        var picked = false;
        if (cands.length) {
          cands.sort(function (p, q) { return q.score - p.score; });
          for (var ri2 = 0; ri2 < cands.length && ri2 < 16 && !picked; ri2++) {
            if (routeTo(bug, cands[ri2].x, cands[ri2].y)) {
              a.goalX = cands[ri2].x; a.goalY = cands[ri2].y; picked = true;
            }
          }
          if (!picked) {
            a.goalX = cands[0].x; a.goalY = cands[0].y;
            clearRoute(bug);
            picked = true;
          }
        }
        if (picked) a.goalT = 0.85 + Math.random() * 0.45;
        else a.goalT = 0.6 + Math.random() * 0.2;
      }
      var gx = a.goalX != null ? a.goalX : clamp(bug.x + Math.cos(a.slotAng) * 220, box.left, box.right);
      var gy = a.goalY != null ? a.goalY : clamp(bug.y + Math.sin(a.slotAng) * 220, box.top, box.bottom);
      var gd = Math.hypot(gx - bug.x, gy - bug.y);
      var wx = gx, wy = gy, pts = bug.route, ri = bug.routeI || 0;
      if (pts && pts.length) {
        while (ri < pts.length - 1 && Math.hypot(pts[ri].x - bug.x, pts[ri].y - bug.y) < 24) ri++;
        if (n && n.lineClear) {
          for (var vj = pts.length - 1; vj >= ri; vj--) {
            if (n.lineClear(bug.x, bug.y, pts[vj].x, pts[vj].y, rad)) { ri = vj; break; }
          }
        }
        bug.routeI = ri;
        wx = pts[ri].x; wy = pts[ri].y;
      }
      var dx = wx - bug.x, dy = wy - bug.y, d = Math.hypot(dx, dy);
      if (gd > 34 && d > 1) {
        var sp = Math.min(128 * mult, Math.max(62 * mult, gd * 2.3));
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
      if (cd2 < 134 * 134) {
        var cd = Math.sqrt(cd2) || 1;
        tvx = cdx / cd * 86 * mult + tvx * 0.2;
        tvy = cdy / cd * 86 * mult + tvy * 0.2;
      }
    }

    var tvLen = Math.hypot(tvx, tvy), maxTv = 140 * mult;
    if (tvLen > maxTv) { tvx = tvx / tvLen * maxTv; tvy = tvy / tvLen * maxTv; }

    // Разделение с боссом и другими клонами идёт поверх потолка скорости цели:
    // иначе цель за соседом гасит отталкивание, и пара «залипает» рядом.
    var ov = window.BUGS.overlay;
    var list = ov && ov.getBugs ? ov.getBugs() : [];
    var sepR = 360, svx = 0, svy = 0;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === bug || (!o.boss && o.role !== 'clone')) continue;
      if (o.boss && (o.boss.phase === 'spawning' || o.boss.phase === 'exploding')) continue;
      var rdx = bug.x - o.x, rdy = bug.y - o.y, rd = Math.hypot(rdx, rdy);
      if (rd < sepR) {
        if (rd < 1) { rdx = Math.cos(a.slotAng); rdy = Math.sin(a.slotAng); rd = 1; }
        var kSep = 1 - rd / sepR;
        var uxN = rdx / rd, uyN = rdy / rd, vn = tvx * uxN + tvy * uyN;
        if (vn < 0) {
          var cutW = Math.min(1, (sepR - rd) / 140);
          tvx += uxN * (-vn) * cutW; tvy += uyN * (-vn) * cutW;
        }
        var f = (kSep * kSep * 260 + kSep * 110) * mult;
        var tF = (rd < 220 ? (1 - rd / 220) * 85 : 0) * mult;
        svx += rdx / rd * f + (-rdy / rd) * tF;
        svy += rdy / rd * f + (rdx / rd) * tF;
      }
    }
    var svLen = Math.hypot(svx, svy), maxSv = 210 * mult;
    if (svLen > maxSv) { svx = svx / svLen * maxSv; svy = svy / svLen * maxSv; }
    tvx += svx; tvy += svy;

    // Локальная проверка курса на реальную проходимость (не сетку lineClear): если путь
    // в ближайших 7–28 px закрыт мебелью или HUD, сразу разворачиваем скорость в ближайший
    // свободный курс, не давая сглаженной инерции вдавливать клона в угол.
    var obC = window.BUGS.obstacles;
    if (obC) {
      var crC = navRadius(bug);
      var spWant = Math.hypot(tvx, tvy), baseA2 = spWant > 1 ? Math.atan2(tvy, tvx) : a.slotAng;
      var clearOff = -99;
      for (var candI = 0; candI < 24; candI++) {
        var offA = candI === 0 ? 0 : (candI % 2 ? 1 : -1) * Math.ceil(candI / 2) * (Math.PI / 12);
        var angC = baseA2 + offA, ca = Math.cos(angC), sa = Math.sin(angC), okAll = true;
        for (var pd = 7; pd <= 28; pd += 10.5) {
          var pxC = bug.x + ca * pd, pyC = bug.y + sa * pd;
          if (inHud(pxC, pyC, 14) || obC.hits(pxC, pyC, crC) || (obC.walkable && !obC.walkable(pxC, pyC, crC))) { okAll = false; break; }
        }
        if (okAll) { clearOff = offA; break; }
      }
      if (clearOff > -50 && clearOff !== 0) {
        var angOk = baseA2 + clearOff, spUse = Math.min(spWant > 1 ? spWant : 110 * mult, 145 * mult);
        tvx = Math.cos(angOk) * spUse; tvy = Math.sin(angOk) * spUse;
        bug.vx = tvx; bug.vy = tvy;
      }
    }

    var k = Math.min(1, dt * 3.5);
    bug.vx += (tvx - bug.vx) * k;
    bug.vy += (tvy - bug.vy) * k;
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;
    keepCloneCentered(bug);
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
    routeTo: routeTo,
    followRoute: followRoute,
    randomPos: randomPos,
    textZone: textZone
  };
})();
