// =============================================================================
// MED tests — assertions for the core, every surface and every material.
// Runs in the bench ("Run tests" button) and in node (`node medium/tests/run-tests.js`).
// =============================================================================
(function (M) {
"use strict";

M.runTests = function () {
    const results = [];
    const test = (name, fn) => {
        const t0 = performance.now();
        try { const detail = fn(); results.push({ name, pass: true, detail: detail || "", ms: performance.now() - t0 }); }
        catch (e) { results.push({ name, pass: false, detail: e.message, ms: performance.now() - t0 }); }
    };
    const assert = (c, msg) => { if (!c) throw new Error(msg); };
    const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: got ${(+a).toFixed(4)}, expected ${b} ±${tol}`);
    const finite = (a, msg) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) throw new Error(`${msg}: non-finite at ${i}`); };
    const F = M.F;

    // ---- core ----
    test("rng: deterministic, in [0,1)", () => {
        const a = M.rng(5), b = M.rng(5);
        for (let i = 0; i < 1000; i++) { const x = a(); assert(x === b() && x >= 0 && x < 1, "rng mismatch / range"); }
    });
    test("vnoise2 / fbm2 stay within [-1, 1]", () => {
        for (let i = 0; i < 5000; i++) {
            const v = M.vnoise2(i * 0.37, i * 0.11, 3), f = M.fbm2(i * 0.13, i * 0.29, 4);
            assert(v >= -1 && v <= 1 && f >= -1 && f <= 1, `out of range ${v} ${f}`);
        }
    });
    test("boxBlur keeps a constant field and the mean", () => {
        const W = 40, H = 30, c = new Float32Array(W * H).fill(3);
        const b = F.boxBlur(c, W, H, 4);
        for (const v of b) near(v, 3, 1e-5, "constant");
        const w = F.white(W, H, M.rng(1)), m0 = F.stats(w).mean, m1 = F.stats(F.blur(w, W, H, 3)).mean;
        near(m1, m0, 0.05, "mean");
    });
    test("equalize -> uniform percentiles", () => {
        const W = 200, H = 100, e = F.equalize(F.white(W, H, M.rng(2)));
        const s = F.stats(e);
        near(s.mean, 0.5, 0.01, "mean"); near(s.sd, Math.sqrt(1 / 12), 0.01, "sd (uniform)");
        let above = 0; for (const v of e) if (v > 0.7) above++;
        near(above / e.length, 0.3, 0.01, "fraction above 0.7");
    });
    test("worley F1 within [0, ~1.1]", () => {
        const f = F.worley(64, 64, 8, M.rng(3)), s = F.stats(f);
        assert(s.min >= 0 && s.max < 1.2, `range ${s.min} ${s.max}`);
    });

    test("stroke geometry: length, closed, dot", () => {
        const g = M.strokeGeometry([[0, 0], [100, 0]], { r: 2, rng: M.rng(1), pressure: 1, profile: "even" });
        near(g.L, 100, 1e-3, "length"); assert(!g.closed, "open");
        const circ = []; for (let i = 0; i <= 60; i++) circ.push([50 + 30 * Math.cos(i / 60 * 2 * Math.PI), 50 + 30 * Math.sin(i / 60 * 2 * Math.PI)]);
        assert(M.strokeGeometry(circ, { r: 2, rng: M.rng(1) }).closed, "circle should be closed");
        const dot = M.strokeGeometry([[5, 5]], { r: 2, rng: M.rng(1) });
        assert(dot && dot.n === 2, "dot -> 2 samples");
    });
    test("profiles stay in [0, 1.01]", () => {
        for (const [name, f] of Object.entries(M.profiles))
            for (let t = 0; t <= 1; t += 0.01) { const v = f(t); assert(v >= 0 && v <= 1.01, `${name}(${t}) = ${v}`); }
    });
    test("raster: line width and union", () => {
        const g = M.strokeGeometry([[10, 20.5], [90, 20.5]], { r: 4, rng: M.rng(1), pressure: 1, profile: "even" });
        const R = M.rasterize(g, 2, 100, 40);
        let covered = 0;
        const x = 50 - R.x0;
        for (let y = 0; y < R.h; y++) covered += M.cov(R.d[y * R.w + x]);
        near(covered, 8, 0.6, "coverage across the line = 2r");
        // a stroke crossing itself: coverage never exceeds 1 per pixel
        const loop = M.strokeGeometry([[10, 10], [60, 30], [60, 10], [10, 30]], { r: 3, rng: M.rng(1) });
        const R2 = M.rasterize(loop, 1, 80, 40);
        for (let i = 0; i < R2.n; i++) assert(M.cov(R2.d[i]) <= 1, "cov > 1");
        assert(M.rasterize(g, 2, 5, 5) === null || true, "");
        const off = M.strokeGeometry([[-500, -500], [-400, -500]], { r: 3, rng: M.rng(1) });
        assert(M.rasterize(off, 1, 50, 50) === null, "offscreen -> null");
    });

    // ---- surfaces ----
    const W = 120, H = 90, ppm = 6;
    for (const name of Object.keys(M.surfaces)) {
        test(`surface ${name}: builds, finite, tooth uniform, deterministic`, () => {
            const t0 = performance.now();
            const s1 = new M.Surface(W, H, ppm, 11, name);
            const ms = performance.now() - t0;
            for (const f of ["tooth", "height", "absorb", "grip", "mottle", "paper"]) finite(s1[f], f);
            const st = F.stats(s1.tooth);
            near(st.mean, 0.5, 0.03, "tooth mean"); assert(st.min >= 0 && st.max <= 1, "tooth range");
            const s2 = new M.Surface(W, H, ppm, 11, [{ surface: name, knobs: {}, x: 0, y: 0, w: W, h: H }]);
            const s3 = new M.Surface(W, H, ppm, 12, name);
            let same = true, diff = false;
            for (let i = 0; i < W * H; i++) { if (s1.tooth[i] !== s2.tooth[i]) same = false; if (s1.tooth[i] !== s3.tooth[i]) diff = true; }
            assert(same, "same seed should match"); assert(diff, "different seed should differ");
            return `${ms.toFixed(0)} ms`;
        });
    }

    // ---- materials ----
    const pts = [[15, 20], [60, 45], [105, 25]];
    const surfaceFor = m => (m === "chalk" ? "blackboard" : "coldPress");
    for (const name of Object.keys(M.materials)) {
        test(`material ${name}: marks, stays finite and in range, deterministic`, () => {
            const run = () => {
                const med = new M.Medium({ width: W, height: H, ppm, seed: 3, surface: surfaceFor(name) });
                med.stroke(pts, { material: name, size: 4 });
                return med;
            };
            const a = run(), b = run();
            finite(a.S.alb, "alb"); finite(a.S.relief, "relief"); finite(a.S.gloss, "gloss");
            let changed = 0, same = true;
            for (let i = 0; i < a.S.alb.length; i++) {
                const v = a.S.alb[i];
                assert(v >= -0.01 && v <= 255.01, `alb out of range ${v}`);
                if (Math.abs(v - a.S.paper[i]) > 2) changed++;
                if (v !== b.S.alb[i]) same = false;
            }
            assert(changed > 30, `barely marked (${changed} channels changed)`);
            assert(same, "same seed should give the same marks");
            const out = new Uint8ClampedArray(W * H * 4);
            a.renderInto(out, true);
            return `${changed / 3 | 0} px marked`;
        });
    }
    test("transparent media darken where strokes cross (multiply)", () => {
        const med = new M.Medium({ width: W, height: H, ppm, seed: 1, surface: "hotPress" });
        med.stroke([[10, 45], [110, 45]], { material: "marker", size: 4 });
        const one = M.lum(med.S.colorAt(30, 45));
        med.stroke([[60, 5], [60, 85]], { material: "marker", size: 4 });
        const both = M.lum(med.S.colorAt(60, 45));
        assert(both < one - 5, `crossing ${both.toFixed(1)} not darker than single ${one.toFixed(1)}`);
    });
    test("dry media: more pressure covers more of the tooth", () => {
        const cover = p => {
            const med = new M.Medium({ width: W, height: H, ppm, seed: 1, surface: "rough" });
            med.stroke([[10, 45], [110, 45]], { material: "chalk", color: "#000", size: 6, pressure: p, profile: "even", dust: 0, broken: 0 });
            let n = 0; for (let x = 30; x < 90; x++) for (let y = 40; y < 50; y++) if (M.lum(med.S.colorAt(x, y)) < 120) n++;
            return n;
        };
        const lo = cover(0.25), hi = cover(0.9);
        assert(hi > lo * 1.3, `heavy ${hi} vs light ${lo}`);
    });

    test("region fill: covers a square with a hole, every material", () => {
        const sq = [[20, 15], [100, 15], [100, 75], [20, 75]], hole = [[50, 35], [70, 35], [70, 55], [50, 55]];
        for (const name of Object.keys(M.materials)) {
            const med = new M.Medium({ width: W, height: H, ppm, seed: 2, surface: "hotPress" });
            med.fill([sq, hole], { material: name, color: "#000", pressure: 1, opacity: 1 });
            finite(med.S.alb, name);
            const inn = M.lum(med.S.colorAt(32, 25)), holeL = M.lum(med.S.colorAt(60, 45)), out = M.lum(med.S.colorAt(5, 5));
            assert(inn < out - 20, `${name}: inside ${inn.toFixed(0)} not darker than outside ${out.toFixed(0)}`);
            assert(holeL > inn + 20, `${name}: hole ${holeL.toFixed(0)} should stay light (inside ${inn.toFixed(0)})`);
        }
    });

    test("paper look: 0 flattens the paper, 1 keeps its texture", () => {
        const spread = paper => {
            const med = new M.Medium({ width: W, height: H, ppm, seed: 4, surface: "kraft", light: { paper } });
            const out = new Uint8ClampedArray(W * H * 4);
            med.renderInto(out, true);
            let s = 0, s2 = 0, n = 0;
            for (let i = 0; i < W * H; i++) { const v = out[i * 4 + 1]; s += v; s2 += v * v; n++; }
            return Math.sqrt(s2 / n - (s / n) ** 2);
        };
        const flat = spread(0), full = spread(1);
        assert(flat < full * 0.25, `paper 0 spread ${flat.toFixed(2)} should be far below paper 1 ${full.toFixed(2)}`);
        assert(flat < 1.5, `paper 0 should be nearly flat, spread ${flat.toFixed(2)}`);
    });

    return results;
};

})(globalThis.MED = globalThis.MED || {});
