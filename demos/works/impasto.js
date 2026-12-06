// =============================================================================
// IMPASTO — bristle brush (gouache / oil) · canvas
//
// Thick paint, spaced. A dry-brushed toned ground lets the weave show; then
//   1. suns     a few big discs, painted as concentric rings of short curved dabs,
//               colour stepping outward through a warm ramp
//   2. dabs     four passes of spaced brush strokes, wide -> narrow. Each follows a
//               flow that swirls around the suns and drifts with a noise field. Every
//               pass has its OWN spacer (seeded with the suns), so within a pass the
//               dabs tile without touching, while each narrower pass paints over the
//               last — layered like real wet-into-dry painting.
//   3. glints   a few small, very thick light dabs, high impasto
// The paint's bristle streaks, its dry-brush break-up as each stroke runs out, and
// the ridged relief under a low light (try light elevation ~20° in the viewer) are
// the subject.
// =============================================================================
MED.defineWork({
    name: "impasto", title: "Impasto", material: "paint", surface: "canvas", paperMm: [240, 200],
    about: "Bristle brush on canvas. Flow-aligned brush dabs swirling around a few painted suns.",
    light: { paper: 0.6, elevation: 40, sheen: 1 },
    *compose(A) {
        const { mm, W, H, TAU } = A;
        const PALETTES = {
            ember: { ground: "#5a2a22", field: ["#3b1f2b", "#6e2a2e", "#9c3b2d", "#c8642f", "#e0a04a", "#f1d59a"], sun: ["#fff1c4", "#f7cf68", "#ee9a3a", "#d1582c"] },
            tide: { ground: "#1f3a48", field: ["#16283a", "#1f4a63", "#2f7186", "#4e9da2", "#9fcfc5", "#efe6cf"], sun: ["#fff6dc", "#f6d98a", "#e9b45a", "#c98a46"] },
            orchard: { ground: "#2f3d25", field: ["#22331f", "#3e5a2a", "#6c8a34", "#a7b84a", "#e8d36a", "#f2b3b6"], sun: ["#fff3e6", "#f9c9cf", "#ef8f9e", "#cf5a74"] },
        };
        const PAL = PALETTES[A.pick(Object.keys(PALETTES))];
        const pk = A.spacer({ padding: 0.25 * mm, margin: 5 * mm });
        const tone = A.field(1.5), drift = A.field(1.1);
        const paint = (pts, col, o = {}) => A.stroke(pts, Object.assign({ material: "paint", color: col, profile: "press", wobble: 0.1 }, o));
        const jitter = (hex, k = 10) => MED.hex(MED.rgb(hex).map(v => v + A.gauss(0, k)));

        // 0. toned ground, dry-brushed so the weave shows
        A.fill([[[0, 0], [W, 0], [W, H], [0, H]]], { material: "paint", color: PAL.ground, load: 0.35, opacity: 0.9, impasto: 0.05, angle: A.random(TAU), bristles: 40 });
        yield;

        // 1. suns
        const suns = [];
        for (let t = 0, n = A.int(1, 3); t < 200 && suns.length < n; t++) {
            const r = A.random(16, 36) * mm, x = A.random(0.15, 0.85) * W, y = A.random(0.15, 0.85) * H;
            if (!pk.circle(x, y, r, 3 * mm)) continue;
            suns.push({ x, y, r, spin: A.chance(0.5) ? 1 : -1 });
            const bw = A.clamp(r / 6, 3 * mm, 6 * mm);
            for (let rr = bw * 0.4, ring = 0; rr < r - bw * 0.4; rr += bw * 0.8, ring++) {
                const col = PAL.sun[Math.min(PAL.sun.length - 1, Math.floor(rr / r * PAL.sun.length))];
                const k = Math.max(3, Math.round(TAU * rr / (bw * 2.4))), a0 = A.random(TAU);
                for (let i = 0; i < k; i++) {
                    const a = a0 + i * TAU / k, span = TAU / k * 0.95;
                    paint(A.arc(x, y, rr, a, a + span, 10), jitter(col), { size: bw / mm, bristles: Math.round(bw / mm * 2.2), load: 1, dryRate: 1.5, impasto: 1.6, streak: 0.8 });
                }
                yield;
            }
        }

        // flow: tangential swirl around the nearest sun, blended with a drifting noise angle
        const flow = (x, y) => {
            let best = null, bd = Infinity;
            for (const s of suns) { const d = Math.hypot(x - s.x, y - s.y) - s.r; if (d < bd) { bd = d; best = s; } }
            const na = drift(x, y) * TAU * 1.5;
            if (!best) return na;
            const ta = Math.atan2(y - best.y, x - best.x) + best.spin * Math.PI / 2;
            const w = Math.exp(-Math.max(0, bd) / (best.r * 1.4));
            return Math.atan2(Math.sin(ta) * w + Math.sin(na) * (1 - w), Math.cos(ta) * w + Math.cos(na) * (1 - w));
        };
        const colourAt = (x, y) => {
            let near = 0;
            for (const s of suns) near = Math.max(near, Math.exp(-Math.max(0, Math.hypot(x - s.x, y - s.y) - s.r) / (s.r * 0.8)));
            const u = A.clamp(0.75 * tone(x, y) + 0.45 * near + A.gauss(0, 0.06), 0, 0.999);
            return PAL.field[Math.floor(u * PAL.field.length)];
        };

        // 2. dabs, wide to narrow
        const PASSES = [{ w: 8, tries: 1500 }, { w: 5.5, tries: 2200 }, { w: 3.6, tries: 3000 }, { w: 2.4, tries: 3600 }];
        for (const [pi, P] of PASSES.entries()) {
            const pp = A.spacer({ padding: 0.3 * mm, margin: 5 * mm });
            for (const s of suns) pp.circle(s.x, s.y, s.r, pi < 2 ? 2 * mm : 0.5 * mm);
            for (let t = 0; t < P.tries; t++) {
                const w = P.w * mm * A.random(0.85, 1.15), L = w * A.random(2.2, 4.5);
                let x = A.random(W), y = A.random(H);
                const pts = [[x, y]], step = L / 5;
                for (let i = 0; i < 5; i++) { const a = flow(x, y); x += Math.cos(a) * step; y += Math.sin(a) * step; pts.push([x, y]); }
                if (!pp.line(pts, w * 0.9)) continue;
                paint(pts, jitter(colourAt(pts[2][0], pts[2][1]), 8), {
                    size: w / mm, bristles: Math.max(5, Math.round(w / mm * 2.2)), load: A.random(0.6, 1), dryRate: A.random(2, 6),
                    impasto: A.random(1.2, 2.2), streak: 0.9, splay: 0.3,
                });
                if (t % 2 === 0) yield;
            }
        }

        // 3. glints
        for (let t = 0; t < 1500 && suns.length; t++) {
            const s = A.pick(suns), ga = A.random(TAU), gd = s.r * A.random(0.2, 1.9);
            const x = s.x + gd * Math.cos(ga), y = s.y + gd * Math.sin(ga), a = flow(x, y), L = A.random(2, 5) * mm;
            const pts = [[x, y], [x + Math.cos(a) * L, y + Math.sin(a) * L]];
            if (!pk.line(pts, 1.6 * mm, 0.1 * mm)) continue;
            paint(pts, jitter(gd < s.r ? PAL.sun[0] : PAL.field[PAL.field.length - 1], 6), { size: 1.8, load: 1.3, impasto: 1.8, gloss: 0.4, dryRate: 0.2 });
            if (t % 3 === 0) yield;
        }
    },
});
