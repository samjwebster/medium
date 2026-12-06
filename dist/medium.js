/* medium v1.0.0 | simulated drawing materials on simulated surfaces */
// ---- core/rng.js
// =============================================================================
// MED core · rng.js — seeded randomness, hash noise and small math helpers.
// No p5, no DOM: everything under the MED namespace so it never collides with
// p5's globals (random, noise, lerp, ...) and runs headless in node.
// =============================================================================
(function (M) {
"use strict";

// mulberry32 with a few conveniences hung off the function
M.rng = function (seed) {
    let a = (seed >>> 0) || 1;
    const f = () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = (lo, hi) => lo + (hi - lo) * f();
    f.int = n => Math.floor(f() * n);
    f.pick = arr => arr[Math.floor(f() * arr.length)];
    f.chance = p => f() < p;
    f.gauss = () => { // Box–Muller
        const u = 1 - f(), v = f();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    return f;
};

// combine integers into one 32-bit seed
M.mix32 = function (...xs) {
    let h = 0x811c9dc5;
    for (const x of xs) {
        h = Math.imul(h ^ (x | 0), 0x01000193);
        h ^= h >>> 13;
        h = Math.imul(h, 0x5bd1e995);
        h ^= h >>> 15;
    }
    return h >>> 0;
};

// integer lattice hash -> [0, 1)
M.hash2 = function (x, y, s) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b9);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
};
M.hash1 = (x, s) => M.hash2(x, 0x5f3759df, s);

// smooth value noise, roughly in [-1, 1]
M.vnoise1 = function (x, s) {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    const a = M.hash1(i, s) * 2 - 1, b = M.hash1(i + 1, s) * 2 - 1;
    return a + (b - a) * u;
};
M.vnoise2 = function (x, y, s) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = M.hash2(ix, iy, s), b = M.hash2(ix + 1, iy, s);
    const c = M.hash2(ix, iy + 1, s), d = M.hash2(ix + 1, iy + 1, s);
    const top = a + (b - a) * fx, bot = c + (d - c) * fx;
    return (top + (bot - top) * fy) * 2 - 1;
};
M.fbm1 = function (x, s, oct = 3) {
    let v = 0, amp = 1, sum = 0, f = 1;
    for (let o = 0; o < oct; o++) { v += amp * M.vnoise1(x * f, s + o * 131); sum += amp; amp *= 0.5; f *= 2.03; }
    return v / sum;
};
M.fbm2 = function (x, y, s, oct = 3) {
    let v = 0, amp = 1, sum = 0, f = 1;
    for (let o = 0; o < oct; o++) { v += amp * M.vnoise2(x * f, y * f, s + o * 131); sum += amp; amp *= 0.5; f *= 2.03; }
    return v / sum;
};

M.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
M.lerp = (a, b, t) => a + (b - a) * t;
M.smooth = function (e0, e1, x) {
    let t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
};

// colours: "#rgb", "#rrggbb", "rgb(r,g,b)", [r,g,b], or a p5.Color (via .levels)
M.rgb = function (col) {
    if (Array.isArray(col)) return [col[0], col[1], col[2]];
    if (col && col.levels) return col.levels.slice(0, 3);
    if (typeof col === "string") {
        let s = col.trim();
        if (s[0] === "#") {
            s = s.slice(1);
            if (s.length === 3) s = s.split("").map(c => c + c).join("");
            const n = parseInt(s.slice(0, 6), 16);
            return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        }
        const m = s.match(/[\d.]+/g);
        if (m && m.length >= 3) return [+m[0], +m[1], +m[2]];
    }
    return [0, 0, 0];
};
M.hex = c => "#" + c.map(v => Math.round(M.clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
M.lum = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

})(globalThis.MED = globalThis.MED || {});

;
// ---- core/field.js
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

;
// ---- core/surface.js
// =============================================================================
// MED core · surface.js — knobs, the surface registry, and the Surface itself.
//
// A surface has STATIC fields (built once per size/zoom/seed, cached):
//   tooth   0..1   percentile height of the grain (uniform: tooth > 0.7 = top 30%)
//   toothLo 0..1   tooth averaged over ~1 mm: the large undulations a broad tool bridges
//                  but a thin point follows (see M.toothFor)
//   height  px     physical relief used for lighting (bump * depth)
//   absorb  ~0..2  how far wet media wick (bleed / feathering), per pixel
//   grip    ~0..2  how hungrily dry media are scraped off (scales their reach)
//   mottle  z      large, soft unevenness in sizing (ink density varies with it)
//   paper   rgb    paper colour, per pixel
// and MUTABLE state that materials write into:
//   alb     rgb    current colour (paper + everything deposited)
//   relief  px     added thickness (paint, wax) -> lighting
//   gloss   0..1   sheen (graphite, oil, ballpoint) -> specular in present()
//   load    0..1   how full the tooth is with dry pigment (raises effective tooth)
//   cover   0..1   how much opaque pigment hides the paper (for the paper-look control)
//   buried  0..1   how much the surface's own relief is filled in (thick paint): lighting
//                  then shows the paint's relief instead of the weave/grain beneath
// =============================================================================
(function (M) {
"use strict";

// ---- knobs -------------------------------------------------------------------
// K: number slider   KS: select   KC: colour
M.K = (v, min, max, step, hint) => ({ v, min, max, step: step ?? +((max - min) / 100).toPrecision(2), hint });
M.KS = (v, options, hint) => ({ v, options, hint });
M.KC = (v, hint) => ({ v, color: true, hint });

// knob table -> plain values, later overrides win (undefined is ignored)
M.knobValues = function (knobs, ...overrides) {
    const o = {};
    for (const key in knobs) o[key] = knobs[key].v;
    for (const ov of overrides) if (ov) for (const key in ov) if (ov[key] !== undefined) o[key] = ov[key];
    return o;
};

// merge a base knob table with a spec's own knobs + `defaults` (values only)
M.mergeKnobs = function (base, own, defaults) {
    const out = {};
    for (const key in base) out[key] = Object.assign({}, base[key]);
    for (const key in own || {}) out[key] = Object.assign({}, own[key]);
    for (const key in defaults || {}) if (out[key]) out[key].v = defaults[key];
    return out;
};

M.hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// ---- surface registry ----------------------------------------------------------

M.SURFACE_KNOBS = () => ({
    color: M.KC("#f2eee4", "paper colour"),
    depth: M.K(0.04, 0, 0.25, 0.002, "relief std (mm): how strongly light reveals the grain"),
    absorb: M.K(1, 0, 3, 0.05, "wicking: how far wet media bleed and feather"),
    grip: M.K(1, 0.2, 2, 0.05, "tooth hunger: how much dry media each pass scrapes off"),
    tint: M.K(0.02, 0, 0.15, 0.002, "paper colour variation"),
});

M.GRAIN_MM = 0.05; // typical size of paper micro-grain

M.surfaces = {};
// spec: { name, label, note, defaults:{color,depth,...}, knobs:{own}, build(ctx) }
//   build(ctx) gets { W, H, ppm, mm(v), rng, k, F, M } and returns
//   { bump (required, any scale), tooth?, absorb? (field, ~mean 1), mottle?, tint?, fleck? (0..1), fleckColor? }
M.defineSurface = function (spec) {
    spec.knobs = M.mergeKnobs(M.SURFACE_KNOBS(), spec.knobs, spec.defaults);
    M.surfaces[spec.name] = spec;
    return spec;
};

// ---- building the static fields --------------------------------------------------

function buildRegion(spec, kv, W, H, ppm, seed) {
    const F = M.F, n = W * H;
    const rng = M.rng(M.mix32(seed, M.hashStr(spec.name)));
    const ctx = { W, H, ppm, mm: v => v * ppm, rng, k: kv, F, M };
    const b = spec.build(ctx);

    const bump = F.zscore(Float32Array.from(b.bump));
    const height = new Float32Array(n), hk = kv.depth * ppm;
    for (let i = 0; i < n; i++) height[i] = bump[i] * hk;
    // tooth: what dry media catch on. The relief plus the paper's micro-grain, so even
    // smooth papers give thin tools some texture (surfaces can override with b.tooth).
    let tooth = b.tooth;
    if (!tooth) {
        tooth = F.sum(n, [bump, 1], [F.grain(W, H, M.GRAIN_MM * ppm, rng), kv.microGrain ?? 0.45]);
    }
    tooth = F.equalize(tooth);
    const toothLo = F.blur(tooth, W, H, 0.6 * ppm);

    const absorb = new Float32Array(n);
    if (b.absorb) {
        const { mean } = F.stats(b.absorb);
        for (let i = 0; i < n; i++) absorb[i] = kv.absorb * Math.max(0.05, b.absorb[i] / Math.max(1e-6, mean));
    } else absorb.fill(kv.absorb);
    const grip = new Float32Array(n).fill(kv.grip);

    const mottle = b.mottle ? F.zscore(b.mottle)
        : F.zscore(F.sum(n, [F.valueNoise(W, H, 6 * ppm, rng), 1], [F.valueNoise(W, H, 2 * ppm, rng), 0.5]));
    const tint = b.tint ? F.zscore(b.tint) : mottle;

    const col = M.rgb(kv.color), fc = M.rgb(b.fleckColor || spec.fleckColor || "#000");
    const paper = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const t = 1 + kv.tint * tint[i], f = b.fleck ? M.clamp(b.fleck[i], 0, 1) : 0;
        for (let c = 0; c < 3; c++) paper[i * 3 + c] = M.clamp(col[c] * t * (1 - f) + fc[c] * f, 0, 255);
    }
    return { tooth, toothLo, height, absorb, grip, mottle, paper };
}

const CACHE = new Map(), CACHE_MAX = 6;

// layout: [{ surface: name, knobs: {...}, x, y, w, h }] in device px (rects tile the canvas)
M.buildSurfaceFields = function (W, H, ppm, seed, layout) {
    const key = JSON.stringify([W, H, +ppm.toFixed(4), seed, layout]);
    if (CACHE.has(key)) return CACHE.get(key);
    const n = W * H;
    const out = {
        tooth: new Float32Array(n).fill(0.5), toothLo: new Float32Array(n).fill(0.5), height: new Float32Array(n), absorb: new Float32Array(n).fill(1),
        grip: new Float32Array(n).fill(1), mottle: new Float32Array(n), paper: new Float32Array(n * 3).fill(240),
        regionId: new Uint8Array(n), regions: [],
    };
    layout.forEach((reg, ri) => {
        const spec = M.surfaces[reg.surface];
        if (!spec) throw new Error("unknown surface: " + reg.surface);
        const x0 = Math.max(0, Math.round(reg.x)), y0 = Math.max(0, Math.round(reg.y));
        const x1 = Math.min(W, Math.round(reg.x + reg.w)), y1 = Math.min(H, Math.round(reg.y + reg.h));
        const rw = x1 - x0, rh = y1 - y0;
        if (rw <= 0 || rh <= 0) return;
        const kv = M.knobValues(spec.knobs, reg.knobs);
        const f = buildRegion(spec, kv, rw, rh, ppm, M.mix32(seed, ri));
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
            const s = y * rw + x, d = (y0 + y) * W + x0 + x;
            out.tooth[d] = f.tooth[s]; out.toothLo[d] = f.toothLo[s]; out.height[d] = f.height[s]; out.absorb[d] = f.absorb[s];
            out.grip[d] = f.grip[s]; out.mottle[d] = f.mottle[s]; out.regionId[d] = ri;
            out.paper[d * 3] = f.paper[s * 3]; out.paper[d * 3 + 1] = f.paper[s * 3 + 1]; out.paper[d * 3 + 2] = f.paper[s * 3 + 2];
        }
        out.regions[ri] = ({ surface: reg.surface, label: spec.label, x: x0, y: y0, w: rw, h: rh, color: M.rgb(kv.color) });
    });
    CACHE.set(key, out);
    while (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    return out;
};

// ---- the Surface: static fields + mutable marks ----------------------------------

M.OVER = 0; M.MULTIPLY = 1; M.SCREEN = 2;

M.Surface = class Surface {
    constructor(W, H, ppm, seed, layout) {
        if (typeof layout === "string") layout = [{ surface: layout, x: 0, y: 0, w: W, h: H }];
        Object.assign(this, { W, H, ppm, seed, layout });
        Object.assign(this, M.buildSurfaceFields(W, H, ppm, seed, layout));
        // how much finer than a pixel the grain is -> extra softness for dry-media contact
        this.subSoft = M.clamp(0.3 * (1 - M.GRAIN_MM * ppm / 1.5), 0, 0.3);
        const n = W * H;
        this.alb = new Float32Array(n * 3);
        this.relief = new Float32Array(n);
        this.gloss = new Float32Array(n);
        this.load = new Float32Array(n);
        this.cover = new Float32Array(n);
        this.buried = new Float32Array(n);
        this.reset();
    }
    reset() {
        this.alb.set(this.paper);
        this.relief.fill(0); this.gloss.fill(0); this.load.fill(0); this.cover.fill(0); this.buried.fill(0);
    }
    index(x, y) { return M.clamp(Math.floor(y), 0, this.H - 1) * this.W + M.clamp(Math.floor(x), 0, this.W - 1); }
    // the base colour of the surface region at (x, y) (no flecks / tint)
    baseAt(x, y) { const r = this.regions[this.regionId[this.index(x, y)]]; return r ? r.color : this.paperAt(x, y); }
    paperAt(x, y) { const j = this.index(x, y) * 3; return [this.paper[j], this.paper[j + 1], this.paper[j + 2]]; }
    colorAt(x, y) { const j = this.index(x, y) * 3; return [this.alb[j], this.alb[j + 1], this.alb[j + 2]]; }

    // lay colour c over pixel i with strength a in a blend mode
    paint(i, c, a, mode) {
        if (!(a > 0)) return;
        if (a > 1) a = 1;
        const A = this.alb, j = i * 3;
        if (mode === 1) {          // multiply: transparent pigment (ink, watercolour, graphite)
            A[j] *= 1 - a * (1 - c[0] / 255); A[j + 1] *= 1 - a * (1 - c[1] / 255); A[j + 2] *= 1 - a * (1 - c[2] / 255);
        } else if (mode === 2) {   // screen: light transparent ink on dark paper
            A[j] = 255 - (255 - A[j]) * (1 - a * c[0] / 255);
            A[j + 1] = 255 - (255 - A[j + 1]) * (1 - a * c[1] / 255);
            A[j + 2] = 255 - (255 - A[j + 2]) * (1 - a * c[2] / 255);
        } else {                   // over: opaque pigment (chalk, paint, wax)
            A[j] += (c[0] - A[j]) * a; A[j + 1] += (c[1] - A[j + 1]) * a; A[j + 2] += (c[2] - A[j + 2]) * a;
            this.cover[i] += (1 - this.cover[i]) * a;
        }
    }
};

})(globalThis.MED = globalThis.MED || {});

;
// ---- core/stroke.js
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

;
// ---- core/raster.js
// =============================================================================
// MED core · raster.js — stroke geometry -> a per-pixel "stroke field".
//
// The stroke is a chain of tapered capsules (one per segment). Every pixel within
// reach gets the values of its *nearest* capsule:
//   d   signed distance to the edge in px (+ inside, - outside)  -> AA, bleed, edge effects
//   s   arc length along the stroke (px)                        -> running out of ink/paint
//   v   across the stroke, -1..1 inside (beyond outside)         -> streaks, bristles, nib profile
//   pr  pressure                                                  -> how hard the tool bites
//   dx,dy  stroke direction                                       -> anisotropic effects
//   r   local radius (px)
// Taking the max over capsules makes the stroke a union: it covers each pixel once,
// however it overlaps itself (so one stroke never darkens itself).
// Pure JS, no canvas: identical in every browser and in node.
// =============================================================================
(function (M) {
"use strict";

const FIELDS = ["d", "s", "v", "pr", "dx", "dy", "r"];

// pool: a plain object reused between strokes so we don't churn big arrays
M.rasterize = function (G, pad, W, H, pool = {}) {
    const n0 = G.n;
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, maxR = 0;
    for (let i = 0; i < n0; i++) {
        if (G.x[i] < minx) minx = G.x[i]; if (G.x[i] > maxx) maxx = G.x[i];
        if (G.y[i] < miny) miny = G.y[i]; if (G.y[i] > maxy) maxy = G.y[i];
        if (G.r[i] > maxR) maxR = G.r[i];
    }
    const reach = maxR + pad + 1;
    const x0 = Math.max(0, Math.floor(minx - reach)), x1 = Math.min(W, Math.ceil(maxx + reach));
    const y0 = Math.max(0, Math.floor(miny - reach)), y1 = Math.min(H, Math.ceil(maxy + reach));
    if (x1 <= x0 || y1 <= y0) return null;
    const w = x1 - x0, h = y1 - y0, n = w * h;

    if (!pool.cap || pool.cap < n) {
        pool.cap = Math.max(n, Math.round((pool.cap || 0) * 1.5));
        for (const f of FIELDS) pool[f] = new Float32Array(pool.cap);
    }
    const D = pool.d.subarray(0, n), S = pool.s.subarray(0, n), V = pool.v.subarray(0, n), PR = pool.pr.subarray(0, n);
    const DX = pool.dx.subarray(0, n), DY = pool.dy.subarray(0, n), RR = pool.r.subarray(0, n);
    D.fill(-1e9);

    const segs = G.closed ? n0 : n0 - 1;
    for (let i = 0; i < segs; i++) {
        const j = (i + 1) % n0;
        const ax = G.x[i], ay = G.y[i], bx = G.x[j], by = G.y[j];
        const ra = G.r[i], rb = G.r[j], pa = G.pr[i], pb = G.pr[j], sa = G.s[i];
        let ux = bx - ax, uy = by - ay;
        const len = Math.hypot(ux, uy);
        if (len > 1e-9) { ux /= len; uy /= len; } else { ux = 1; uy = 0; }
        const rch = Math.max(ra, rb) + pad + 1;
        const sx0 = Math.max(x0, Math.floor(Math.min(ax, bx) - rch)), sx1 = Math.min(x1, Math.ceil(Math.max(ax, bx) + rch));
        const sy0 = Math.max(y0, Math.floor(Math.min(ay, by) - rch)), sy1 = Math.min(y1, Math.ceil(Math.max(ay, by) + rch));
        const invLen = len > 1e-9 ? 1 / len : 0;
        for (let yy = sy0; yy < sy1; yy++) {
            const cy = yy + 0.5 - ay, row = (yy - y0) * w - x0;
            for (let xx = sx0; xx < sx1; xx++) {
                const cx = xx + 0.5 - ax;
                let t = (cx * ux + cy * uy) * invLen;
                t = t < 0 ? 0 : t > 1 ? 1 : t;
                const qx = cx - ux * t * len, qy = cy - uy * t * len;
                const rr = ra + (rb - ra) * t;
                const val = rr - Math.sqrt(qx * qx + qy * qy);
                const li = row + xx;
                if (val > D[li]) {
                    D[li] = val;
                    S[li] = sa + t * len;
                    V[li] = (ux * cy - uy * cx) / rr;
                    PR[li] = pa + (pb - pa) * t;
                    DX[li] = ux; DY[li] = uy; RR[li] = rr;
                }
            }
        }
    }
    return { x0, y0, w, h, n, W, H, d: D, s: S, v: V, pr: PR, dx: DX, dy: DY, r: RR, G, pad };
};

// visit every pixel of a raster within `pad` px of the stroke: fn(li, gi, gx, gy, d)
M.each = function (R, pad, fn) {
    const { x0, y0, w, h, W, d } = R, lim = -pad;
    for (let y = 0; y < h; y++) {
        const gy = y0 + y, row = y * w, grow = gy * W + x0;
        for (let x = 0; x < w; x++) {
            const li = row + x, dd = d[li];
            if (dd < lim) continue;
            fn(li, grow + x, x0 + x, gy, dd);
        }
    }
};

})(globalThis.MED = globalThis.MED || {});

// =============================================================================
// Region fills: polygons (rings, even-odd, e.g. an outer ring + holes)
// -> the same stroke field, so any material can fill an area.
//   d   signed distance to the boundary, capped at `cap` px inside (materials only
//       care about the edge zone: rims, bleed, broken edges)
//   v   position across the fill direction / r   (streaks run along `angle`)
//   s   position along the fill direction (px)
//   r   = cap,  pr = pressure,  dx/dy = fill direction
// =============================================================================
(function (M) {
"use strict";

M.rasterizeFill = function (rings, o, W, H, pool = {}) {
    const cap = Math.max(1, o.cap), pad = o.pad, ca = Math.cos(o.angle || 0), sa = Math.sin(o.angle || 0);
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const ring of rings) for (const [x, y] of ring) {
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    const reach = pad + 1;
    const x0 = Math.max(0, Math.floor(minx - reach)), x1 = Math.min(W, Math.ceil(maxx + reach));
    const y0 = Math.max(0, Math.floor(miny - reach)), y1 = Math.min(H, Math.ceil(maxy + reach));
    if (x1 <= x0 || y1 <= y0) return null;
    const w = x1 - x0, h = y1 - y0, n = w * h;
    if (!pool.cap || pool.cap < n) {
        pool.cap = Math.max(n, Math.round((pool.cap || 0) * 1.5));
        for (const f of ["d", "s", "v", "pr", "dx", "dy", "r"]) pool[f] = new Float32Array(pool.cap);
    }
    const D = pool.d.subarray(0, n), S = pool.s.subarray(0, n), V = pool.v.subarray(0, n), PR = pool.pr.subarray(0, n);
    const DX = pool.dx.subarray(0, n), DY = pool.dy.subarray(0, n), RR = pool.r.subarray(0, n);

    // 1. inside/outside by even-odd scanline at pixel centres
    const inside = new Uint8Array(n), xs = [];
    for (let yy = y0; yy < y1; yy++) {
        const cy = yy + 0.5;
        xs.length = 0;
        for (const ring of rings) for (let i = 0, m = ring.length; i < m; i++) {
            const a = ring[i], b = ring[(i + 1) % m];
            if ((a[1] <= cy) !== (b[1] <= cy)) xs.push(a[0] + (cy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
        }
        xs.sort((p, q) => p - q);
        const row = (yy - y0) * w;
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const xa = Math.max(x0, Math.ceil(xs[k] - 0.5)), xb = Math.min(x1, Math.ceil(xs[k + 1] - 0.5));
            for (let xx = xa; xx < xb; xx++) inside[row + xx - x0] = 1;
        }
    }
    // 2. unsigned distance to the boundary, only within `lim` of an edge
    const lim = Math.max(cap, pad) + 1;
    const dist = new Float32Array(n).fill(lim);
    for (const ring of rings) for (let i = 0, m = ring.length; i < m; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % m];
        let ux = bx - ax, uy = by - ay;
        const len = Math.hypot(ux, uy), inv = len > 1e-9 ? 1 / len : 0;
        if (len > 1e-9) { ux /= len; uy /= len; }
        const sx0 = Math.max(x0, Math.floor(Math.min(ax, bx) - lim)), sx1 = Math.min(x1, Math.ceil(Math.max(ax, bx) + lim));
        const sy0 = Math.max(y0, Math.floor(Math.min(ay, by) - lim)), sy1 = Math.min(y1, Math.ceil(Math.max(ay, by) + lim));
        for (let yy = sy0; yy < sy1; yy++) {
            const cy = yy + 0.5 - ay, row = (yy - y0) * w - x0;
            for (let xx = sx0; xx < sx1; xx++) {
                const cx = xx + 0.5 - ax;
                let t = (cx * ux + cy * uy) * inv; t = t < 0 ? 0 : t > 1 ? 1 : t;
                const qx = cx - ux * t * len, qy = cy - uy * t * len, dd = Math.sqrt(qx * qx + qy * qy);
                if (dd < dist[row + xx]) dist[row + xx] = dd;
            }
        }
    }
    const pr = o.pressure ?? 1;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const li = yy * w + xx, gx = x0 + xx + 0.5, gy = y0 + yy + 0.5;
        D[li] = inside[li] ? Math.min(dist[li], cap) : -dist[li];
        S[li] = gx * ca + gy * sa - (o.s0 || 0);
        V[li] = (-gx * sa + gy * ca) / cap;
        PR[li] = pr; DX[li] = ca; DY[li] = sa; RR[li] = cap;
    }
    // a pseudo geometry (the outer ring) for materials that look at G
    const outer = rings[0], gn = Math.max(2, outer.length);
    const G = { n: gn, x: new Float32Array(gn), y: new Float32Array(gn), r: new Float32Array(gn).fill(cap),
        pr: new Float32Array(gn).fill(pr), s: new Float32Array(gn), t: new Float32Array(gn), turn: new Float32Array(gn), L: 0, closed: true, fill: true };
    for (let i = 0; i < gn; i++) { const p = outer[i % outer.length]; G.x[i] = p[0]; G.y[i] = p[1]; }
    return { x0, y0, w, h, n, W, H, d: D, s: S, v: V, pr: PR, dx: DX, dy: DY, r: RR, G, pad };
};

})(globalThis.MED = globalThis.MED || {});

;
// ---- core/medium.js
// =============================================================================
// MED core · medium.js — materials registry, the Medium (one drawing), lighting.
//
//   const med = new MED.Medium({ width, height, scale, ppm, seed, surface })
//   med.stroke(pts, { material: "chalk", color: "#fff", size: 5, ... })
//   med.present(ctx2d)         // draws what changed since last present
//
// Pipeline for one stroke:
//   pts --(hand: strokeGeometry)--> G --(material.shape)--> G'
//       --(rasterize)--> R (stroke field) --(material.apply: R x Surface)--> marks
// and at present(): marks x light (height + relief -> shading, gloss -> sheen).
// =============================================================================
(function (M) {
"use strict";

// ---- materials -----------------------------------------------------------------

M.MATERIAL_KNOBS = () => ({
    size: M.K(1, 0.05, 40, 0.05, "width at full pressure (mm)"),
    opacity: M.K(0.9, 0, 1, 0.01, "strength of one pass"),
    pressure: M.K(0.7, 0.05, 1, 0.01, "how hard the tool is pressed"),
    profile: M.KS("taper", Object.keys(M.profiles), "pressure along the stroke"),
    wobble: M.K(0.07, 0, 2, 0.01, "sideways wander of the hand (mm)"),
    wobbleLen: M.K(30, 2, 150, 1, "wavelength of the wander (mm)"),
    widthVar: M.K(0.12, 0, 0.6, 0.01, "width variation along the stroke"),
    pressureJitter: M.K(0.1, 0, 0.8, 0.01, "pressure unsteadiness"),
});

M.materials = {};
// spec: {
//   name, label, note (how it works), color, colorOnDark,
//   knobs: {own knobs}, defaults: {base knob values},
//   pressureWidth (0..1: width follows pressure), stepMm (resample step),
//   pad(k, c) -> px of reach outside the stroke (bleed, dust)      [default 1.5]
//   shape(G, k, c)  -> edit geometry (pressure skips, blobs)        [optional]
//   apply(R, S, k, c) -> deposit into the Surface                   [required]
// }
// c = { col, mode, dark, paper, seed, rng, ppm, G }
M.defineMaterial = function (spec) {
    spec.knobs = M.mergeKnobs(M.MATERIAL_KNOBS(), spec.knobs, spec.defaults);
    M.materials[spec.name] = spec;
    return spec;
};

// ---- deposit helpers shared by materials ------------------------------------------

M.cov = d => (d >= 0.5 ? 1 : d <= -0.5 ? 0 : d + 0.5);           // 1px anti-aliased edge

// transparent media: multiply on light paper, screen on dark
M.glaze = (col, paper) => (M.lum(col) <= M.lum(paper) + 10 ? M.MULTIPLY : M.SCREEN);

// Dry-media contact. tooth is a percentile, so `reach` IS the fraction of the paper
// the tool touches: reach 0.3 -> the top 30% of the grain. load (pigment already in
// the tooth) raises the surface so later passes fill in.
M.contact = (tooth, load, reach, soft) => {
    const te = tooth + load, th = 1 - reach;
    return M.smooth(th - soft, th + soft, te);
};

// The tooth as a tool of radius rPx feels it: a thin point flexes into the large
// undulations (follows them, so only fine grain matters), a broad stick bridges them.
M.toothFor = (S, gi, rPx) => {
    const follow = M.clamp(1 - rPx / (1.6 * S.ppm), 0, 0.9);
    return S.tooth[gi] - follow * (S.toothLo[gi] - 0.5);
};

// combine two strengths like two passes of the same pigment
M.union = (a, b) => 1 - (1 - a) * (1 - b);

// ---- the Medium ----------------------------------------------------------------------

M.Medium = class Medium {
    // width/height: device pixels. scale: device px per input unit (pixelDensity).
    // ppm: device px per mm. surface: name | {surface, knobs} | [{surface, knobs, x, y, w, h}] (input units)
    constructor(o = {}) {
        this.W = Math.round(o.width); this.H = Math.round(o.height);
        this.scale = o.scale || 1;
        this.ppm = o.ppm || Math.min(this.W, this.H) / 200;
        this.seed = o.seed ?? 7;
        let layout = o.surface || "hotPress";
        if (typeof layout === "string") layout = { surface: layout };
        if (!Array.isArray(layout)) layout = [Object.assign({ x: 0, y: 0, w: this.W / this.scale, h: this.H / this.scale }, layout)];
        const sc = this.scale;
        layout = layout.map(r => ({ surface: r.surface, knobs: r.knobs || {}, x: r.x * sc, y: r.y * sc, w: r.w * sc, h: r.h * sc }));
        this.S = new M.Surface(this.W, this.H, this.ppm, this.seed, layout);
        // paper: how strongly the paper itself shows (0 = flat, even sheet; 1 = full texture).
        // Only its LOOK: tooth/absorbency/grip still act on the materials. paperRelief and
        // paperTone (if set) override it separately for the relief shading and colour variation.
        this.light = Object.assign({ azimuth: 125, elevation: 40, strength: 1, sheen: 1, paper: 0.6 }, o.light);
        this.knobs = {};    // per-material knob overrides
        this.colors = {};   // per-material colour overrides
        this.material = o.material || "ink";
        this.pool = {};
        this.count = 0;
        this.dirty = [0, 0, this.W, this.H];
    }

    reset() { this.S.reset(); this.count = 0; this.dirty = [0, 0, this.W, this.H]; }

    defaultColor(mat, x, y) {
        const paper = this.S.baseAt(x, y);
        return M.lum(paper) < 110 && mat.colorOnDark ? mat.colorOnDark : mat.color;
    }

    // pts: [[x, y], ...] in input units. Returns the stroke's raster bbox, or null.
    stroke(pts, opts = {}) {
        if (!pts || pts.length < 1) return null;
        const mat = M.materials[opts.material || this.material];
        if (!mat) throw new Error("unknown material: " + (opts.material || this.material));
        const k = M.knobValues(mat.knobs, this.knobs[mat.name], opts);
        const sc = this.scale, ppm = this.ppm;
        const dpts = pts.map(p => [p[0] * sc, p[1] * sc]);
        const seed = M.mix32(this.seed, opts.seed ?? this.count, 0x51ed);
        this.count++;
        const rng = M.rng(seed);

        const G = M.strokeGeometry(dpts, {
            r: k.size * ppm / 2, rng, step: mat.stepMm ? mat.stepMm * ppm : undefined,
            wobbleAmp: k.wobble * ppm, wobbleLen: k.wobbleLen * ppm, widthVar: k.widthVar,
            pressure: k.pressure, profile: k.profile, pressureJitter: k.pressureJitter,
            pressureWidth: k.pressureWidth ?? mat.pressureWidth, pointPressure: opts.pointPressure,
        });
        if (!G) return null;
        const paper = this.S.baseAt(G.x[0], G.y[0]);
        const col = M.rgb(opts.color ?? this.colors[mat.name] ?? this.defaultColor(mat, G.x[0], G.y[0]));
        const c = { col, paper, dark: M.lum(paper) < 110, mode: M.glaze(col, paper), seed, rng, ppm, G, k };
        if (mat.shape) mat.shape(G, k, c);
        const pad = mat.pad ? mat.pad(k, c) : 1.5;
        const R = M.rasterize(G, pad, this.W, this.H, this.pool);
        if (!R) return null;
        mat.apply(R, this.S, k, c);
        this.markDirty(R.x0, R.y0, R.x0 + R.w, R.y0 + R.h);
        return { x: R.x0, y: R.y0, w: R.w, h: R.h };
    }

    // Fill a region with a material: rings = [[x, y], ...] closed polylines (even-odd,
    // e.g. [outer, hole, ...]), in input units.
    //   opts: material, color, pressure, angle (streak direction, rad),
    //         fromEdge: s starts at the region's leading edge (so paint runs out across it),
    //         edge (mm): how deep the edge zone reaches (rims, broken edges); default = size/2
    fill(rings, opts = {}) {
        if (!rings || !rings.length) return null;
        const mat = M.materials[opts.material || this.material];
        if (!mat) throw new Error("unknown material: " + (opts.material || this.material));
        const k = M.knobValues(mat.knobs, this.knobs[mat.name], opts);
        const sc = this.scale, ppm = this.ppm;
        const drings = rings.filter(r => r.length > 2).map(r => r.map(p => [p[0] * sc, p[1] * sc]));
        if (!drings.length) return null;
        const seed = M.mix32(this.seed, opts.seed ?? this.count, 0xf111);
        this.count++;
        const rng = M.rng(seed);
        const cap = (opts.edge ?? k.size / 2) * ppm;
        const fx = drings[0][0][0], fy = drings[0][0][1];
        const paper = this.S.baseAt(fx, fy);
        const col = M.rgb(opts.color ?? this.colors[mat.name] ?? this.defaultColor(mat, fx, fy));
        // pseudo geometry first so pad() can look at it
        const c = { col, paper, dark: M.lum(paper) < 110, mode: M.glaze(col, paper), seed, rng, ppm, k, fill: true,
            G: { n: 1, x: [fx], y: [fy], r: [cap], pr: [k.pressure], s: [0], t: [0], turn: [0], L: 0, closed: true, fill: true } };
        const pad = mat.pad ? mat.pad(k, c) : 1.5;
        // fromEdge: measure s (arc length, which drives running out of paint) from the region's
        // own leading edge along `angle`, instead of from the canvas origin
        let s0 = 0;
        if (opts.fromEdge) {
            const ca = Math.cos(opts.angle || 0), sa = Math.sin(opts.angle || 0);
            s0 = Infinity;
            for (const r of drings) for (const p of r) s0 = Math.min(s0, p[0] * ca + p[1] * sa);
        }
        const R = M.rasterizeFill(drings, { cap, pad, angle: opts.angle || 0, pressure: k.pressure, s0 }, this.W, this.H, this.pool);
        if (!R) return null;
        c.G = R.G;
        mat.apply(R, this.S, k, c);
        this.markDirty(R.x0, R.y0, R.x0 + R.w, R.y0 + R.h);
        return { x: R.x0, y: R.y0, w: R.w, h: R.h };
    }

    markDirty(x0, y0, x1, y1) {
        // whole pixels only: the shader indexes its buffers with these
        x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
        const d = this.dirty;
        this.dirty = d ? [Math.min(d[0], x0), Math.min(d[1], y0), Math.max(d[2], x1), Math.max(d[3], y1)] : [x0, y0, x1, y1];
    }

    // shade the dirty region (or all) into RGBA bytes `data` (W*H*4); returns the rect
    renderInto(data, full = false) {
        let r = full ? [0, 0, this.W, this.H] : this.dirty;
        this.dirty = null;
        if (!r) return null;
        // +1px: normals look at neighbours
        r = [Math.max(0, r[0] - 1), Math.max(0, r[1] - 1), Math.min(this.W, r[2] + 1), Math.min(this.H, r[3] + 1)];
        shade(this, data, r);
        return r;
    }

    // draw changes onto a 2D canvas context (device pixels, ignores transforms)
    present(ctx, full = false) {
        if (!this._img || this._img.width !== this.W || this._img.height !== this.H) {
            this._img = ctx.createImageData(this.W, this.H);
            full = true;
        }
        const r = this.renderInto(this._img.data, full);
        if (r) ctx.putImageData(this._img, 0, 0, r[0], r[1], r[2] - r[0], r[3] - r[1]);
    }
};

// ---- lighting -----------------------------------------------------------------------
// height = surface relief + deposited relief; Lambert shading normalised so flat = 1,
// plus a sheen term wherever gloss > 0 (graphite, oil, wax).
function shade(med, out, [x0, y0, x1, y1]) {
    const { W, H, S, light } = med;
    const az = light.azimuth * Math.PI / 180, el = M.clamp(light.elevation, 2, 90) * Math.PI / 180;
    const Lx = Math.cos(el) * Math.cos(az), Ly = -Math.cos(el) * Math.sin(az), Lz = Math.sin(el);
    let Hx = Lx, Hy = Ly, Hz = Lz + 1;
    const hl = Math.hypot(Hx, Hy, Hz); Hx /= hl; Hy /= hl; Hz /= hl;
    const k = light.strength, sheen = light.sheen, invLz = 1 / Lz;
    const pl = light.paper ?? 1, pRel = light.paperRelief ?? pl, flatten = 1 - (light.paperTone ?? pl);
    const ht = S.height, rel = S.relief, A = S.alb, gl = S.gloss, P = S.paper, cov = S.cover, rid = S.regionId, bur = S.buried;
    const flat = S.regions.map(r => (r ? r.color : [0, 0, 0]));
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const i = y * W + x;
            const il = x > 0 ? i - 1 : i, ir = x < W - 1 ? i + 1 : i;
            const iu = y > 0 ? i - W : i, id = y < H - 1 ? i + W : i;
            const pk = pRel * (1 - bur[i]);
            const nx = 0.5 * (pk * (ht[il] - ht[ir]) + rel[il] - rel[ir]);
            const ny = 0.5 * (pk * (ht[iu] - ht[id]) + rel[iu] - rel[id]);
            const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
            const ndl = (nx * Lx + ny * Ly + Lz) * inv;
            let f = 1 + k * ((ndl > 0 ? ndl : 0) * invLz - 1);
            f = f < 0.15 ? 0.15 : f > 2 ? 2 : f;
            let sp = 0;
            const g = gl[i];
            if (g > 0.001 && sheen > 0) {
                const ndh = (nx * Hx + ny * Hy + Hz) * inv;
                sp = g * sheen * (28 + 120 * Math.pow(ndh > 0 ? ndh : 0, 30));
            }
            const j = i * 3, o = i * 4;
            let cr = A[j], cg = A[j + 1], cb = A[j + 2];
            if (flatten > 0) {
                // pull the paper's own colour variation toward its flat colour, through any
                // transparent marks (ratio), but not under opaque pigment (cover)
                const t = flatten * (1 - cov[i]), fc = flat[rid[i]];
                cr *= 1 + t * (fc[0] / Math.max(1, P[j]) - 1);
                cg *= 1 + t * (fc[1] / Math.max(1, P[j + 1]) - 1);
                cb *= 1 + t * (fc[2] / Math.max(1, P[j + 2]) - 1);
            }
            out[o] = cr * f + sp; out[o + 1] = cg * f + sp; out[o + 2] = cb * f + sp; out[o + 3] = 255;
        }
    }
}

})(globalThis.MED = globalThis.MED || {});

;
// ---- surfaces/papers.js
// =============================================================================
// MED surfaces · papers
// Each build() returns a `bump` (the shape of the grain; any scale) and optionally
// `tooth` (what dry media catch on, defaults to bump), `absorb` (wicking map),
// `tint` (colour variation), `fleck` + `fleckColor` (inclusions).
// =============================================================================
(function (M) {
"use strict";
const { F } = M;

// fine paper grain shared by most papers: softened white noise + small clumps
function grain(c, clumpMm = 0.12) {
    const { W, H, rng, ppm } = c;
    const fine = F.grain(W, H, M.GRAIN_MM * ppm, rng);
    const clumps = F.zscore(F.valueNoise(W, H, Math.max(2, clumpMm * ppm), rng));
    return F.sum(W * H, [fine, 0.65], [clumps, 0.35]);
}

// pebbly domes: 1 - F1^2 of cellular noise, softened
function pebbles(c, cellMm, softMm = 0.1) {
    const { W, H, rng, ppm } = c;
    const f1 = F.worley(W, H, cellMm * ppm, rng, 1);
    for (let i = 0; i < f1.length; i++) f1[i] = 1 - f1[i] * f1[i];
    return F.zscore(F.blur(f1, W, H, softMm * ppm));
}

M.defineSurface({
    name: "hotPress", label: "Hot-press",
    note: "Smooth, hard-sized watercolour/drawing paper. Barely any tooth, ink stays crisp, dry media skate across.",
    defaults: { color: "#f5f2ea", depth: 0.012, absorb: 0.55, grip: 0.85, tint: 0.01 },
    build(c) {
        const { W, H, rng, mm } = c;
        const roll = F.zscore(F.valueNoise(W, H, mm(2), rng));
        return { bump: F.sum(W * H, [F.zscore(grain(c, 0.08)), 0.8], [roll, 0.35]) };
    },
});

M.defineSurface({
    name: "coldPress", label: "Cold-press",
    note: "The classic watercolour paper: an irregular pebbly felt texture. Granulating pigment settles in the dips, dry media skip them.",
    defaults: { color: "#f2ede2", depth: 0.032, absorb: 1, grip: 1, tint: 0.015 },
    knobs: { pebble: M.K(1.3, 0.4, 4, 0.05, "pebble size (mm)") },
    build(c) {
        const { W, H, k } = c, n = W * H;
        const bump = F.sum(n, [pebbles(c, k.pebble), 1], [pebbles(c, k.pebble * 0.45, 0.05), 0.45],
            [F.zscore(grain(c)), 0.35], [F.zscore(F.valueNoise(W, H, c.mm(4), c.rng)), 0.3]);
        return { bump };
    },
});

M.defineSurface({
    name: "rough", label: "Rough",
    note: "Deep, irregular tooth. Dry-brush and side-of-the-stick marks break up dramatically.",
    defaults: { color: "#f0e9db", depth: 0.075, absorb: 1.1, grip: 1.15, tint: 0.02 },
    knobs: { pebble: M.K(2.6, 1, 6, 0.1, "pebble size (mm)") },
    build(c) {
        const { W, H, k, rng, mm } = c, n = W * H;
        const big = pebbles(c, k.pebble, 0.15);
        const ux = F.zscore(F.valueNoise(W, H, mm(3), rng)), uy = F.zscore(F.valueNoise(W, H, mm(3), rng));
        const warped = F.warp(big, W, H, ux, uy, mm(0.6));
        const bump = F.sum(n, [warped, 1], [pebbles(c, k.pebble * 0.4, 0.06), 0.5], [F.zscore(grain(c, 0.18)), 0.3]);
        return { bump };
    },
});

M.defineSurface({
    name: "newsprint", label: "Newsprint",
    note: "Cheap, unsized and fibrous: ink feathers along the fibres, grey with dark flecks.",
    defaults: { color: "#e2dccd", depth: 0.012, absorb: 2.2, grip: 1.05, tint: 0.035 },
    build(c) {
        const { W, H, rng, ppm, mm } = c, n = W * H;
        const fib = F.zscore(F.blur(F.fibers(W, H, { density: 6, lenPx: mm(1.2), curl: 0.15, ppm }, rng), W, H, 0.6));
        const absorb = new Float32Array(n);
        for (let i = 0; i < n; i++) absorb[i] = Math.max(0.15, 1 + 0.55 * fib[i]);
        const specks = F.fibers(W, H, { density: 0.05, lenPx: mm(0.3), curl: 0.6, ppm }, rng);
        const fleck = F.map(F.blur(specks, W, H, 0.5), v => M.clamp(v * 1.4, 0, 0.7));
        return { bump: F.sum(n, [fib, 0.6], [F.zscore(grain(c)), 0.6]), absorb, fleck, fleckColor: "#5a554c" };
    },
});

M.defineSurface({
    name: "kraft", label: "Kraft",
    note: "Brown, long-fibred wrapping paper. Fibres show as light and dark streaks; light media pop on it.",
    defaults: { color: "#b38a5f", depth: 0.02, absorb: 1.3, grip: 1, tint: 0.07 },
    build(c) {
        const { W, H, rng, ppm, mm } = c, n = W * H;
        const longF = F.zscore(F.blur(F.fibers(W, H, { density: 3, lenPx: mm(3), angle: 0.1, spread: 0.5, curl: 0.06, ppm }, rng), W, H, 0.7));
        const shortF = F.zscore(F.blur(F.fibers(W, H, { density: 5, lenPx: mm(0.8), curl: 0.2, ppm }, rng), W, H, 0.5));
        const tint = F.sum(n, [longF, 0.8], [F.zscore(F.valueNoise(W, H, mm(8), rng)), 0.5]);
        const darks = F.fibers(W, H, { density: 0.1, lenPx: mm(1.5), curl: 0.1, ppm }, rng);
        const fleck = F.map(F.blur(darks, W, H, 0.4), v => M.clamp(v * 0.25, 0, 0.3));
        return { bump: F.sum(n, [longF, 0.6], [shortF, 0.4], [F.zscore(grain(c)), 0.4]), tint, fleck, fleckColor: "#4b3420" };
    },
});

M.defineSurface({
    name: "laid", label: "Laid",
    note: "Mould-made paper with fine parallel laid lines and widely spaced chain lines, like old writing paper.",
    defaults: { color: "#eee6d2", depth: 0.03, absorb: 0.9, grip: 0.95, tint: 0.015 },
    knobs: {
        pitch: M.K(0.9, 0.4, 2, 0.05, "laid-line pitch (mm)"),
        chain: M.K(25, 8, 50, 1, "chain-line spacing (mm)"),
    },
    build(c) {
        const { W, H, k, rng, mm } = c, n = W * H;
        const wav = F.zscore(F.valueNoise(W, H, mm(6), rng));
        const out = new Float32Array(n), tint = new Float32Array(n);
        const p = mm(k.pitch), ch = mm(k.chain);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const i = y * W + x;
            const yy = y + wav[i] * mm(0.08);
            const laid = Math.sin(2 * Math.PI * yy / p);
            const cx = ((x % ch) + ch) % ch - ch / 2, chain = Math.exp(-(cx * cx) / (2 * mm(0.25) ** 2));
            out[i] = 0.9 * laid - 1.2 * chain;
            tint[i] = -chain;
        }
        return { bump: F.sum(n, [out, 1], [F.zscore(grain(c)), 0.5]), tint: F.sum(n, [tint, 0.6], [F.zscore(F.valueNoise(W, H, mm(6), rng)), 0.5]) };
    },
});

M.defineSurface({
    name: "pastel", label: "Pastel (honeycomb)",
    note: "Tinted pastel paper with a regular honeycomb dimple (felt side). Dry media sit on the ridges; tinted ground shows through.",
    defaults: { color: "#7e8b98", depth: 0.045, absorb: 0.7, grip: 1.15, tint: 0.025 },
    knobs: { cell: M.K(0.85, 0.3, 2.5, 0.05, "honeycomb cell (mm)") },
    build(c) {
        const { W, H, k, rng, mm } = c, n = W * H;
        const s = mm(k.cell), ux = F.zscore(F.valueNoise(W, H, mm(2.5), rng)), uy = F.zscore(F.valueNoise(W, H, mm(2.5), rng));
        const out = new Float32Array(n), sq3 = Math.sqrt(3);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const i = y * W + x;
            const px = (x + ux[i] * s * 0.18) / s, py = (y + uy[i] * s * 0.18) / s;
            // nearest centre on a hex lattice (two offset rectangular lattices)
            const ax = Math.round(px), ay = Math.round(py / sq3) * sq3;
            const bx = Math.floor(px) + 0.5, by = (Math.floor(py / sq3) + 0.5) * sq3;
            const da = (px - ax) ** 2 + (py - ay) ** 2, db = (px - bx) ** 2 + (py - by) ** 2;
            out[i] = Math.sqrt(Math.min(da, db)); // dimple: low in the middle, ridge between
        }
        return { bump: F.sum(n, [F.zscore(F.blur(out, W, H, mm(0.04))), 1], [F.zscore(grain(c)), 0.35]) };
    },
});

M.defineSurface({
    name: "sanded", label: "Sanded",
    note: "Pastel card coated in fine grit: very hungry, takes many layers, almost no skipping at pressure.",
    defaults: { color: "#cbb998", depth: 0.025, absorb: 0.4, grip: 1.7, tint: 0.02 },
    build(c) {
        const { W, H, rng, mm } = c, n = W * H;
        const grit = F.zscore(F.white(W, H, rng));
        const clumps = F.zscore(F.valueNoise(W, H, Math.max(1.5, mm(0.07)), rng));
        return { bump: F.sum(n, [grit, 0.7], [clumps, 0.6]) };
    },
});

})(globalThis.MED = globalThis.MED || {});

;
// ---- surfaces/fabric.js
// =============================================================================
// MED surfaces · fabric (woven grounds) and boards
// =============================================================================
(function (M) {
"use strict";
const { F } = M;

// plain weave: warp (vertical) and weft (horizontal) threads alternate over/under.
// slub = thread thickness irregularity, jitter = how wobbly the threads run.
function weave(c, pitchMm, slub, jitter) {
    const { W, H, rng, mm } = c, n = W * H, p = mm(pitchMm);
    const ux = F.zscore(F.valueNoise(W, H, mm(4), rng)), uy = F.zscore(F.valueNoise(W, H, mm(4), rng));
    const seed = rng.int(1e9);
    const out = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const X = (x + ux[i] * p * jitter) / p, Y = (y + uy[i] * p * jitter) / p;
        const ix = Math.floor(X), iy = Math.floor(Y), fx = X - ix, fy = Y - iy;
        // thread thickness varies per thread and slowly along it (slubs)
        const tw = 1 + slub * M.vnoise2(ix * 7.1, Y * 0.35, seed);
        const th = 1 + slub * M.vnoise2(X * 0.35, iy * 7.3, seed + 1);
        const warp = Math.pow(Math.sin(Math.PI * fx), 0.8) * tw;   // cross-section of the vertical thread
        const weft = Math.pow(Math.sin(Math.PI * fy), 0.8) * th;
        const warpOver = ((ix + iy) & 1) === 0;
        // the thread on top arches over the crossing; the one below shows only at the gaps
        out[i] = warpOver ? warp * (0.65 + 0.35 * Math.sin(Math.PI * fy)) : weft * (0.65 + 0.35 * Math.sin(Math.PI * fx));
    }
    return out;
}

M.defineSurface({
    name: "canvas", label: "Canvas (cotton duck)",
    note: "Primed plain-weave canvas. The weave catches dry brush and pastel in a grid; gesso keeps wet media from soaking in.",
    defaults: { color: "#ece5d6", depth: 0.07, absorb: 0.35, grip: 1.15, tint: 0.015 },
    knobs: {
        pitch: M.K(0.6, 0.25, 1.5, 0.01, "thread pitch (mm)"),
        slub: M.K(0.25, 0, 0.8, 0.01, "thread irregularity"),
        gesso: M.K(0.35, 0, 1, 0.01, "how much primer fills the weave"),
    },
    build(c) {
        const { W, H, k, mm } = c, n = W * H;
        let wv = F.zscore(weave(c, k.pitch, k.slub, 0.12));
        // primer: soften and flatten the valleys
        wv = F.blur(wv, W, H, mm(0.03) + k.gesso * mm(0.05));
        for (let i = 0; i < n; i++) if (wv[i] < 0) wv[i] *= 1 - 0.7 * k.gesso;
        const brushy = F.zscore(F.valueNoise(W, H, mm(8), c.rng, mm(1.2)));
        return { bump: F.sum(n, [F.zscore(wv), 1], [brushy, 0.15]) };
    },
});

M.defineSurface({
    name: "linen", label: "Linen",
    note: "Finer, irregular weave with pronounced slubs. Lively under paint and pastel.",
    defaults: { color: "#ddd2bb", depth: 0.055, absorb: 0.5, grip: 1.1, tint: 0.03 },
    knobs: {
        pitch: M.K(0.4, 0.2, 1.2, 0.01, "thread pitch (mm)"),
        slub: M.K(0.55, 0, 1, 0.01, "thread irregularity"),
    },
    build(c) {
        const { W, H, k, mm, rng } = c, n = W * H;
        const wv = F.zscore(F.blur(weave(c, k.pitch, k.slub, 0.25), W, H, mm(0.02)));
        const tint = F.sum(n, [wv, 0.4], [F.zscore(F.valueNoise(W, H, mm(10), rng, mm(1))), 0.6]);
        return { bump: wv, tint };
    },
});

M.defineSurface({
    name: "blackboard", label: "Blackboard",
    note: "Slate-dark, smooth and hard, with ghost clouds of old erased chalk. Low grip: chalk breaks up.",
    defaults: { color: "#2a312e", depth: 0.012, absorb: 0.15, grip: 0.8, tint: 0.09 },
    build(c) {
        const { W, H, rng, mm } = c, n = W * H;
        const grit = F.zscore(F.boxBlur(F.white(W, H, rng), W, H, 1));
        // erased chalk: big soft patches, lighter only (tint is a +/- multiplier)
        const ghost = F.zscore(F.fbm(W, H, mm(40), rng, 3));
        const swipes = F.zscore(F.valueNoise(W, H, mm(30), rng, mm(4)));
        const tint = new Float32Array(n);
        for (let i = 0; i < n; i++) tint[i] = Math.max(0, 0.7 * ghost[i] + 0.5 * swipes[i]) + 0.15 * grit[i];
        return { bump: F.sum(n, [grit, 0.8], [F.zscore(F.valueNoise(W, H, mm(0.2), rng)), 0.4]), tint };
    },
});

M.defineSurface({
    name: "gesso", label: "Gesso panel",
    note: "Hand-brushed gesso on board: smooth but with faint parallel brush ridges. Takes paint and graphite beautifully.",
    defaults: { color: "#f6f3ec", depth: 0.02, absorb: 0.3, grip: 0.9, tint: 0.008 },
    knobs: { angle: M.K(0, -90, 90, 1, "brush direction (deg)") },
    build(c) {
        const { W, H, rng, mm, k } = c, n = W * H;
        // anisotropic noise, then rotate by sampling
        const S = Math.ceil(Math.hypot(W, H));
        const streak = F.zscore(F.valueNoise(S, S, mm(12), rng, mm(0.35)));
        const a = k.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        const out = new Float32Array(n);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const dx = x - W / 2, dy = y - H / 2;
            out[y * W + x] = F.sample(streak, S, S, S / 2 + dx * ca + dy * sa, S / 2 - dx * sa + dy * ca);
        }
        const fine = F.zscore(F.boxBlur(F.white(W, H, rng), W, H, 1));
        return { bump: F.sum(n, [out, 1], [fine, 0.25]) };
    },
});

})(globalThis.MED = globalThis.MED || {});

;
// ---- materials/inks.js
// =============================================================================
// MED materials · inks — fineliner (a port of ../../pen.js), ballpoint, felt-tip marker.
// =============================================================================
(function (M) {
"use strict";

M.defineMaterial({
    name: "ink", label: "Ink (fineliner)",
    note: "pen.js, generalised. The edge is softened by bleed (scaled by the paper's absorbency), then " +
        "re-sharpened with a threshold that the tooth nudges up and down, so it is ragged where fibres are. " +
        "Density follows the paper's sizing mottle; high tooth skips. One stroke never darkens itself; crossings multiply.",
    color: "#151417", colorOnDark: "#f1ede4",
    defaults: { size: 0.4, opacity: 0.9, pressure: 0.85, profile: "even", wobble: 0.07, wobbleLen: 30, widthVar: 0.12 },
    pressureWidth: 0.15,
    knobs: {
        bleed: M.K(0.05, 0, 0.4, 0.005, "feathering into the paper (mm, x absorbency)"),
        ragged: M.K(0.35, 0, 1, 0.01, "how much the tooth roughens the edge"),
        mottle: M.K(0.22, 0, 0.8, 0.01, "density unevenness from paper sizing"),
        grain: M.K(0.3, 0, 1, 0.01, "specks where the nib skips the tooth"),
        blob: M.K(1.4, 0, 3, 0.05, "touch-down blot (x nib width, <= 1 none)"),
    },
    pad: (k, c) => k.bleed * c.ppm * 2.5 * 3 + 2,
    apply(R, S, k, c) {
        const bl0 = k.bleed * c.ppm, op = k.opacity, G = R.G;
        const bx = G.x[0], by = G.y[0], br = G.r[0] * k.blob;
        M.each(R, R.pad, (li, gi, gx, gy, d) => {
            const sg = Math.max(0.45, bl0 * S.absorb[gi]);
            const cov = M.smooth(-1.6 * sg, 1.6 * sg, d);
            if (cov <= 0) return;
            const tz = (S.tooth[gi] - 0.5) * 3.4;
            const c2 = M.smooth(0.25, 0.75, cov + k.ragged * 0.45 * tz * 4 * cov * (1 - cov));
            const dens = M.clamp(1 - k.mottle * M.clamp(0.5 + 0.3 * S.mottle[gi], 0, 1) - k.grain * 0.5 * Math.max(tz - 0.8, 0), 0, 1);
            const ink = 0.85 + 0.15 * Math.min(1, R.pr[li]);
            let a = op * c2 * dens * ink;
            if (k.blob > 1) {
                const db = br - Math.hypot(gx + 0.5 - bx, gy + 0.5 - by);
                const ab = M.smooth(-1.6 * sg, 1.6 * sg, db);
                if (ab > 0) a = M.union(a, op * ab * dens);
            }
            S.paint(gi, c.col, a, c.mode);
        });
    },
});

M.defineMaterial({
    name: "ballpoint", label: "Ballpoint",
    note: "A rolling ball delivers oily ink unevenly: pressure is modulated along the stroke so the line skips " +
        "and fades, light pressure only inks the tooth's peaks, and the ball gloops ink at the start and on " +
        "sharp turns. The ink keeps a slight sheen.",
    color: "#18215e", colorOnDark: "#9fb2ff",
    defaults: { size: 0.35, opacity: 0.9, pressure: 0.75, profile: "even", wobble: 0.04, wobbleLen: 25, widthVar: 0.06, pressureJitter: 0.25 },
    pressureWidth: 0.25,
    stepMm: 0.1,
    knobs: {
        skip: M.K(0.3, 0, 1, 0.01, "how often the ball skips"),
        skipLen: M.K(1.5, 0.2, 8, 0.1, "length scale of skips (mm)"),
        bite: M.K(0.55, 0, 1, 0.01, "how deep into the tooth light pressure reaches"),
        gloop: M.K(0.6, 0, 1.5, 0.01, "blobs at start and sharp turns"),
        sheen: M.K(0.18, 0, 1, 0.01, "oily shine"),
    },
    shape(G, k, c) {
        const sl = k.skipLen * c.ppm, sd = c.seed;
        for (let i = 0; i < G.n; i++) {
            const nz = M.fbm1(G.s[i] / sl, sd, 3);
            let p = G.pr[i] * (1 - k.skip * M.smooth(0.05, 0.55, nz));
            p *= 0.55 + 0.45 * M.smooth(0, c.ppm * 0.8, G.s[i]); // ball starts dry for a moment
            let blob = 0;
            if (i < 2) blob = k.gloop * 0.8;
            blob = Math.max(blob, k.gloop * M.smooth(0.35, 1.4, G.turn[i]));
            G.pr[i] = p + blob;
            G.r[i] *= 1 + 0.35 * blob;
        }
    },
    pad: () => 1.5,
    apply(R, S, k, c) {
        const op = k.opacity;
        M.each(R, R.pad, (li, gi, gx, gy, d) => {
            const cv = M.cov(d);
            if (cv <= 0) return;
            const p = R.pr[li], v = R.v[li];
            const reach = M.clamp((0.25 + 0.75 * Math.min(1, p)) * (0.6 + 0.8 * k.bite) * S.grip[gi], 0, 1.2);
            const touch = M.contact(M.toothFor(S, gi, R.r[li]), 0, reach, 0.18 + S.subSoft);
            const across = 1 - 0.35 * Math.min(1, v * v);
            const extra = Math.max(0, p - 1);
            const a = M.clamp(op * cv * ((0.45 + 0.55 * touch) * across * Math.min(1, p + 0.2) + extra * 0.8), 0, 1);
            S.paint(gi, c.col, a, c.mode);
            if (k.sheen > 0) S.gloss[gi] = Math.max(S.gloss[gi], a * k.sheen);
        });
    },
});

M.defineMaterial({
    name: "marker", label: "Felt-tip marker",
    note: "Translucent dye. The wet edge dries darker (edge darkening), the felt nib leaves faint streaks along " +
        "the stroke, ink pools where the nib rests at either end, and the dye wicks out by the paper's " +
        "absorbency. Overlaps build up by multiplying.",
    color: "#d8476a", colorOnDark: "#ffb2c6",
    defaults: { size: 2.2, opacity: 0.55, pressure: 0.85, profile: "even", wobble: 0.06, wobbleLen: 40, widthVar: 0.05, pressureJitter: 0.05 },
    pressureWidth: 0.2,
    knobs: {
        edge: M.K(0.55, 0, 1.5, 0.01, "dark rim where the wet edge dries"),
        edgeWidth: M.K(0.25, 0.05, 1.5, 0.01, "width of the rim (mm)"),
        streak: M.K(0.25, 0, 1, 0.01, "nib streaks along the stroke"),
        streakScale: M.K(0.15, 0.03, 1, 0.01, "streak spacing (mm)"),
        bleed: M.K(0.12, 0, 0.8, 0.01, "wicking (mm, x absorbency)"),
        pool: M.K(0.5, 0, 1.5, 0.01, "pooling at the stroke ends"),
        dry: M.K(0, 0, 1, 0.01, "running dry along the stroke"),
    },
    pad: (k, c) => k.bleed * c.ppm * 3 * 2 + 2,
    apply(R, S, k, c) {
        const ppm = c.ppm, G = R.G, sd = c.seed, ew = k.edgeWidth * ppm, ss = k.streakScale * ppm;
        const ends = [[G.x[0], G.y[0], G.r[0]], [G.x[G.n - 1], G.y[G.n - 1], G.r[G.n - 1]]];
        const dryLen = 120 * ppm;
        M.each(R, R.pad, (li, gi, gx, gy, d) => {
            const bl = Math.max(0.5, k.bleed * ppm * S.absorb[gi]);
            const x = d + (S.tooth[gi] - 0.5) * bl * 1.2;
            const body = M.smooth(-bl, 0.6, x);
            if (body <= 0) return;
            const rim = k.edge * Math.exp(-Math.max(0, d) / ew);
            const st = 1 - k.streak * 0.5 * (1 + M.fbm1(R.v[li] * R.r[li] / ss, sd, 2));
            const inkLeft = 1 - k.dry * M.smooth(0, dryLen, R.s[li]);
            let a = k.opacity * body * (1 + rim) * (0.6 + 0.4 * st) * inkLeft * (1 - 0.08 * S.mottle[gi]);
            if (k.pool > 0) for (const [ex, ey, er] of ends) {
                const dp = er * 1.05 - Math.hypot(gx + 0.5 - ex, gy + 0.5 - ey);
                if (dp > -bl) a = M.union(a, k.opacity * k.pool * 0.6 * M.smooth(-bl, bl, dp));
            }
            S.paint(gi, c.col, M.clamp(a, 0, 1), c.mode);
        });
    },
});

})(globalThis.MED = globalThis.MED || {});

;
// ---- materials/dry.js
// =============================================================================
// MED materials · dry media — pencil, charcoal, chalk/soft pastel, wax crayon.
//
// One shared model (dryDeposit), four parameter sets. The tool scrapes pigment off
// onto the peaks of the tooth: because `tooth` is a percentile, the tool's `reach`
// is literally the fraction of paper it touches. Pressure, grip (surface) and the
// tool's own streaky face set the reach; repeated passes raise `load`, which fills
// the tooth so later passes creep into the valleys.
// =============================================================================
(function (M) {
"use strict";

// knobs every dry medium has (values differ per material via `defaults`)
const DRY_KNOBS = () => ({
    bite: M.K(0.5, 0, 1.2, 0.01, "reach into the tooth at full pressure"),
    soft: M.K(0.1, 0.01, 0.4, 0.01, "softness of the contact edge (low = crisp, waxy)"),
    streak: M.K(0.3, 0, 1, 0.01, "streaks from the tool's face, along the stroke"),
    streakScale: M.K(0.08, 0.02, 1, 0.01, "streak spacing (mm)"),
    broken: M.K(0.2, 0, 1, 0.01, "irregular outer edge of the mark"),
    dust: M.K(0, 0, 1, 0.01, "loose powder and crumbs around the mark"),
    dustReach: M.K(0.8, 0.1, 4, 0.05, "how far dust falls (mm)"),
    fill: M.K(0.3, 0, 1, 0.01, "how much each pass fills the tooth"),
});

// o: { tip: cone falloff across the width, sheen: gloss added, matte: gloss removed,
//      wax: relief added (mm per full pass), mode: blend (null = glaze) }
function dryDeposit(R, S, k, c, o) {
    const ppm = c.ppm, sd = c.seed, ss = k.streakScale * ppm, dr = k.dustReach * ppm;
    const mode = o.mode ?? c.mode, waxPx = (o.wax || 0) * ppm;
    M.each(R, R.pad, (li, gi, gx, gy, d) => {
        const rr = R.r[li], v = R.v[li], p = Math.min(1.2, R.pr[li]);
        let de = d;
        if (k.broken > 0) {
            const sc = Math.max(1.5, rr * 0.45);
            de += k.broken * Math.max(1, rr * 0.3) * M.fbm2(gx / sc, gy / sc, sd, 3);
        }
        const cv = M.cov(de);
        let a = 0;
        if (cv > 0) {
            const st = k.streak > 0 ? k.streak * M.fbm1(v * rr / ss, sd + 7, 2) : 0;
            const across = 1 - o.tip * Math.min(1, v * v);
            // pressure both pushes the tool deeper into the tooth and lays down more pigment
            const reach = M.clamp(k.bite * (0.45 + 0.55 * p) * across * S.grip[gi] + 0.3 * st, 0, 1.3);
            a = k.opacity * (0.35 + 0.65 * Math.min(1, p)) * cv * M.contact(M.toothFor(S, gi, rr), S.load[gi], reach, k.soft + S.subSoft);
            // the stroke itself burnishes/fills the tooth a little, deposit or not
            S.load[gi] = Math.min(0.9, S.load[gi] + cv * p * k.fill * 0.06);
        }
        if (k.dust > 0) {
            const near = de >= 0 ? 1 : Math.exp(de / dr);
            if (near > 0.01) {
                const h = M.hash2(gx, gy, sd), crumb = M.hash2(gx >> 1, gy >> 1, sd + 3);
                let dust = k.dust * near * 0.08 * (1 - S.tooth[gi]) * p;                // fine powder settling
                if (h < k.dust * 0.035 * near) dust += k.dust * (0.3 + 0.5 * M.hash2(gx, gy, sd + 1)); // specks
                if (crumb < k.dust * 0.006 * near) dust += k.dust * 0.5;                // crumbs (2px)
                a = M.union(a, Math.min(1, dust) * k.opacity);
            }
        }
        if (a <= 0.002) return;
        S.paint(gi, c.col, a, mode);
        S.load[gi] = Math.min(0.9, S.load[gi] + a * k.fill * 0.25);
        if (o.sheen) S.gloss[gi] = Math.min(1, S.gloss[gi] + a * o.sheen * 0.35);
        if (o.matte) S.gloss[gi] *= 1 - a * o.matte;
        if (waxPx) S.relief[gi] += a * waxPx;
    });
}
M.dryDeposit = dryDeposit;
const dryPad = k => (c => k.dust > 0 ? k.dustReach * c.ppm * 4 : 2);

M.defineMaterial({
    name: "pencil", label: "Graphite pencil",
    note: "Graphite scraped onto the tooth peaks by a cone-shaped point (darker in the middle of the line). " +
        "Grade sets darkness and how deep it reaches; layered passes fill the tooth and graphite builds a " +
        "metallic sheen (raise the light's sheen / lower its elevation to see it).",
    color: "#2a2a2d", colorOnDark: "#b9bcc4",
    defaults: { size: 0.7, opacity: 0.75, pressure: 0.55, profile: "taper", wobble: 0.05, wobbleLen: 30, widthVar: 0.08, pressureJitter: 0.12,
        bite: 1.15, soft: 0.15, streak: 0.35, streakScale: 0.12, broken: 0.05, dust: 0, fill: 0.3 },
    pressureWidth: 0.25,
    knobs: Object.assign(DRY_KNOBS(), {
        grade: M.K(0.5, 0, 1, 0.01, "hardness: 0 = 4H, 0.5 = HB, 1 = 8B"),
        sheen: M.K(0.6, 0, 1.5, 0.01, "graphite shine"),
    }),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) {
        const g = k.grade;
        const kk = Object.assign({}, k, { opacity: k.opacity * (0.45 + 0.75 * g), bite: k.bite * (0.6 + 0.8 * g), soft: k.soft * (0.7 + 0.6 * g) });
        dryDeposit(R, S, kk, c, { tip: 0.45, sheen: k.sheen * (0.4 + 0.8 * g), mode: c.dark ? M.OVER : M.MULTIPLY });
    },
});

M.defineMaterial({
    name: "charcoal", label: "Charcoal",
    note: "A broad, brittle stick: irregular broken edges, a matte black that sits on the peaks, and loose " +
        "powder settling into the valleys and drifting just outside the mark.",
    color: "#1a1918", colorOnDark: "#d9d5cc",
    defaults: { size: 3.5, opacity: 0.85, pressure: 0.6, profile: "taper", wobble: 0.12, wobbleLen: 35, widthVar: 0.25, pressureJitter: 0.2,
        bite: 0.85, soft: 0.1, streak: 0.4, streakScale: 0.12, broken: 0.45, dust: 0.35, dustReach: 0.8, fill: 0.25 },
    pressureWidth: 0.4,
    knobs: DRY_KNOBS(),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.1, matte: 0.8, mode: c.dark ? M.OVER : M.MULTIPLY }); },
});

M.defineMaterial({
    name: "chalk", label: "Chalk / soft pastel",
    note: "Opaque pigment on the peaks only: the classic broken chalk line, crumbs and dust falling around it, " +
        "and the coloured ground showing through the valleys until heavy pressure or many passes fill them. " +
        "Try it on blackboard, pastel and sanded.",
    color: "#3d6a99", colorOnDark: "#f2efe6",
    defaults: { size: 6, opacity: 0.93, pressure: 0.55, profile: "taper", wobble: 0.15, wobbleLen: 40, widthVar: 0.2, pressureJitter: 0.2,
        bite: 0.95, soft: 0.07, streak: 0.5, streakScale: 0.5, broken: 0.35, dust: 0.3, dustReach: 1.2, fill: 0.35 },
    pressureWidth: 0.3,
    knobs: DRY_KNOBS(),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.35, matte: 0.5, mode: M.OVER }); },
});

M.defineMaterial({
    name: "crayon", label: "Wax crayon / oil pastel",
    note: "Waxy and crisp: a hard contact edge, strong streaks from the stick's face, and a little thickness " +
        "and shine (relief + gloss) so it catches the light. Raise fill and pressure for oil-pastel smearing.",
    color: "#c93f2b", colorOnDark: "#ffcf5a",
    defaults: { size: 4, opacity: 0.95, pressure: 0.6, profile: "even", wobble: 0.1, wobbleLen: 35, widthVar: 0.1, pressureJitter: 0.15,
        bite: 0.9, soft: 0.04, streak: 0.45, streakScale: 0.15, broken: 0.15, dust: 0, fill: 0.4 },
    pressureWidth: 0.2,
    knobs: Object.assign(DRY_KNOBS(), { wax: M.K(0.5, 0, 1.5, 0.01, "thickness and shine of the wax") }),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.05, sheen: 0.3 * k.wax, wax: 0.012 * k.wax, mode: M.OVER }); },
});

})(globalThis.MED = globalThis.MED || {});

;
// ---- materials/paint.js
// =============================================================================
// MED materials · paint — watercolour wash, bristle brush (gouache / acrylic / oil)
// =============================================================================
(function (M) {
"use strict";

M.defineMaterial({
    name: "watercolor", label: "Watercolour",
    note: "A wash: the edge wanders and softens with wetness and absorbency, pigment is carried to the drying " +
        "edge (dark rim), granulating pigment settles into the tooth's valleys, density flows unevenly, and " +
        "now and then a bloom (cauliflower) pushes pigment outward. Glazes multiply.",
    color: "#2f66b3", colorOnDark: "#9cc7ff",
    defaults: { size: 12, opacity: 0.5, pressure: 0.85, profile: "even", wobble: 0.6, wobbleLen: 25, widthVar: 0.3, pressureJitter: 0.2 },
    pressureWidth: 0.35,
    knobs: {
        wet: M.K(0.4, 0, 1, 0.01, "softness of the edge"),
        irregular: M.K(0.45, 0, 1.5, 0.01, "how much the edge wanders"),
        edge: M.K(0.7, 0, 2, 0.01, "dark rim where the wash dries"),
        edgeWidth: M.K(0.5, 0.1, 3, 0.05, "width of the rim (mm)"),
        granulate: M.K(0.5, 0, 1.5, 0.01, "pigment settling in the paper's valleys"),
        flow: M.K(0.45, 0, 1, 0.01, "uneven density within the wash"),
        bloom: M.K(0.3, 0, 1, 0.01, "chance of a bloom in a stroke"),
    },
    stepMm: 0.6,
    pad: (k, c) => c.G.r[0] * k.irregular * 0.6 + k.wet * c.ppm * 2 + 4,
    apply(R, S, k, c) {
        const ppm = c.ppm, sd = c.seed, G = R.G;
        let maxR = 0; for (let i = 0; i < G.n; i++) maxR = Math.max(maxR, G.r[i]);
        const wanderSc = Math.max(3 * ppm, maxR * 2.2), flowSc = Math.max(6, 5 * ppm);
        // bloom: somewhere along the stroke, pigment pushed out to a ragged ring
        let bloom = null;
        if (c.rng() < k.bloom) {
            const i = Math.floor(G.n * (0.2 + 0.6 * c.rng()));
            bloom = { x: G.x[i], y: G.y[i], r: G.r[i] * (0.5 + 0.6 * c.rng()) };
            if (G.fill) { // fills: a bloom somewhere inside, sized to the region
                let cx = 0, cy = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
                for (let j = 0; j < G.n; j++) {
                    cx += G.x[j]; cy += G.y[j];
                    x0 = Math.min(x0, G.x[j]); x1 = Math.max(x1, G.x[j]); y0 = Math.min(y0, G.y[j]); y1 = Math.max(y1, G.y[j]);
                }
                cx /= G.n; cy /= G.n;
                const t = 0.2 + 0.4 * c.rng();
                bloom = { x: cx + (G.x[i] - cx) * t, y: cy + (G.y[i] - cy) * t, r: Math.min(x1 - x0, y1 - y0) * (0.2 + 0.15 * c.rng()) };
            }
        }
        const ew = k.edgeWidth * ppm;
        M.each(R, R.pad, (li, gi, gx, gy, d) => {
            const soft = 0.6 + k.wet * 1.2 * ppm * Math.min(2, S.absorb[gi]);
            const dw = d + k.irregular * Math.min(maxR * 0.35, 2.5 * ppm) * M.fbm2(gx / wanderSc, gy / wanderSc, sd, 4);
            const body = M.smooth(-soft, soft, dw);
            if (body <= 0) return;
            const rim = k.edge * Math.exp(-Math.max(0, dw) / ew);
            const flow = 1 + k.flow * 0.6 * M.fbm2(gx / flowSc, gy / flowSc, sd + 11, 3);
            const t = S.tooth[gi];
            const gran = 1 + k.granulate * ((0.5 - t) * 1.5 + 0.35 * (M.hash2(gx, gy, sd) - 0.5));
            let bf = 1;
            if (bloom) {
                const bd = Math.hypot(gx + 0.5 - bloom.x, gy + 0.5 - bloom.y);
                const br = bloom.r * (1 + 0.25 * M.fbm1(Math.atan2(gy - bloom.y, gx - bloom.x) * 3, sd + 5, 3));
                if (bd < br * 1.3) bf = bd < br ? 0.45 + 0.25 * bd / br + 0.9 * M.smooth(br * 0.8, br, bd) : 1 + 0.6 * M.smooth(br * 1.3, br, bd);
            }
            const pr = Math.min(1, R.pr[li]);
            const a = k.opacity * pr * body * (1 + rim) * flow * gran * bf;
            S.paint(gi, c.col, M.clamp(a, 0, 1), c.mode);
        });
    },
});

M.defineMaterial({
    name: "paint", label: "Bristle brush (gouache / oil)",
    note: "Each bristle carries its own load of paint and runs out at its own rate, so long strokes break into " +
        "dry-brush streaks that only touch the peaks of the tooth. Paint is opaque and leaves ridged relief " +
        "(impasto) and some gloss, so the brushwork catches the light.",
    color: "#e2a33c", colorOnDark: "#f0c46a",
    defaults: { size: 9, opacity: 0.95, pressure: 0.8, profile: "press", wobble: 0.25, wobbleLen: 45, widthVar: 0.12, pressureJitter: 0.15 },
    pressureWidth: 0.45,
    knobs: {
        bristles: M.K(26, 4, 80, 1, "number of bristles"),
        load: M.K(0.85, 0.1, 1.5, 0.01, "paint on the brush"),
        dryRate: M.K(0.6, 0, 2, 0.01, "how fast paint runs out (per 100 mm)"),
        splay: M.K(0.15, 0, 0.6, 0.01, "ragged bristle ends at the edges"),
        streak: M.K(0.5, 0, 1, 0.01, "colour and load variation between bristles"),
        impasto: M.K(0.5, 0, 2, 0.01, "thickness of the paint (relief)"),
        gloss: M.K(0.25, 0, 1, 0.01, "shine (oil high, gouache ~0)"),
    },
    pad: (k, c) => 2,
    apply(R, S, k, c) {
        const ppm = c.ppm, sd = c.seed, N = Math.round(k.bristles);
        const reachLen = 100 * ppm / Math.max(0.01, k.dryRate);
        const relPx = k.impasto * 0.045 * ppm;
        const col = c.col;
        const shade = new Array(N), load = new Float32Array(N), life = new Float32Array(N);
        for (let b = 0; b < N; b++) {
            const h = M.hash1(b, sd), j = 1 + (M.hash1(b, sd + 9) - 0.5) * 0.22 * k.streak;
            load[b] = k.load * (1 - k.streak * 0.4 * h);
            life[b] = 0.5 + M.hash1(b, sd + 1);
            shade[b] = [col[0] * j, col[1] * j, col[2] * j];
        }
        M.each(R, R.pad, (li, gi, gx, gy, d) => {
            const v = R.v[li];
            // strokes: bristles across the brush; fills: bristle bands repeat across the area
            const u = (c.fill ? (((v + 1) / 2) % 1 + 1) % 1 : M.clamp((v + 1) / 2, 0, 0.9999)) * N;
            const b = u | 0, fu = u - b;
            const edge = c.fill ? 0 : Math.abs(v);
            const de = d - k.splay * R.r[li] * M.hash1(b, sd + 2) * M.smooth(0.6, 1, edge);
            const cv = M.cov(de);
            if (cv <= 0) return;
            const s = R.s[li], p = Math.min(1.2, R.pr[li]);
            const paintLeft = load[b] * Math.exp(-s / (reachLen * life[b]));
            const reach = M.clamp(paintLeft * 2.2 * (0.5 + 0.5 * p) * S.grip[gi], 0, 1.3);
            const touch = M.contact(S.tooth[gi], 0, reach, 0.08 + S.subSoft * 0.5);
            const a = k.opacity * cv * touch * M.smooth(0.02, 0.25, paintLeft);
            if (a <= 0.002) return;
            S.paint(gi, shade[b], a, M.OVER);
            const ridge = 0.35 + 0.65 * Math.sin(Math.PI * fu);
            S.relief[gi] = S.relief[gi] * (1 - 0.5 * a) + a * relPx * ridge * Math.min(1, paintLeft + 0.3);
            S.gloss[gi] = S.gloss[gi] * (1 - a) + a * k.gloss;
            // thick paint fills the weave / grain under it
            S.buried[gi] = Math.max(S.buried[gi], a * M.clamp(k.impasto * Math.min(1, paintLeft + 0.2), 0, 0.92));
        });
    },
});

})(globalThis.MED = globalThis.MED || {});

;if (typeof module !== "undefined" && module.exports) module.exports = globalThis.MED;
