// =============================================================================
// MED core · field.js — Float32 image fields: noise, blur, cells, fibres.
// The toolkit surfaces are built from. All sizes are in device pixels.
// =============================================================================
(function (M) {
"use strict";
const F = M.F = {};

F.white = function (W, H, rng) {
    const a = new Float32Array(W * H);
    for (let i = 0; i < a.length; i++) a[i] = rng.gauss();
    return a;
};

// separable box blur, edge-clamped, O(N) whatever the radius
F.boxBlur = function (src, W, H, rx, ry = rx) {
    rx = Math.max(0, Math.round(rx)); ry = Math.max(0, Math.round(ry));
    let a = src;
    if (rx > 0) {
        const out = new Float32Array(W * H), inv = 1 / (2 * rx + 1);
        for (let y = 0; y < H; y++) {
            const o = y * W;
            let s = 0;
            for (let k = -rx; k <= rx; k++) s += a[o + M.clamp(k, 0, W - 1)];
            for (let x = 0; x < W; x++) {
                out[o + x] = s * inv;
                s += a[o + Math.min(W - 1, x + rx + 1)] - a[o + Math.max(0, x - rx)];
            }
        }
        a = out;
    }
    if (ry > 0) {
        const out = new Float32Array(W * H), inv = 1 / (2 * ry + 1);
        for (let x = 0; x < W; x++) {
            let s = 0;
            for (let k = -ry; k <= ry; k++) s += a[M.clamp(k, 0, H - 1) * W + x];
            for (let y = 0; y < H; y++) {
                out[y * W + x] = s * inv;
                s += a[Math.min(H - 1, y + ry + 1) * W + x] - a[Math.max(0, y - ry) * W + x];
            }
        }
        a = out;
    }
    return a === src ? Float32Array.from(src) : a;
};

// gaussian approximated by three box passes; sigma in px (x and y separately)
F.blur = function (src, W, H, sx, sy = sx) {
    const r = s => (s < 0.35 ? 0 : (Math.sqrt(4 * s * s + 1) - 1) / 2);
    const rx = r(sx), ry = r(sy);
    if (rx < 0.5 && ry < 0.5) return Float32Array.from(src);
    let a = src;
    for (let k = 0; k < 3; k++) a = F.boxBlur(a, W, H, rx, ry);
    return a;
};

// smooth value noise, gaussian lattice, features ~cell px across (cx, cy may differ)
F.valueNoise = function (W, H, cx, rng, cy = cx) {
    cx = Math.max(1, cx); cy = Math.max(1, cy);
    const gw = Math.ceil(W / cx) + 2, gh = Math.ceil(H / cy) + 2;
    const g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = rng.gauss();
    const IX = new Int32Array(W), TX = new Float32Array(W);
    for (let x = 0; x < W; x++) {
        const f = x / cx, i = f | 0, t = f - i;
        IX[x] = i; TX[x] = t * t * (3 - 2 * t);
    }
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
        const fy = y / cy, iy = fy | 0;
        let ty = fy - iy; ty = ty * ty * (3 - 2 * ty);
        const r0 = iy * gw, r1 = r0 + gw, o = y * W;
        for (let x = 0; x < W; x++) {
            const k = IX[x], tx = TX[x];
            const top = g[r0 + k] + (g[r0 + k + 1] - g[r0 + k]) * tx;
            const bot = g[r1 + k] + (g[r1 + k + 1] - g[r1 + k]) * tx;
            out[o + x] = top + (bot - top) * ty;
        }
    }
    return out;
};

// paper micro-grain at a physical feature size (cellPx). Below ~1.5 px the grain is
// sub-pixel: a softened per-pixel noise stands in, and materials widen their contact
// edge instead (see Surface.subSoft), so tone averages the way a real pixel would.
F.grain = function (W, H, cellPx, rng) {
    return F.zscore(cellPx < 1.5 ? F.boxBlur(F.white(W, H, rng), W, H, 1) : F.valueNoise(W, H, cellPx, rng));
};

// sum of value-noise octaves (cell, cell/2, ...)
F.fbm = function (W, H, cell, rng, oct = 3, gain = 0.5) {
    const out = new Float32Array(W * H);
    let amp = 1;
    for (let o = 0; o < oct; o++) {
        const n = F.valueNoise(W, H, cell / Math.pow(2, o), rng);
        for (let i = 0; i < out.length; i++) out[i] += amp * n[i];
        amp *= gain;
    }
    return out;
};

// cellular noise: distance to the nearest jittered feature point / cell (F1),
// optionally also F2 - F1 (ridges between cells)
F.worley = function (W, H, cell, rng, jitter = 1, wantEdge = false) {
    cell = Math.max(2, cell);
    const gw = Math.ceil(W / cell) + 1, gh = Math.ceil(H / cell) + 1;
    const PX = new Float32Array(gw * gh), PY = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        PX[gy * gw + gx] = (gx + 0.5 + (rng() - 0.5) * jitter) * cell;
        PY[gy * gw + gx] = (gy + 0.5 + (rng() - 0.5) * jitter) * cell;
    }
    const f1 = new Float32Array(W * H), edge = wantEdge ? new Float32Array(W * H) : null;
    for (let y = 0; y < H; y++) {
        const cy = Math.floor(y / cell);
        for (let x = 0; x < W; x++) {
            const cx = Math.floor(x / cell);
            let b1 = 1e18, b2 = 1e18;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = cy + dy; if (yy < 0 || yy >= gh) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = cx + dx; if (xx < 0 || xx >= gw) continue;
                    const k = yy * gw + xx, ex = PX[k] - x, ey = PY[k] - y, d2 = ex * ex + ey * ey;
                    if (d2 < b1) { b2 = b1; b1 = d2; } else if (d2 < b2) b2 = d2;
                }
            }
            const i = y * W + x;
            f1[i] = Math.sqrt(b1) / cell;
            if (edge) edge[i] = (Math.sqrt(b2) - Math.sqrt(b1)) / cell;
        }
    }
    return wantEdge ? { f1, edge } : f1;
};

// fibres: short random-walk curves splatted (bilinear) into a field.
//   o.density  fibres per mm²        o.lenPx  mean length
//   o.angle    mean angle (null = any) o.spread angle spread (rad)
//   o.curl     per-step angle change   o.ppm  px per mm (for density)
F.fibers = function (W, H, o, rng) {
    const out = new Float32Array(W * H);
    const area = (W * H) / (o.ppm * o.ppm);
    const count = Math.min(400000, Math.round(o.density * area));
    const step = 0.7;
    const splat = (x, y, w) => {
        const ix = Math.floor(x), iy = Math.floor(y);
        if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) return;
        const fx = x - ix, fy = y - iy, k = iy * W + ix;
        out[k] += w * (1 - fx) * (1 - fy); out[k + 1] += w * fx * (1 - fy);
        out[k + W] += w * (1 - fx) * fy; out[k + W + 1] += w * fx * fy;
    };
    for (let n = 0; n < count; n++) {
        let x = rng() * W, y = rng() * H;
        let th = o.angle == null ? rng() * Math.PI * 2 : o.angle + rng.gauss() * (o.spread || 0);
        const len = o.lenPx * (0.4 + 1.2 * rng()), w = (o.weight ?? 1) * (0.5 + rng());
        const steps = Math.max(1, Math.ceil(len / step));
        for (let s = 0; s < steps; s++) {
            splat(x, y, w);
            th += rng.gauss() * (o.curl || 0);
            x += Math.cos(th) * step; y += Math.sin(th) * step;
        }
    }
    return out;
};

// sample src at (x + amp*ux, y + amp*uy), bilinear, edge-clamped
F.warp = function (src, W, H, ux, uy, amp) {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        out[i] = F.sample(src, W, H, x + amp * ux[i], y + amp * uy[i]);
    }
    return out;
};

F.sample = function (a, W, H, x, y) {
    x = M.clamp(x, 0, W - 1.001); y = M.clamp(y, 0, H - 1.001);
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, k = iy * W + ix;
    const top = a[k] + (a[k + 1] - a[k]) * fx, bot = a[k + W] + (a[k + W + 1] - a[k + W]) * fx;
    return top + (bot - top) * fy;
};

F.stats = function (a) {
    let s = 0, s2 = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < a.length; i++) {
        const v = a[i]; s += v; s2 += v * v;
        if (v < lo) lo = v; if (v > hi) hi = v;
    }
    const mean = s / a.length;
    return { min: lo, max: hi, mean, sd: Math.sqrt(Math.max(0, s2 / a.length - mean * mean)) };
};

// in place: zero mean, unit std
F.zscore = function (a) {
    const { mean, sd } = F.stats(a), inv = 1 / Math.max(1e-12, sd);
    for (let i = 0; i < a.length; i++) a[i] = (a[i] - mean) * inv;
    return a;
};

// new field: each value replaced by its percentile (0..1), via a fine histogram.
// Makes thresholds meaningful: "the top 30% of the tooth" is tooth > 0.7.
F.equalize = function (a, bins = 4096) {
    const { min, max } = F.stats(a);
    const span = Math.max(1e-12, max - min), hist = new Float64Array(bins + 1);
    for (let i = 0; i < a.length; i++) hist[Math.min(bins - 1, ((a[i] - min) / span * bins) | 0)]++;
    const cdf = new Float64Array(bins + 1);
    for (let b = 0; b < bins; b++) cdf[b + 1] = cdf[b] + hist[b] / a.length;
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) {
        const f = (a[i] - min) / span * bins, b = Math.min(bins - 1, f | 0), t = f - b;
        out[i] = cdf[b] + (cdf[b + 1] - cdf[b]) * t;
    }
    return out;
};

// out[i] = sum of k_j * fields_j[i]
F.sum = function (n, ...terms) {
    const out = new Float32Array(n);
    for (const [f, k] of terms) for (let i = 0; i < n; i++) out[i] += k * f[i];
    return out;
};

F.map = function (a, fn) { for (let i = 0; i < a.length; i++) a[i] = fn(a[i], i); return a; };

})(globalThis.MED = globalThis.MED || {});
