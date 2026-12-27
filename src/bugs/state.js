// src/bugs/state.js
// Единый объект рантайм-состояния (сессионное, без persist).
window.BUGS = window.BUGS || {};

window.BUGS.state = (function () {
  'use strict';

  // Рантайм-состояние (не персистится).
  var runtime = {
    caught: new Set(),  // Set<string> — id пойманных
    startTime: null,
    triggerFired: false,
    popupShown: false,
    layerActive: false,
    completed: false,
    paused: false,      // v43: подсказка (?): таймер и цикл стоят
    intro: false,       // v49: экран интро до старта охоты (жуков ещё нет)
    wrongHits: 0,       // v46: ошибочные попадания по клонам (для итогов)
    penaltyMs: 0,       // v46: штраф +1000 мс за каждый уничтоженный клон
    energy: 5,          // v65: заряды электрической мухобойки (1 удар = 1 заряд)
    energyMax: 5,
    charging: false     // идёт зарядка по ПКМ
  };

  // Сброс рантайма (ESC / новое прохождение).
  function resetRuntime() {
    runtime.caught.clear();
    runtime.startTime = null;
    runtime.triggerFired = false;
    runtime.popupShown = false;
    runtime.layerActive = false;
    runtime.completed = false;
    runtime.paused = false;
    runtime.intro = false;
    runtime.wrongHits = 0;
    runtime.penaltyMs = 0;
    runtime.energy = 5;
    runtime.energyMax = 5;
    runtime.charging = false;
  }

  return {
    runtime: runtime,
    resetRuntime: resetRuntime
  };
})();
