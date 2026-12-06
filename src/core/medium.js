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
