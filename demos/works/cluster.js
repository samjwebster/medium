// =============================================================================
// CLUSTER — wax crayon / oil pastel · cold-press
//
// One unit, repeated: a CLUSTER of 3-7 crayon strokes. Its footprint (a rotated
// rectangle) is clip-packed: a cluster landing against others is cut short and its
// strokes stop at the cut (see Footprints below). Panels can repeat the plan,
// redrawn by hand.
//
// CLUSTER FORMS: parallel · fan (strokes splaying from a pivot) · arc (strokes on
//   concentric arcs) · zig (each stroke a zigzag) · stepped (lengths descending, a
//   staircase end) · crossed (a second, crossing cluster in the same footprint)
// ANGLE SYSTEMS: families (2-3 directions with play) · radial (towards a centre) ·
//   gradient (the angle turns steadily across the sheet) · zones (rectangular
//   regions, each its own angle) · colour-coded (each family its own colour)
// PANELS: single · strip (2-3 side by side) · grid (2x2) · inset (a smaller panel
//   inside the sheet); later panels repeat the first, rotated / flipped / mirrored /
//   as is, every stroke redrawn and the palette permuted.
// LAYERS: an under-layer of pale wax scumbles; a sparse crossing over-course.
// =============================================================================
const CLUSTER_PALETTES = [
    { paper: "#f1ece0", inks: ["#c8352b", "#e8b425", "#2e55a5"] },
    { paper: "#ece6d8", inks: ["#3f7d4a", "#e2772e", "#6b4a9a"] },
    { paper: "#e9e4d8", inks: ["#1d1c20", "#7d7a76", "#f5f2ea"] },
    { paper: "#d9c8a8", inks: ["#7c2f24", "#2b3f5c", "#e9dcc0", "#c9922f"] },
    { paper: "#efe9dd", inks: ["#d94f6a", "#2a9d8f", "#264653", "#e9c46a"] },
    { paper: "#2b2a2e", inks: ["#f2ede2", "#e8b425", "#d94f6a", "#5fa8d3"] },
    { paper: "#3a4a5a", inks: ["#f1e6cf", "#f09a7c", "#9fd0c4", "#1d1c20"] },
    { paper: "#e8dcc6", inks: ["#5c3d2e", "#b85c38", "#e0c097", "#2d4b3c"] },
];

// Oriented rectangles kept apart by `pad`. clip(rect, lines) returns the parts of
// the lines inside `rect` (and the bounds) that are not within `pad` of any stored
// rectangle: the clip-packing this piece needs, in a few lines of geometry.
class Footprints {
    constructor(W, H, o = {}) {
        this.W = W; this.H = H; this.pad = o.padding || 0; this.margin = o.margin || 0;
        this.cs = o.cell || Math.min(W, H) / 12;
        this.grid = new Map(); this.all = [];
    }
    static rect(x, y, w, h, a) {
        return { x, y, hw: w / 2, hh: h / 2, c: Math.cos(a), s: Math.sin(a), r: Math.hypot(w, h) / 2 };
    }
    _cells(f, grow) {
        const cs = this.cs, R = f.r + grow, out = [];
        for (let i = Math.floor((f.x - R) / cs); i <= Math.floor((f.x + R) / cs); i++)
            for (let j = Math.floor((f.y - R) / cs); j <= Math.floor((f.y + R) / cs); j++) out.push(i * 92821 + j);
        return out;
    }
    near(f, grow) {
        const seen = new Set(), out = [];
        for (const k of this._cells(f, grow)) for (const g of this.grid.get(k) || []) if (!seen.has(g)) { seen.add(g); out.push(g); }
        return out;
    }
    add(f) {
        this.all.push(f);
        for (const k of this._cells(f, this.pad)) (this.grid.get(k) || this.grid.set(k, []).get(k)).push(f);
    }
    // separating-axis test, b grown by g on every side
    static overlap(a, b, g) {
        const axes = [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]], dx = b.x - a.x, dy = b.y - a.y;
        const ext = (f, ax, grow) => (f.hw + grow) * Math.abs(f.c * ax[0] + f.s * ax[1]) + (f.hh + grow) * Math.abs(-f.s * ax[0] + f.c * ax[1]);
        for (const ax of axes) if (Math.abs(dx * ax[0] + dy * ax[1]) > ext(a, ax, 0) + ext(b, ax, g)) return false;
        return true;
    }
    // reject mode: is f clear of everything (and inside the margin)?
    fits(f) {
        const m = this.margin;
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const x = f.x + u * f.hw * f.c - v * f.hh * f.s, y = f.y + u * f.hw * f.s + v * f.hh * f.c;
            if (x < m || y < m || x > this.W - m || y > this.H - m) return false;
        }
        return !this.near(f, this.pad).some(g => Footprints.overlap(f, g, this.pad));
    }
    // [t0, t1] of segment p->q inside rect f grown by g (Liang–Barsky in f's frame), or null
    static span(f, p, q, g) {
        const lx = (x, y) => (x - f.x) * f.c + (y - f.y) * f.s, ly = (x, y) => -(x - f.x) * f.s + (y - f.y) * f.c;
        const u0 = lx(...p), v0 = ly(...p), du = lx(...q) - u0, dv = ly(...q) - v0, hw = f.hw + g, hh = f.hh + g;
        let t0 = 0, t1 = 1;
        for (const [pp, qq] of [[-du, u0 + hw], [du, hw - u0], [-dv, v0 + hh], [dv, hh - v0]]) {
            if (pp === 0) { if (qq < 0) return null; continue; }
            const r = qq / pp;
            if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
        }
        return t0 < t1 ? [t0, t1] : null;
    }
    clip(f, lines) {
        const others = this.near(f, this.pad + f.r).filter(g => Footprints.overlap(f, g, this.pad));
        const bounds = { x: this.W / 2, y: this.H / 2, hw: this.W / 2 - this.margin, hh: this.H / 2 - this.margin, c: 1, s: 0 };
        const out = [];
        for (const pl of lines) {
            let cur = null;
            for (let i = 1; i < pl.length; i++) {
                const p = pl[i - 1], q = pl[i];
                const own = Footprints.span(f, p, q, 0), box = own && Footprints.span(bounds, p, q, 0);
                let keep = box ? [[Math.max(own[0], box[0]), Math.min(own[1], box[1])]] : [];
                for (const g of others) {
                    const cut = Footprints.span(g, p, q, this.pad);
                    if (!cut) continue;
                    keep = keep.flatMap(([a, b]) => [[a, Math.min(b, cut[0])], [Math.max(a, cut[1]), b]]).filter(([a, b]) => b - a > 1e-6);
                }
                const at = t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
                for (const [a, b] of keep) {
                    if (cur && a < 1e-6) cur.push(at(b));         // continues the previous piece
                    else { if (cur) out.push(cur); cur = [at(a), at(b)]; }
                }
                if (cur && !(keep.length && keep[keep.length - 1][1] > 1 - 1e-6)) { out.push(cur); cur = null; }
            }
            if (cur) out.push(cur);
        }
        return out;
    }
}

MED.defineWork({
    name: "cluster", title: "Cluster", material: "crayon", surface: "coldPress", paperMm: [270, 190],
    about: "Wax crayon on cold-press. Clip-packed clusters of strokes in many forms and angle systems; panels repeat in plan but not in hand.",
    light: { paper: 0.25 },
    surfaceKnobs: r => { const p = Math.floor(r() * CLUSTER_PALETTES.length); return { pal: p, color: CLUSTER_PALETTES[p].paper, pebble: 0.9 }; },
    *compose(A) {
        const { mm, W, H, TAU } = A;
        const P = CLUSTER_PALETTES[A.surfaceKnobs.pal], PI2 = Math.PI / 2;
        // ---- knobs ---------------------------------------------------------------
        const K = {
            panels: A.weighted({ single: 2, strip: 2.5, grid: 1, inset: 1 }),
            relation: A.weighted({ rotate: 3, repeat: 2, mirror: 0.6, flip: 1.2 }),
            margin: A.random(8, 16) * mm,
            panelGap: A.random(4, 9) * mm,
            angles: A.weighted({ families: 3, radial: 1.2, gradient: 1.5, zones: 1.5, coded: 1.2 }),
            families: A.weighted({ 2: 3, 3: 1.5 }) | 0,
            play: A.random(0.08, 0.4),
            length: [A.random(30, 70), A.random(8, 16)],
            nib: A.random(1.8, 4.2),
            tries: A.int(2200, 4200),
            FORMS: { parallel: 6, fan: A.random(0, 2), arc: A.random(0, 2), zig: A.random(0, 1.2), stepped: A.random(0, 1.5), crossed: A.random(0, 1.2) },
            under: A.weighted({ 0: 2, 3: 1.5, 8: 1 }) | 0,
            overCourse: A.weighted({ 0: 2, 8: 1, 25: 1 }) | 0,
        };
        const inks = P.inks;
        const a0 = A.random(TAU), fam = Array.from({ length: K.families }, (_, i) => a0 + i * Math.PI / K.families + A.gauss(0, 0.15));
        const crayon = (pts, col, o = {}) => A.stroke(pts, Object.assign({ material: "crayon", color: col, size: K.nib, pressure: 0.65, profile: "press", wax: 0.6, wobble: 0.12 }, o));

        // ---- panels -----------------------------------------------------------------------------
        const M0 = K.margin, g = K.panelGap, panels = [];
        if (K.panels === "single") panels.push({ x: M0, y: M0, w: W - 2 * M0, h: H - 2 * M0 });
        else if (K.panels === "strip") {
            // strips run along the long side of the sheet
            const n = A.int(2, 3), across = W >= H;
            const pw = ((across ? W : H) - 2 * M0 - (n - 1) * g) / n;
            for (let i = 0; i < n; i++) panels.push(across ? { x: M0 + i * (pw + g), y: M0, w: pw, h: H - 2 * M0 } : { x: M0, y: M0 + i * (pw + g), w: W - 2 * M0, h: pw });
        }
        else if (K.panels === "grid") { const pw = (W - 2 * M0 - g) / 2, ph = (H - 2 * M0 - g) / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) panels.push({ x: M0 + i * (pw + g), y: M0 + j * (ph + g), w: pw, h: ph }); }
        else { // inset: the sheet, then a smaller copy of its plan inside it
            panels.push({ x: M0, y: M0, w: W - 2 * M0, h: H - 2 * M0 });
            const s = A.random(0.3, 0.45), iw = (W - 2 * M0) * s, ih = (H - 2 * M0) * s;
            panels.push({ x: A.random(M0 + 10 * mm, W - M0 - iw - 10 * mm), y: A.random(M0 + 10 * mm, H - M0 - ih - 10 * mm), w: iw, h: ih, inset: true });
        }
        const pw = panels[0].w, ph = panels[0].h; // the plan is made in the first panel's frame (0..pw, 0..ph)

        // ---- the angle system (plan coordinates) ------------------------------------------------------
        const cen = { x: A.random(-0.2, 1.2) * pw, y: A.random(-0.2, 1.2) * ph }, turn = A.random(0.6, 2.5) * A.pick([-1, 1]);
        const zones = [];
        if (K.angles === "zones") for (let i = 0, n = A.int(4, 10); i < n; i++) {
            const s = A.random(40, 140) * mm;
            zones.push({ f: Footprints.rect(A.random(pw), A.random(ph), s, s * A.random(0.4, 1), A.random(TAU)), a: A.pick(fam) + A.gauss(0, 0.3) });
        }
        const inZone = (f, x, y) => Footprints.span(f, [x, y], [x, y + 1e-9], 0) !== null;
        const angleAt = (x, y) => {
            if (K.angles === "radial") return Math.atan2(cen.y - y, cen.x - x) + (A.chance(0.3) ? PI2 : 0) + A.gauss(0, K.play * 0.4);
            if (K.angles === "gradient") return a0 + turn * (x / pw) + A.gauss(0, K.play * 0.4);
            if (K.angles === "zones") { for (const z of zones) if (inZone(z.f, x, y)) return z.a + A.gauss(0, K.play * 0.5); return a0 + A.gauss(0, K.play); }
            return A.pick(fam) + A.gauss(0, K.play);
        };
        const famIndex = a => { let best = 0, bd = 9; fam.forEach((f, i) => { const d = Math.abs(Math.sin(a - f)); if (d < bd) { bd = d; best = i; } }); return best; };

        // ---- 0. under-layer: pale wax scumbles over whole regions ---------------------------------------
        for (let i = 0; i < K.under; i++) {
            const x = A.random(W), y = A.random(H), s = A.random(40, 140) * mm, a = A.random(TAU);
            const pts = [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]].map(([u, v]) => [x + (u * Math.cos(a) - v * 0.6 * Math.sin(a)) * s / 2, y + (u * Math.sin(a) + v * 0.6 * Math.cos(a)) * s / 2]);
            A.fill([pts], { material: "crayon", color: A.pick(inks), pressure: A.random(0.2, 0.32), opacity: 0.5, angle: a, edge: 2 });
        }
        if (K.under) yield;

        // ---- plan the first panel: clip-packed footprints ----------------------------------------------
        const plan = [];
        const fp = new Footprints(pw, ph, { padding: 0.5 * mm });
        const rot = (x, y, a, u, v) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)];
        for (let t = 0; t < K.tries; t++) {
            const f = t / K.tries, L = A.lerp(K.length[0], K.length[1], Math.pow(f, 0.6)) * mm * A.random(0.8, 1.2);
            const n = A.int(3, 7), sp = K.nib * mm * A.random(0.9, 1.35), x = A.random(pw), y = A.random(ph), a = angleAt(x, y);
            const form = A.weighted(K.FORMS);
            const foot = Footprints.rect(x, y, L, n * sp * (form === "fan" ? 1.6 : 1), a);
            const lines = [], arcR = L * A.random(0.9, 1.8);
            for (let i = 0; i < n; i++) {
                const o = (i - (n - 1) / 2) * sp, j = () => A.gauss(0, 0.06) * L;
                if (form === "fan") { const spread = A.random(0.04, 0.1), d = a + (i - (n - 1) / 2) * spread, b = rot(x, y, a, -L / 2, o * 0.55); lines.push([b, [b[0] + Math.cos(d) * (L + j()), b[1] + Math.sin(d) * (L + j())]]); }
                else if (form === "arc") { const c = rot(x, y, a, 0, arcR), R = arcR + o, t0 = L / 2 / R; lines.push(A.arc(c[0], c[1], R, a - PI2 - t0, a - PI2 + t0, 16)); }
                else if (form === "zig") { const pts = [], k = A.int(3, 7); for (let s = 0; s <= k; s++) pts.push(rot(x, y, a, -L / 2 + L * s / k, o + (s % 2 ? sp * 0.35 : -sp * 0.35))); lines.push(pts); }
                else if (form === "stepped") { const l1 = L / 2 - i * L / (n + 1) * 0.8; lines.push([rot(x, y, a, -L / 2 + j() * 0.3, o), rot(x, y, a, l1, o)]); }
                else lines.push([rot(x, y, a, -L / 2 + j(), o), rot(x, y, a, L / 2 + j(), o)]);
            }
            if (form === "crossed") for (let i = 0, k = A.int(2, 4); i < k; i++) { const o = (i - 1) * sp, b = a + A.random(0.7, PI2); lines.push([rot(x, y, b, -L * 0.3, o), rot(x, y, b, L * 0.3, o)]); }
            // clip: keep the cluster only if enough of it survives (like minKeep 0.3)
            const full = lines.reduce((s, pl) => s + A.length(pl), 0);
            const strokes = fp.clip(foot, lines).filter(pl => A.length(pl) > K.nib * mm);
            if (!strokes.length || strokes.reduce((s, pl) => s + A.length(pl), 0) < 0.3 * full) continue;
            fp.add(foot);
            const ci = K.angles === "coded" ? famIndex(a) % inks.length : A.int(0, inks.length - 1);
            plan.push({ strokes, ci, odd: A.chance(0.12) ? A.int(0, inks.length - 1) : -1, pressure: A.random(0.5, 0.8) });
        }

        // ---- draw every panel from the plan --------------------------------------------------------------
        for (const [p, pn] of panels.entries()) {
            const alt = p % 2 === 1 || pn.inset, R = alt ? K.relation : "repeat", sx = pn.w / pw, sy = pn.h / ph;
            const perm = alt ? A.shuffle(inks.map((_, i) => i)) : inks.map((_, i) => i);
            const tf = ([x, y]) => [pn.x + (R === "mirror" || R === "rotate" ? pw - x : x) * sx, pn.y + (R === "flip" || R === "rotate" ? ph - y : y) * sy];
            if (pn.inset) { // clear the inset's ground with the paper colour first, then redraw small
                A.fill([[[pn.x - 3 * mm, pn.y - 3 * mm], [pn.x + pn.w + 3 * mm, pn.y - 3 * mm], [pn.x + pn.w + 3 * mm, pn.y + pn.h + 3 * mm], [pn.x - 3 * mm, pn.y + pn.h + 3 * mm]]],
                    { material: "crayon", color: P.paper, pressure: 0.9, opacity: 1, angle: 0, edge: 0.5 });
            }
            const nibK = pn.inset ? Math.max(0.35, sx) : 1;
            for (const [k, c] of plan.entries()) {
                c.strokes.forEach((pl, i) => {
                    const ci = c.odd >= 0 && i === 1 ? c.odd : c.ci;
                    crayon((i % 2 ? pl.slice().reverse() : pl).map(tf), inks[perm[ci]], { pressure: c.pressure * A.random(0.9, 1.1), size: K.nib * nibK });
                });
                if (k % 4 === 0) yield;
            }
        }

        // ---- a sparse crossing over-course (reject mode, wide spacing) -----------------------------------
        if (K.overCourse) {
            const col = A.pick(inks), fp2 = new Footprints(W, H, { padding: 6 * mm, margin: K.margin });
            for (let t = 0, k = 0; t < 600 && k < K.overCourse; t++) {
                const L = A.random(15, 40) * mm, n = A.int(3, 6), sp = K.nib * mm * 1.2, x = A.random(W), y = A.random(H), a = angleAt(x, y) + PI2;
                const foot = Footprints.rect(x, y, L, n * sp, a);
                if (!fp2.fits(foot)) continue;
                fp2.add(foot);
                k++;
                for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * sp; crayon([rot(x, y, a, -L / 2, o), rot(x, y, a, L / 2, o)], col, { pressure: 0.45, opacity: 0.85 }); }
                yield;
            }
        }
    },
});
