// =============================================================================
// MED core · stroke.js — the hand: turns a polyline into stroke geometry.
//
//   resample  -> wobble (slow sideways wander, sums of sinusoids in arc length)
//             -> pressure along the stroke (a profile, jitter, or per-point input)
//             -> radius (nib width variation, and how much width follows pressure)
//
// Output G = { n, x, y, r, pr, s, t, turn, L, closed }  (typed arrays, device px)
//   r = radius, pr = pressure 0..1+, s = arc length, t = s / L, turn = bend (rad)
// Materials may edit G in their shape() hook (ballpoint skips, blobs, ...).
// =============================================================================
(function (M) {
"use strict";

// pressure profiles over t = 0..1 (multiplied by the stroke's base pressure)
M.profiles = {
    even:  t => 1,
    taper: t => 0.15 + 0.85 * M.smooth(0, 0.18, t) * M.smooth(1, 0.72, t),
    press: t => (0.55 + 0.45 * M.smooth(0, 0.04, t)) * (1 - 0.65 * t * t),   // heavy start, lifts off
    flick: t => 0.04 + 0.96 * M.smooth(0, 0.05, t) * Math.pow(1 - t, 0.8),    // quick touch, long tail
    swell: t => 0.3 + 0.7 * Math.sin(Math.PI * t),
    rise:  t => 0.1 + 0.9 * t,                                                // light to heavy
};

M.strokeGeometry = function (pts, o) {
    const rng = o.rng, r0 = Math.max(0.3, o.r);
    const step = Math.max(0.4, o.step || M.clamp(r0 * 0.5, 0.5, 6));
    const pp = o.pointPressure || null;

    // dedupe + resample (original vertices kept so corners stay sharp), tracking source pressure
    const X = [], Y = [], P = [];
    let last = -1;
    for (let k = 0; k < pts.length; k++) {
        const q = pts[k], qp = pp ? pp[k] : 1;
        if (last < 0) { X.push(q[0]); Y.push(q[1]); P.push(qp); last = k; continue; }
        const px = X[X.length - 1], py = Y[Y.length - 1], dx = q[0] - px, dy = q[1] - py, L = Math.hypot(dx, dy);
        if (L < 1e-6) continue;
        const ns = Math.ceil(L / step), p0 = P[P.length - 1];
        for (let j = 1; j <= ns; j++) { X.push(px + dx * j / ns); Y.push(py + dy * j / ns); P.push(p0 + (qp - p0) * j / ns); }
        last = k;
    }
    if (X.length === 0) return null;
    if (X.length === 1) { X.push(X[0] + 0.01); Y.push(Y[0]); P.push(P[0]); } // a dot

    let n = X.length;
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]));
    let L = cum[n - 1];
    const closed = n > 4 && L > 6 * r0 && Math.hypot(X[0] - X[n - 1], Y[0] - Y[n - 1]) < 1e-3 + 1e-6 * L;
    if (closed) { X.pop(); Y.pop(); P.pop(); cum.pop(); n--; }

    // sums of sinusoids in arc length; closed strokes use whole cycles so the ends meet
    const oct = [[1, 1], [0.45, 2.7], [0.2, 6.3]];
    const norm = 1 / Math.sqrt(oct.reduce((s, [a]) => s + a * a, 0) / 2);
    const wave = wl => {
        const terms = oct.map(([a, f]) => {
            let k = f / wl * (0.8 + 0.45 * rng());
            if (closed) k = Math.max(1, Math.round(k * L)) / L;
            return [a, k, rng() * Math.PI * 2];
        });
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            let v = 0;
            for (const [a, k, ph] of terms) v += a * Math.sin(2 * Math.PI * k * cum[i] + ph);
            out[i] = v * norm;
        }
        return out;
    };

    const lam = Math.max(1, o.wobbleLen || 100);
    const x = new Float32Array(n), y = new Float32Array(n);
    const wob = (o.wobbleAmp > 0 && L > 0) ? wave(lam) : null;
    for (let i = 0; i < n; i++) {
        if (!wob) { x[i] = X[i]; y[i] = Y[i]; continue; }
        const a = closed ? (i - 1 + n) % n : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
        const tx = X[b] - X[a], ty = Y[b] - Y[a], tl = Math.hypot(tx, ty) || 1;
        x[i] = X[i] - ty / tl * o.wobbleAmp * wob[i];
        y[i] = Y[i] + tx / tl * o.wobbleAmp * wob[i];
    }

    const prof = typeof o.profile === "function" ? o.profile : (M.profiles[o.profile] || M.profiles.even);
    const wv = wave(lam * 0.6), pj = wave(lam * 0.35);
    const r = new Float32Array(n), pr = new Float32Array(n), s = new Float32Array(n), t = new Float32Array(n);
    const base = o.pressure ?? 1, pw = o.pressureWidth ?? 0.15, wvar = o.widthVar ?? 0;
    for (let i = 0; i < n; i++) {
        s[i] = cum[i]; t[i] = L > 0 ? cum[i] / L : 0;
        const p = M.clamp(base * (closed ? 1 : prof(t[i])) * P[i] * (1 + (o.pressureJitter || 0) * pj[i] * 0.5), 0, 1.5);
        pr[i] = p;
        r[i] = r0 * Math.max(0.2, 1 + wvar * M.clamp(wv[i], -1.6, 1.6)) * (1 - pw + pw * Math.min(1, p));
    }

    // bend at each sample (for blobs, pooling)
    const turn = new Float32Array(n);
    for (let i = 1; i < n - 1; i++) {
        const a1 = Math.atan2(y[i] - y[i - 1], x[i] - x[i - 1]), a2 = Math.atan2(y[i + 1] - y[i], x[i + 1] - x[i]);
        let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d;
        turn[i] = d;
    }
    return { n, x, y, r, pr, s, t, turn, L, closed };
};

})(globalThis.MED = globalThis.MED || {});
