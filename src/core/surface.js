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
