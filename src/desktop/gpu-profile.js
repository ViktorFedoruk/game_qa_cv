/* ==========================================================================
   gpu-profile.js — определение слабого GPU без WebGL-слоя рендеринга.
   Создаёт временный маленький WebGL-контекст только чтобы прочитать строку
   renderer, и сразу освобождает его. На main нет фонового WebGL-слоя: здесь
   выбирается только класс html.fx-low (лёгкий переход и навбар).
   Флаги: ?fx=low — включить принудительно, ?fx=full — выключить авто-профиль.
   ========================================================================== */
(function () {
  'use strict';
  var root = document.documentElement;
  var flags = [];
  try { flags = (new URLSearchParams(location.search).get('fx') || '').split(/[,\s+]+/); } catch (e) {}
  function hasFlag(name) { return flags.indexOf(name) >= 0; }
  var forceLow = hasFlag('low');
  var forceFull = hasFlag('full');
  var info = { weakGpu: false, renderer: '', lowMode: '', reason: '', probe: '' };
  window.__CV_GPU = info;

  // Слабые GPU: старые дискретные и встроенные карты (в т.ч. Intel HD Graphics и UHD 5xx/6xx).
  // Мощные и современные встроенные (RTX/RX 6xxx/Apple Silicon/Iris Xe, а также Intel UHD
  // 7xx/8xx и UHD без номера модели — типичная строка современных GT1) остаются в полном профиле.
  var WEAK_RE = /radeon.*(?:pro\s*[45]\d\d|rx\s*[45]\d\d|hd\s*[5-8]\d{3}|r[579]\s*m?[23]\d\d)(?!\d)|intel(?:\(r\))?\s+(?:hd\s+graphics(?:\s+\d{3,4}(?!\d))?|uhd\s+graphics\s+[56]\d{2}(?!\d))|firepro|geforce\s+(?:gt|gtx)\s+[4-9]\d\d(?!\d)/i;

  if (forceLow) {
    info.weakGpu = true;
    info.lowMode = 'forced';
  } else if (!forceFull) {
    try {
      var canvas = document.createElement('canvas');
      canvas.width = 1; canvas.height = 1;
      var opts = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' };
      var gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
      if (gl) {
        try {
          var dbg = gl.getExtension('WEBGL_debug_renderer_info');
          info.renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl.getParameter(gl.RENDERER) || ''));
        } catch (e) {}
        info.probe = 'ok';
        if (WEAK_RE.test(info.renderer)) {
          info.weakGpu = true;
          info.lowMode = 'weak-gpu';
          info.reason = 'renderer';
        }
        try {
          var lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        } catch (e) {}
        gl = null;
      } else {
        info.probe = 'no-webgl';
      }
      canvas.width = 0; canvas.height = 0;
    } catch (e) {
      info.probe = 'error';
    }
  }

  if (info.weakGpu) {
    root.classList.add('fx-low');
    window.__fxLow = true;
  }
})();