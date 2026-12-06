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
