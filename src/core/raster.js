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
