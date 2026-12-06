// =============================================================================
// REEF — watercolour · cold-press
//
// A wet-on-dry mosaic. Organic cells are placed biggest-first; each one shrinks to
// fit the room left between its neighbours, and the gap between cells becomes the
// channels of dry white paper that keep the washes from running together. Every cell is a region wash
// (med.fill): the pigment runs to the drying edge (dark rim), granulates into the
// cold-press pebbles, and now and then blooms. Then, per cell:
//   glaze    a second, smaller wash inset inside the first
//   nucleus  a dense drop of the same pigment, off centre
//   wall     only the cell wall, drawn with a fine wet brush
//   blank    left as paper
// Hue drifts across the sheet with a smooth field; a rare accent colour breaks it.
// =============================================================================
MED.defineWork({
    name: "reef", title: "Reef", material: "watercolor", surface: "coldPress", paperMm: [260, 200],
    about: "Watercolour on cold-press. A mosaic of washes with dry white channels between.",
    light: { paper: 0.5 },
    *compose(A) {
        const { mm, W, H, TAU } = A;
        const RAMPS = [
            ["#1d6f86", "#2f8fa3", "#3d6db5", "#5a4fa0", "#a0508a", "#cf6b6b"],
            ["#2e6e4f", "#4f9a5c", "#9bb04a", "#d6a23a", "#d0703a", "#a8433a"],
            ["#24527a", "#3b7cb0", "#6ba3c7", "#9a8fc4", "#c27aa6", "#3d3a73"],
        ];
        const ramp = A.pick(RAMPS), ACCENT = A.pick(["#e0a12f", "#d14b3d", "#2f9e8f"]);
        const hue = A.field(1.3), wet = A.field(2.2);
        const sp = A.spacer({ padding: 1.1 * mm, margin: 8 * mm });
        const colourAt = (x, y) => A.chance(0.04) ? ACCENT : ramp[Math.min(ramp.length - 1, Math.floor((hue(x, y) + A.gauss(0, 0.07)) * ramp.length))];
        const wash = (rings, col, o = {}) => A.fill(rings, Object.assign({ material: "watercolor", color: col, opacity: 0.48, pressure: 0.9, edge: 1.4, edgeWidth: 0.45 }, o));

        function blobShape(x, y, r) {
            const k = A.int(28, 48), ph = [A.random(TAU), A.random(TAU), A.random(TAU)], amp = A.random(0.08, 0.22), rot = A.random(TAU), sq = A.random(0.6, 1);
            const pts = [];
            for (let i = 0; i < k; i++) {
                const a = i / k * TAU, rr = r * (1 + amp * (Math.sin(2 * a + ph[0]) * 0.6 + Math.sin(3 * a + ph[1]) * 0.3 + Math.sin(5 * a + ph[2]) * 0.15));
                const u = rr * Math.cos(a), v = rr * Math.sin(a) * sq;
                pts.push([x + u * Math.cos(rot) - v * Math.sin(rot), y + u * Math.sin(rot) + v * Math.cos(rot)]);
            }
            const rmax = Math.max(...pts.map(p => Math.hypot(p[0] - x, p[1] - y)));
            return { x, y, pts, rmax };
        }
        // shrink a blob about its centre so its outer radius is R
        const scaleBlob = (b, k) => b.pts.map(([px, py]) => [b.x + (px - b.x) * k, b.y + (py - b.y) * k]);

        for (let t = 0; t < 5000; t++) {
            const r = A.lerp(17, 1.4, Math.pow(t / 5000, 0.28)) * mm * A.random(0.55, 1.15);
            const x = A.random(W), y = A.random(H);
            const b = blobShape(x, y, r), room = sp.maxRadius(x, y);
            if (room < b.rmax * 0.45) continue;
            const k = Math.min(1, room / b.rmax);
            sp.circle(x, y, b.rmax * k, 1.1 * mm);
            const blob = scaleBlob(b, k);
            const col = colourAt(x, y), w = wet(x, y);
            const role = r < 3 * mm ? A.weighted({ drop: 4, blank: 1 }) : A.weighted({ wash: 5, glaze: 4, nucleus: 2.5, wall: 1.2, blank: 0.6 });
            const rings = [blob];
            if (role === "drop") { wash(rings, col, { opacity: 0.62, edge: 0.6, bloom: 0 }); if (t % 3 === 0) yield; continue; }
            if (role === "blank") continue;
            if (role === "wall") {
                for (const ring of [[...blob, blob[0]]]) A.stroke(ring, { material: "watercolor", color: col, size: 0.9, opacity: 0.6, wet: 0.15, irregular: 0.2, wobble: 0.1, profile: "even" });
                yield; continue;
            }
            // base wash: wetter regions get softer edges and more blooms
            wash(rings, col, { opacity: A.random(0.35, 0.55), wet: 0.2 + 0.5 * w, bloom: r > 8 * mm ? 0.15 + 0.4 * w : 0, granulate: A.random(0.2, 0.6) });
            if (role === "glaze") {
                const inner = scaleBlob({ x, y, pts: blob }, A.random(0.45, 0.7));
                wash([inner], col, { opacity: 0.32, edge: 1, wet: 0.3 });
            } else if (role === "nucleus") {
                const rr = b.rmax * k, a = A.random(TAU), d = rr * A.random(0, 0.3), nr = rr * A.random(0.15, 0.28), cx = x, cy = y;
                wash([A.circle(cx + d * Math.cos(a), cy + d * Math.sin(a), nr, 28)], col, { opacity: 0.6, edge: 0.8, wet: 0.5, bloom: 0 });
            }
            yield;
        }
    },
});
