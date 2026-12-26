// src/bugs/nav.js
// v44: карта движения жуков. Сетка проходимых клеток поверх obstacles.walkable,
// A* со сглаживанием пути и выбор точек отхода от курсора.
// Карта строится на каждый радиус отдельно: обычным жукам хватает 16 px, боссу и клонам — их текущего collisionRadius.
window.BUGS = window.BUGS || {};

window.BUGS.nav = (function () {
  'use strict';

  var CELL = 28;       // сторона клетки, px
  var EDGE = 24;       // тот же отступ от краёв, что у behaviors.MARGIN
  var NAV_R = 16;      // радиус, с которым obstacles.walkable строит связную область
  var HUD_PAD = 18;    // запас вокруг блокнота
  var SQRT2 = 1.41421356;
  var DC = [1, -1, 0, 0, 1, 1, -1, -1];
  var DR = [0, 0, 1, -1, 1, -1, 1, -1];

  var cols = 0, rows = 0, w = 0, h = 0;
  var open = null;     // Uint8Array: 1 = клетка проходима
  var openIdx = null;  // индексы проходимых клеток (для randomPoint)
  var openCount = 0;
  var viewKey = '';
  var baseKey = '';
  var maps = Object.create(null); // отдельная сетка на каждый радиус босса/жука

  function obstacles() { return window.BUGS.obstacles; }

  function inHud(x, y) {
    var z = window.BUGS.hudZone;
    if (!z) return false;
    return x > z.left - HUD_PAD && x < z.right + HUD_PAD && y > z.top - HUD_PAD && y < z.bottom + HUD_PAD;
  }

  // Точка проходима для жука: радиус 16, не под блокнотом, не у самого края.
  function passable(x, y, radius) {
    radius = radius || NAV_R;
    if (x < EDGE || y < EDGE || x > w - EDGE || y > h - EDGE) return false;
    if (inHud(x, y)) return false;
    var ob = obstacles();
    return !!(ob && ob.walkable && ob.walkable(x, y, radius));
  }

  function hudSig() {
    var z = window.BUGS.hudZone;
    return z ? Math.round(z.left) + ',' + Math.round(z.top) + ',' + Math.round(z.right) + ',' + Math.round(z.bottom) : 'none';
  }

  function build(radius) {
    radius = radius || NAV_R;
    w = window.innerWidth; h = window.innerHeight;
    cols = Math.max(1, Math.ceil(w / CELL));
    rows = Math.max(1, Math.ceil(h / CELL));
    open = new Uint8Array(cols * rows);
    var list = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
        if (passable(x, y, radius)) { open[r * cols + c] = 1; list.push(r * cols + c); }
      }
    }
    openIdx = list;
    openCount = list.length;
  }

  function ensure(radius) {
    radius = radius || NAV_R;
    var base = window.innerWidth + 'x' + window.innerHeight + '|' + hudSig();
    if (base !== baseKey) { baseKey = base; maps = Object.create(null); viewKey = ''; open = null; }
    var k = base + '|' + radius.toFixed(2);
    if (k !== viewKey || !open) {
      var m = maps[k];
      if (!m) {
        build(radius);
        m = maps[k] = { cols: cols, rows: rows, w: w, h: h, open: open, openIdx: openIdx, openCount: openCount };
      }
      cols = m.cols; rows = m.rows; w = m.w; h = m.h; open = m.open; openIdx = m.openIdx; openCount = m.openCount;
      viewKey = k;
    }
  }

  function cellPoint(i) {
    var c = i % cols, r = (i - c) / cols;
    return { x: (c + 0.5) * CELL, y: (r + 0.5) * CELL };
  }

  function nearestOpenCell(x, y) {
    var c0 = Math.floor(x / CELL), r0 = Math.floor(y / CELL);
    var best = -1, bestD = Infinity;
    for (var r = Math.max(0, r0 - 7); r <= Math.min(rows - 1, r0 + 7); r++) {
      for (var c = Math.max(0, c0 - 7); c <= Math.min(cols - 1, c0 + 7); c++) {
        var i = r * cols + c;
        if (!open[i]) continue;
        var dx = (c + 0.5) * CELL - x, dy = (r + 0.5) * CELL - y;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  // Проверка прямой видимости по той же маске проходимости (шаг 8 px).
  function lineClear(ax, ay, bx, by, radius) {
    var dx = bx - ax, dy = by - ay;
    var d = Math.sqrt(dx * dx + dy * dy);
    var n = Math.max(1, Math.ceil(d / 8));
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      if (!passable(ax + dx * t, ay + dy * t, radius)) return false;
    }
    return true;
  }

  // Ближайшая проходимая клетка, центр которой виден из точки старта.
  // (Жук стоит не в центре клетки; идти к недостижимому центру за стеной нельзя.)
  function visibleCell(x, y, radius) {
    var c0 = Math.floor(x / CELL), r0 = Math.floor(y / CELL);
    var cand = [];
    for (var r = Math.max(0, r0 - 4); r <= Math.min(rows - 1, r0 + 4); r++) {
      for (var c = Math.max(0, c0 - 4); c <= Math.min(cols - 1, c0 + 4); c++) {
        var i = r * cols + c;
        if (!open[i]) continue;
        var p = cellPoint(i), dx = p.x - x, dy = p.y - y;
        cand.push({ i: i, d: dx * dx + dy * dy });
      }
    }
    cand.sort(function (a, b) { return a.d - b.d; });
    for (var k = 0; k < cand.length && k < 24; k++) {
      var q = cellPoint(cand[k].i);
      if (lineClear(x, y, q.x, q.y, radius)) return cand[k].i;
    }
    return -1;
  }

  // Двоичная куча для A*: индексы клеток, ключ лежит в fScore.
  function heapPush(heap, f, i) {
    heap.push(i);
    var n = heap.length - 1;
    while (n > 0) {
      var p = (n - 1) >> 1;
      if (f[heap[p]] <= f[heap[n]]) break;
      var t = heap[p]; heap[p] = heap[n]; heap[n] = t; n = p;
    }
  }
  function heapPop(heap, f) {
    var top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      var n = 0, len = heap.length;
      for (;;) {
        var l = n * 2 + 1, r = l + 1, m = n;
        if (l < len && f[heap[l]] < f[heap[m]]) m = l;
        if (r < len && f[heap[r]] < f[heap[m]]) m = r;
        if (m === n) break;
        var t = heap[m]; heap[m] = heap[n]; heap[n] = t; n = m;
      }
    }
    return top;
  }

  function astar(s, g) {
    var N = cols * rows;
    var gs = new Float32Array(N); gs.fill(Infinity);
    var fs = new Float32Array(N); fs.fill(Infinity);
    var came = new Int32Array(N); came.fill(-1);
    var closed = new Uint8Array(N);
    var heap = [];
    var gc = g % cols, gr = (g - gc) / cols;

    function h(i) {
      var c = i % cols, r = (i - c) / cols;
      var dx = Math.abs(c - gc), dy = Math.abs(r - gr);
      return (dx + dy) + (SQRT2 - 2) * Math.min(dx, dy);
    }

    gs[s] = 0; fs[s] = h(s);
    heapPush(heap, fs, s);

    while (heap.length) {
      var cur = heapPop(heap, fs);
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === g) break;
      var cc = cur % cols, cr = (cur - cc) / cols;
      for (var k = 0; k < 8; k++) {
        var dc = DC[k], dr = DR[k];
        var nc = cc + dc, nr = cr + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        var ni = nr * cols + nc;
        if (!open[ni] || closed[ni]) continue;
        var step;
        if (dc && dr) {
          // диагональ без срезания угла: обе соседние ортогональные клетки должны быть открыты
          if (!open[cr * cols + nc] || !open[nr * cols + cc]) continue;
          step = SQRT2;
        } else step = 1;
        var ng = gs[cur] + step;
        if (ng < gs[ni]) {
          gs[ni] = ng; came[ni] = cur;
          fs[ni] = ng + h(ni);
          heapPush(heap, fs, ni);
        }
      }
    }
    if (came[g] === -1 && g !== s) return null;
    var cells = [];
    for (var i = g; i !== -1; i = came[i]) { cells.push(i); if (i === s) break; }
    if (cells[cells.length - 1] !== s) return null;
    cells.reverse();
    return cells;
  }

  // Сглаживание: оставляем только поворотные точки, между ними прямая видимость.
  function smooth(sx, sy, cells, tx, ty, radius) {
    var pts = [];
    for (var i = 0; i < cells.length; i++) pts.push(cellPoint(cells[i]));
    var out = [], ax = sx, ay = sy, k = 0;
    while (k < pts.length - 1) {
      var j = k;
      while (j + 1 < pts.length && lineClear(ax, ay, pts[j + 1].x, pts[j + 1].y, radius)) j++;
      out.push(pts[j]); ax = pts[j].x; ay = pts[j].y; k = j + 1;
    }
    // Если сама цель проходима и видна — заканчиваем ровно в ней, а не в центре клетки.
    if (tx != null && passable(tx, ty, radius)) {
      var lt = out.length ? out[out.length - 1] : null;
      if (!lt) out.push({ x: tx, y: ty });
      else if (lineClear(lt.x, lt.y, tx, ty, radius)) out[out.length - 1] = { x: tx, y: ty };
      else out.push({ x: tx, y: ty });
    }
    return out;
  }

  // A* по карте. Возвращает массив точек пути (без стартовой позиции) или null.
  function path(sx, sy, tx, ty, radius) {
    ensure(radius);
    if (!openCount) return null;
    var s = visibleCell(sx, sy, radius);
    if (s < 0) return null;
    var g = nearestOpenCell(tx, ty);
    if (g < 0) return null;
    if (s === g) {
      if (lineClear(sx, sy, tx, ty, radius) && passable(tx, ty, radius)) return [{ x: tx, y: ty }];
      return [cellPoint(g)];
    }
    var cells = astar(s, g);
    if (!cells) return null;
    return smooth(sx, sy, cells, tx, ty, radius);
  }

  function nearestPoint(x, y, radius) {
    ensure(radius);
    var i = nearestOpenCell(x, y);
    return i < 0 ? null : cellPoint(i);
  }

  // Случайная проходимая точка на расстоянии [minD..maxD] от (fx, fy).
  // box — необязательные границы {left, top, right, bottom} (например, зона карточки).
  function randomPoint(fx, fy, minD, maxD, box, radius) {
    ensure(radius);
    if (!openCount) return null;
    for (var t = 0; t < 90; t++) {
      var p = cellPoint(openIdx[(Math.random() * openCount) | 0]);
      if (box && (p.x < box.left || p.x > box.right || p.y < box.top || p.y > box.bottom)) continue;
      if (fx != null) {
        var d = Math.hypot(p.x - fx, p.y - fy);
        if (d < minD || d > maxD) continue;
      }
      return p;
    }
    return null;
  }

  function stats(radius) {
    ensure(radius);
    return { cols: cols, rows: rows, total: cols * rows, open: openCount, cell: CELL, key: viewKey };
  }

  return {
    ensure: ensure,
    build: function () { baseKey = ''; viewKey = ''; maps = Object.create(null); ensure(); },
    path: path,
    nearestPoint: nearestPoint,
    randomPoint: randomPoint,
    lineClear: lineClear,
    passable: passable,
    stats: stats
  };
})();
