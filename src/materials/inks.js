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
