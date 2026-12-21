// MyVPN theme-wave showcase: dark <-> light.
// Auto-plays once when the case card enters view; the button toggles manually.
// The wave matches the Android client (ThemeWaveView + MainActivity):
// 840 ms, cubic-bezier(.25,.3,.7,.73), smoothstep hole 0.70–1.0,
// blurred old-theme band 0.66–1.0 (bell peak 0.68), 1.25% lens zoom.
(function () {
    'use strict';
    var banner = document.getElementById('vpnBanner');
    var btn = document.getElementById('vpnThemeToggle');
    if (!banner || !btn) return;

    var darkLayer = banner.querySelector('.vpn-layer-dark');
    var lightLayer = banner.querySelector('.vpn-layer-light');
    var darkImg = darkLayer && darkLayer.querySelector('img');
    var lightImg = lightLayer && lightLayer.querySelector('img');
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var state = { light: false, autoDone: false, userTouched: false, timers: [] };

    // Canvas sits above both pictures and below the toggle. Only visible during a wave.
    var canvas = document.createElement('canvas');
    canvas.className = 'vpn-wave-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    banner.appendChild(canvas);
    var ctx = canvas.getContext && canvas.getContext('2d');

    var DURATION = 840;
    var STEPS = 48;
    var wave = null;

    // Масштаб для DOM-пакета и его хвоста: сцена в превью нарисована в 1232 px.
    function setScale() {
        var w = banner.clientWidth;
        if (w) banner.style.setProperty('--vpn-k', (w / 1232).toFixed(5));
    }
    setScale();

    function makeGradient(g, x, y, radius, alpha) {
        var grad = g.createRadialGradient(x, y, 0, x, y, radius);
        for (var i = 0; i <= STEPS; i++) {
            var a = alpha(i / STEPS);
            grad.addColorStop(i / STEPS, 'rgba(0,0,0,' + Math.max(0, Math.min(1, a)).toFixed(4) + ')');
        }
        return grad;
    }

    function holeAlpha(u) {
        var t = Math.max(0, Math.min(1, (u - 0.70) / 0.30));
        return t * t * (3 - 2 * t);
    }

    function bandAlpha(u) {
        if (u <= 0.66 || u >= 1) return 0;
        var x = (u - 0.66) / 0.34;
        var bell = Math.sin(Math.PI * x);
        return bell * bell * 0.68;
    }

    // PathInterpolator(.25,.3,.7,.73): solve x(u)=t, return y(u).
    function bezierY(t) {
        var lo = 0, hi = 1, u = t;
        for (var i = 0; i < 16; i++) {
            u = (lo + hi) / 2;
            var mu = 1 - u;
            var x = 3 * mu * mu * u * 0.25 + 3 * mu * u * u * 0.7 + u * u * u;
            if (x < t) lo = u; else hi = u;
        }
        var v = (lo + hi) / 2;
        var m = 1 - v;
        return 3 * m * m * v * 0.3 + 3 * m * v * v * 0.73 + v * v * v;
    }

    function makeCanvas(w, h) {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
    }

    function startWave(oldImg) {
        if (!ctx || !oldImg || !oldImg.complete || !oldImg.naturalWidth) return;
        var r = banner.getBoundingClientRect();
        var w = r.width, h = r.height;
        if (!w || !h) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var cw = Math.max(1, Math.round(w * dpr));
        var ch = Math.max(1, Math.round(h * dpr));

        canvas.width = cw; canvas.height = ch;
        var c2 = ctx;
        c2.setTransform(dpr, 0, 0, dpr, 0, 0);

        var layer = makeCanvas(cw, ch);
        var band = makeCanvas(cw, ch);
        var l2 = layer.getContext('2d');
        var b2 = band.getContext('2d');
        l2.setTransform(dpr, 0, 0, dpr, 0, 0);
        b2.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Blur the way the app does it: downscale 7×, then stretch back.
        var small = makeCanvas(Math.max(1, Math.round(cw / 7)), Math.max(1, Math.round(ch / 7)));
        var s2 = small.getContext('2d');
        s2.imageSmoothingEnabled = true;
        s2.drawImage(oldImg, 0, 0, small.width, small.height);
        var blurred = makeCanvas(cw, ch);
        var z2 = blurred.getContext('2d');
        z2.imageSmoothingEnabled = true;
        z2.drawImage(small, 0, 0, small.width, small.height, 0, 0, cw, ch);

        var br = btn.getBoundingClientRect();
        var cx = br.left + br.width / 2 - r.left;
        var cy = br.top + br.height / 2 - r.top;
        var far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
        var maxR = Math.max(1, far / 0.72);

        wave = {
            oldImg: oldImg, w: w, h: h, cx: cx, cy: cy, maxR: maxR,
            layer: layer, l2: l2, band: band, b2: b2,
            blurred: blurred, dpr: dpr
        };

        function paint(progress) {
            var R = Math.max(1, wave.maxR * Math.max(0, Math.min(1, progress)));
            c2.clearRect(0, 0, w, h);

            // Old theme with a growing transparent hole (alpha = smoothstep 0.70–1.0).
            l2.globalCompositeOperation = 'source-over';
            l2.clearRect(0, 0, w, h);
            l2.drawImage(oldImg, 0, 0, w, h);
            l2.globalCompositeOperation = 'destination-in';
            l2.fillStyle = makeGradient(l2, cx, cy, R, holeAlpha);
            l2.fillRect(0, 0, w, h);
            l2.globalCompositeOperation = 'source-over';
            c2.drawImage(layer, 0, 0, w, h);

            // Blurred old-theme band around the edge — the lens.
            if (R >= 4) {
                b2.globalCompositeOperation = 'source-over';
                b2.clearRect(0, 0, w, h);
                b2.drawImage(blurred, 0, 0, cw, ch, 0, 0, w, h);
                b2.globalCompositeOperation = 'destination-in';
                b2.fillStyle = makeGradient(b2, cx, cy, R, bandAlpha);
                b2.fillRect(0, 0, w, h);
                b2.globalCompositeOperation = 'source-over';
                c2.drawImage(band, 0, 0, w, h);
            }
        }
        wave.paint = paint;

        banner.classList.add('is-waving');
        banner.style.setProperty('--vpn-zoom', '1.0125');
        paint(0);

        var started = performance.now();
        function frame(now) {
            if (!wave) return;
            var t = Math.min(1, (now - started) / DURATION);
            var p = bezierY(t);
            paint(p);
            banner.style.setProperty('--vpn-zoom', (1 + 0.0125 * (1 - p)).toFixed(5));
            if (t < 1) wave.raf = requestAnimationFrame(frame);
            else finishWave();
        }
        wave.raf = requestAnimationFrame(frame);
    }

    function finishWave() {
        if (!wave) return;
        cancelAnimationFrame(wave.raf);
        wave = null;
        banner.classList.remove('is-waving');
        banner.style.removeProperty('--vpn-zoom');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    function apply(light) {
        var next = !!light;
        if (wave) finishWave();
        if (next === state.light) {
            setState(next);
            return;
        }
        var oldLight = state.light;
        var oldImg = oldLight ? lightImg : darkImg;
        state.light = next;
        setState(next);
        if (!reduced) startWave(oldImg);
    }

    function setState(light) {
        banner.classList.toggle('is-light', light);
        banner.setAttribute('data-theme', light ? 'light' : 'dark');
        btn.setAttribute('aria-pressed', light ? 'true' : 'false');
        if (darkLayer) darkLayer.setAttribute('aria-hidden', light ? 'true' : 'false');
        if (lightLayer) lightLayer.setAttribute('aria-hidden', light ? 'false' : 'true');
    }

    function clearTimers() {
        state.timers.forEach(clearTimeout);
        state.timers = [];
    }

    function scheduleAuto() {
        if (reduced || state.autoDone || state.userTouched) return;
        state.autoDone = true;
        state.timers.push(setTimeout(function () { if (!state.userTouched) apply(true); }, 1200));
        state.timers.push(setTimeout(function () { if (!state.userTouched) apply(false); }, 5200));
    }

    btn.addEventListener('click', function () {
        state.userTouched = true;
        clearTimers();
        apply(!state.light);
    });

    window.addEventListener('resize', function () { setScale(); if (wave) finishWave(); }, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(setScale).observe(banner);

    if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting && entry.intersectionRatio >= 0.45) {
                    scheduleAuto();
                    io.disconnect();
                }
            });
        }, { threshold: [0, 0.45, 0.75] });
        io.observe(banner);
    } else {
        scheduleAuto();
    }
})();
