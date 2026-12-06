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
