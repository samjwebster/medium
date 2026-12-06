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
