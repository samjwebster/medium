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
