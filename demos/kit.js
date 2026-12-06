// =============================================================================
// medium demos · kit.js — what every demo piece gets: seeded randomness, fields,
// geometry helpers, a simple spacer for non-overlapping placement, and the medium.
//
//   MED.defineWork({ name, title, about, material, surface, surfaceKnobs, paperMm: [w, h],
//                    light, *compose(A) })
//   MED.startWork(name, { W, H, scale, seed }) -> { med, gen, work }
//
// compose(A) is a generator: yield whenever you like (after strokes) and the host
// draws progressively. Everything random comes from A (seeded), never Math.random,
// so a seed is a fixed piece in the browser and in node (tests/render-work.js).
// =============================================================================
(function (M) {
"use strict";

M.works = {};
M.defineWork = spec => (M.works[spec.name] = spec);


M.startWork = function (name, o) {
    // name, or the work spec itself (medium/abstracts uses its own registry)
    const work = typeof name === "object" ? name : M.works[name];
    if (!work) throw new Error("unknown work: " + name);
    // the canvas can have any aspect (the demo frame): the paper's scale is set by whichever
    // side is tighter, and the piece is laid out over the whole W x H
    const mm = Math.min(o.W / work.paperMm[0], o.H / work.paperMm[1]);
    // surfaceKnobs / light may be functions of a seeded rng (e.g. a paper colour per seed)
    const prng = M.rng(M.mix32(o.seed, 0x9a9e));
    const per = v => (typeof v === "function" ? v(prng) : v);
    const surfaceKnobs = per(work.surfaceKnobs) || {};
    const med = new M.Medium({
        width: Math.round(o.W * o.scale), height: Math.round(o.H * o.scale), scale: o.scale, ppm: mm * o.scale,
        seed: o.seed, material: work.material,
        surface: { surface: work.surface, knobs: surfaceKnobs },
        light: Object.assign({ paper: 0.45 }, per(work.light)),
    });
    const A = kit(o.W, o.H, mm, o.seed, med);
    A.surfaceKnobs = surfaceKnobs; // what this seed chose (may carry extra fields, e.g. a palette index)
    return { med, gen: work.compose(A), work, A };
};

function kit(W, H, mm, seed, med) {
    const rng = M.rng(M.mix32(seed, 0xa47));
    const TAU = Math.PI * 2;
    const A = {
        W, H, mm, seed, med, TAU, Mn: Math.min(W, H),
        // ---- randomness ----
        rng,
        random: (a = 1, b) => (b === undefined ? rng() * a : a + (b - a) * rng()),
        int: (a, b) => Math.floor(a + (b + 1 - a) * rng()),
        pick: arr => arr[Math.floor(rng() * arr.length)],
        chance: p => rng() < p,
        gauss: (mu = 0, sd = 1) => mu + sd * rng.gauss(),
        weighted(obj) {
            const e = Object.entries(obj).filter(([, w]) => w > 0);
            let r = rng() * e.reduce((s, [, w]) => s + w, 0);
            for (const [k, w] of e) if ((r -= w) <= 0) return k;
            return e[e.length - 1][0];
        },
        shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
        // a smooth field over the canvas, percentile-normalised to 0..1 (like sketch.js's fields)
        field(featuresPerCanvas = 2, oct = 3) {
            const s = M.mix32(seed, rng.int(1e9)), k = featuresPerCanvas / Math.min(W, H);
            const raw = (x, y) => M.fbm2(x * k, y * k, s, oct);
            const sample = [];
            for (let i = 0; i < 2000; i++) sample.push(raw(rng() * W, rng() * H));
            sample.sort((a, b) => a - b);
            const f = (x, y) => {
                const v = raw(x, y);
                let lo = 0, hi = sample.length;
                while (lo < hi) { const mid = (lo + hi) >> 1; if (sample[mid] < v) lo = mid + 1; else hi = mid; }
                return lo / sample.length;
            };
            f.raw = raw;
            return f;
        },

        // ---- drawing ----
        stroke: (pts, opts) => med.stroke(pts, opts),
        fill: (rings, opts) => med.fill(rings, opts),
        // non-overlapping placement (see Spacer below)
        spacer: (opts = {}) => new Spacer(W, H, opts),

        // ---- geometry: polylines are [[x, y], ...] ----
        lerp: (a, b, t) => a + (b - a) * t,
        clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
        dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
        circle(cx, cy, r, n) {
            n = n || Math.max(12, Math.ceil(r * 0.8));
            const p = [];
            for (let i = 0; i <= n; i++) p.push([cx + r * Math.cos(TAU * i / n), cy + r * Math.sin(TAU * i / n)]);
            return p;
        },
        arc(cx, cy, r, a0, a1, n) {
            n = n || Math.max(6, Math.ceil(Math.abs(a1 - a0) * r * 0.4));
            const p = [];
            for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
            return p;
        },
        ngon(cx, cy, r, k, rot = 0) {
            const p = [];
            for (let i = 0; i <= k; i++) { const a = rot + TAU * i / k; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
            return p;
        },
        // parallel lines through a bbox at angle (rad), spaced pitch; optional phase offset
        hatchLines(bbox, angle, pitch, phase = 0) {
            const x = bbox.minX - 2, y = bbox.minY - 2, w = bbox.maxX - bbox.minX + 4, h = bbox.maxY - bbox.minY + 4;
            const cx = x + w / 2, cy = y + h / 2, R = Math.hypot(w, h) / 2, ca = Math.cos(angle), sa = Math.sin(angle);
            const out = [];
            // world-aligned offsets so neighbouring shapes' hatches line up
            const o0 = Math.ceil((-sa * cx + ca * cy - R - phase) / pitch) * pitch + phase;
            for (let o = o0; o <= -sa * cx + ca * cy + R; o += pitch) {
                const d = o - (-sa * cx + ca * cy), px = cx - sa * d, py = cy + ca * d;
                out.push([[px - ca * R, py - sa * R], [px + ca * R, py + sa * R]]);
            }
            return out;
        },
        resample(pts, step) {
            const out = [pts[0]];
            for (let i = 1; i < pts.length; i++) {
                const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
                for (let j = 1; j <= n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
            }
            return out;
        },
        chaikin(pts, it = 2, closed = false) {
            for (let k = 0; k < it; k++) {
                const out = closed ? [] : [pts[0]];
                const m = closed ? pts.length : pts.length - 1;
                for (let i = 0; i < m; i++) {
                    const a = pts[i], b = pts[(i + 1) % pts.length];
                    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
                }
                if (!closed) out.push(pts[pts.length - 1]); else out.push(out[0]);
                pts = out;
            }
            return pts;
        },
        // polyline offset sideways by d (mitred joins, limited)
        offset(pts, d) {
            const n = pts.length, out = [];
            for (let i = 0; i < n; i++) {
                const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(n - 1, i + 1)];
                let n1 = norm(a, b), n2 = norm(b, c);
                if (i === 0) n1 = n2; if (i === n - 1) n2 = n1;
                let mx = n1[0] + n2[0], my = n1[1] + n2[1];
                const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
                const s = d / Math.max(0.4, mx * n1[0] + my * n1[1]);
                out.push([b[0] + mx * s, b[1] + my * s]);
            }
            return out;
        },
        length(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; },
        // split a polyline into dashes
        dashes(pts, on, off) {
            const r = A.resample(pts, Math.min(on, off) / 3), out = [];
            let acc = 0, cur = [r[0]], drawing = true;
            for (let i = 1; i < r.length; i++) {
                acc += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
                if (drawing) cur.push(r[i]);
                if (acc >= (drawing ? on : off)) {
                    if (drawing && cur.length > 1) out.push(cur);
                    drawing = !drawing; acc = 0; cur = [r[i]];
                }
            }
            if (drawing && cur.length > 1) out.push(cur);
            return out;
        },
    };
    function norm(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }
    return A;
}


// -----------------------------------------------------------------------------
// Spacer: keeps marks apart. Everything is stored as discs (circles directly,
// polylines as discs sampled along them) in a grid hash, and two discs keep
// max(padA, padB) between them.
//   circle(x, y, r, pad)          add if it fits; returns true / false
//   maxRadius(x, y, pad)          the largest circle that would fit at (x, y)
//   line(pts, w, pad)             add a polyline of width w if all of it fits
//   clipLine(pts, w, o)           keep only the parts that fit: { lines } or null
//                                 o = { pad, minLength, minKeep, confine }
// -----------------------------------------------------------------------------
class Spacer {
    constructor(W, H, o = {}) {
        this.W = W; this.H = H;
        this.pad = o.padding || 0; this.margin = o.margin || 0; this.confine = o.confine !== false;
        this.cs = o.cell || Math.max(4, Math.min(W, H) / 40);
        this.grid = new Map(); this.big = []; this.maxSmall = 0;
    }
    _key(i, j) { return i * 73856093 ^ j * 19349663; }
    _inside(x, y, r) {
        const m = this.margin + r;
        return !this.confine || (x >= m && y >= m && x <= this.W - m && y <= this.H - m);
    }
    _free(x, y, r, pad) {
        for (const d of this.big) if (Math.hypot(x - d[0], y - d[1]) < r + d[2] + Math.max(pad, d[3])) return false;
        const reach = r + this.maxSmall + Math.max(pad, this.maxPad || 0), cs = this.cs;
        const i0 = Math.floor((x - reach) / cs), i1 = Math.floor((x + reach) / cs);
        const j0 = Math.floor((y - reach) / cs), j1 = Math.floor((y + reach) / cs);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const cell = this.grid.get(this._key(i, j));
            if (cell) for (const d of cell) if (Math.hypot(x - d[0], y - d[1]) < r + d[2] + Math.max(pad, d[3])) return false;
        }
        return true;
    }
    _add(x, y, r, pad) {
        const d = [x, y, r, pad];
        this.maxPad = Math.max(this.maxPad || 0, pad);
        if (r > this.cs) { this.big.push(d); return; }
        this.maxSmall = Math.max(this.maxSmall, r);
        const k = this._key(Math.floor(x / this.cs), Math.floor(y / this.cs));
        (this.grid.get(k) || this.grid.set(k, []).get(k)).push(d);
    }
    _sample(pts, w) {
        const step = Math.max(0.5, w * 0.4), out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
            for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
        }
        return out;
    }
    fits(x, y, r, pad = this.pad) { return this._inside(x, y, r) && this._free(x, y, r, pad); }
    circle(x, y, r, pad = this.pad) {
        if (!this.fits(x, y, r, pad)) return false;
        this._add(x, y, r, pad);
        return true;
    }
    maxRadius(x, y, pad = this.pad) {
        let best = this.confine ? Math.min(x, y, this.W - x, this.H - y) - this.margin : Infinity;
        const all = [...this.big];
        const reach = Math.min(best, this.cs * 12), cs = this.cs;
        for (let i = Math.floor((x - reach) / cs); i <= Math.floor((x + reach) / cs); i++)
            for (let j = Math.floor((y - reach) / cs); j <= Math.floor((y + reach) / cs); j++) {
                const cell = this.grid.get(this._key(i, j));
                if (cell) all.push(...cell);
            }
        for (const d of all) best = Math.min(best, Math.hypot(x - d[0], y - d[1]) - d[2] - Math.max(pad, d[3]));
        return best;
    }
    line(pts, w, pad = this.pad) {
        const s = this._sample(pts, w), r = w / 2;
        for (const p of s) if (!this.fits(p[0], p[1], r, pad)) return false;
        for (const p of s) this._add(p[0], p[1], r, pad);
        return true;
    }
    clipLine(pts, w, o = {}) {
        if (o.confine === false && this.confine) {
            this.confine = false;
            try { return this.clipLine(pts, w, o); } finally { this.confine = true; }
        }
        const pad = o.pad ?? this.pad, r = w / 2, s = this._sample(pts, w);
        const minLen = o.minLength ?? w, minKeep = o.minKeep ?? 0.15;
        const len = pl => { let L = 0; for (let i = 1; i < pl.length; i++) L += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]); return L; };
        const runs = [];
        let cur = [];
        for (const p of s) {
            if (this.fits(p[0], p[1], r, pad)) cur.push(p);
            else { if (cur.length > 1) runs.push(cur); cur = []; }
        }
        if (cur.length > 1) runs.push(cur);
        const kept = runs.filter(pl => len(pl) >= minLen), total = len(s);
        const keptLen = kept.reduce((a, pl) => a + len(pl), 0);
        if (!kept.length || keptLen / total < minKeep) return null;
        for (const pl of kept) for (const p of pl) this._add(p[0], p[1], r, pad);
        return { lines: kept, length: keptLen };
    }
}
M.Spacer = Spacer;

})(globalThis.MED = globalThis.MED || {});
