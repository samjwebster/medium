// =============================================================================
// MED bench · scenes — test drawings. Pure JS (no DOM), so they also render headless
// (tests/render.js). Each scene is a generator that yields after every stroke so the
// bench can draw progressively.
//
// sc (scene context): W, H, mm (units per mm), rng, material, colour(name?),
//   stroke(pts, opts), label(x, y, text), materials[], surfaces[]
// A scene may define layout(env) -> surface regions, to put several surfaces on one sheet.
// =============================================================================
(function (M) {
"use strict";

// ---- shapes: all return polylines [[x, y], ...] -----------------------------------

const SH = M.shapes = {};
SH.line = (x0, y0, x1, y1, n = 2) => Array.from({ length: n }, (_, i) => [x0 + (x1 - x0) * i / (n - 1), y0 + (y1 - y0) * i / (n - 1)]);
SH.wave = (x, y, len, amp, periods = 2, n = 80) =>
    Array.from({ length: n }, (_, i) => [x + len * i / (n - 1), y + amp * Math.sin(2 * Math.PI * periods * i / (n - 1))]);
SH.circle = (cx, cy, r, n = 90) => { const p = Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]); p.push(p[0]); return p; };
SH.spiral = (cx, cy, r, turns = 3, n = 240) =>
    Array.from({ length: n }, (_, i) => { const t = i / (n - 1), a = t * turns * 2 * Math.PI; return [cx + r * t * Math.cos(a), cy + r * t * Math.sin(a)]; });
SH.zigzag = (x, y, w, h, teeth = 5) => Array.from({ length: teeth * 2 + 1 }, (_, i) => [x + w * i / (teeth * 2), y + (i % 2 ? -h / 2 : h / 2)]);
// parallel lines through a rect at `angle` (rad), spaced `pitch`
SH.hatch = function (x, y, w, h, angle, pitch) {
    const cx = x + w / 2, cy = y + h / 2, R = Math.hypot(w, h) / 2, ca = Math.cos(angle), sa = Math.sin(angle);
    const out = [];
    for (let o = -R; o <= R; o += pitch) {
        // line: centre + o*normal + t*dir, clipped to the rect (Liang–Barsky)
        const px = cx - sa * o, py = cy + ca * o;
        let t0 = -R, t1 = R;
        const clip = (p, q) => { if (Math.abs(p) < 1e-9) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
        if (clip(-ca, px - x) && clip(ca, x + w - px) && clip(-sa, py - y) && clip(sa, y + h - py) && t1 > t0)
            out.push([[px + ca * t0, py + sa * t0], [px + ca * t1, py + sa * t1]]);
    }
    return out;
};
// back-and-forth scribble filling a rect (one continuous stroke)
SH.scribble = function (x, y, w, h, rng, rows = 8) {
    const pts = [];
    for (let i = 0; i <= rows; i++) {
        const yy = y + h * i / rows + (rng() - 0.5) * h / rows * 0.6;
        const xa = x + rng() * w * 0.08, xb = x + w - rng() * w * 0.08;
        if (i % 2) pts.push([xb, yy], [xa, yy + h / rows * 0.5]); else pts.push([xa, yy], [xb, yy + h / rows * 0.5]);
    }
    return pts;
};
// a hand-drawn closed-ish blob outline
SH.blob = (cx, cy, r, rng, n = 70) => {
    const ph = [rng() * 6, rng() * 6, rng() * 6];
    const p = Array.from({ length: n }, (_, i) => {
        const a = 2 * Math.PI * i / n;
        const rr = r * (1 + 0.12 * Math.sin(2 * a + ph[0]) + 0.07 * Math.sin(3 * a + ph[1]) + 0.04 * Math.sin(5 * a + ph[2]));
        return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
    });
    p.push(p[0]); return p;
};

// ---- helpers -------------------------------------------------------------------------

// split a rect into a grid of n cells, as square-ish as fits
function grid(n, x, y, w, h, gap) {
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
        const rows = Math.ceil(n / cols), cw = (w - gap * (cols - 1)) / cols, ch = (h - gap * (rows - 1)) / rows;
        const score = Math.min(cw, ch * 1.4);
        if (!best || score > best.score) best = { cols, rows, cw, ch, score };
    }
    return Array.from({ length: n }, (_, i) => {
        const c = i % best.cols, r = Math.floor(i / best.cols);
        return { x: x + c * (best.cw + gap), y: y + r * (best.ch + gap), w: best.cw, h: best.ch };
    });
}
M.sceneGrid = grid;

// a small set of marks that shows a material's character inside one cell
function* sampler(sc, cell, opts = {}) {
    const { x, y, w, h } = cell, m = Math.min(w, h) * 0.08;
    const X = x + m, Y = y + m * 2.2, Wd = w - 2 * m, Hd = h - m * 3.2;
    const sz = opts.size ?? Math.min(sc.size(opts.material), Hd * 0.07 / sc.mm);
    opts = Object.assign({ size: sz }, opts);
    yield sc.stroke(SH.line(X, Y + Hd * 0.08, X + Wd, Y + Hd * 0.08), opts);
    yield sc.stroke(SH.wave(X, Y + Hd * 0.3, Wd, Hd * 0.08, 1.5), Object.assign({ profile: "taper" }, opts));
    const pitch = Math.max(sz * sc.mm * 1.7, Hd * 0.04);
    for (const l of SH.hatch(X, Y + Hd * 0.48, Wd * 0.45, Hd * 0.5, -Math.PI / 4, pitch)) yield sc.stroke(l, opts);
    yield sc.stroke(SH.scribble(X + Wd * 0.55, Y + Hd * 0.48, Wd * 0.45, Hd * 0.45, sc.rng, 6), Object.assign({ profile: "even" }, opts));
}

// ---- scenes ----------------------------------------------------------------------------

M.SCENES = {
    specimen: {
        label: "Specimen sheet",
        note: "The selected material on the selected surface: sizes, pressure profiles, curves and corners, tone building.",
        *run(sc) {
            const { W, H } = sc, mg = Math.min(W, H) * 0.05;
            const rowH = (H - 2 * mg) / 4, X0 = mg, X1 = W - mg, cw = (X1 - X0);
            const cap = f => Math.min(sc.size() * f, rowH * 0.06 * f / sc.mm); // big tools shrink to fit
            const s = cap(1), px = s * sc.mm;
            const row = r => mg + rowH * r + rowH * 0.22;

            // 1: sizes
            sc.label(X0, row(0) - rowH * 0.12, "size  x0.5 · x1 · x2 · x4");
            for (const [i, f] of [0.5, 1, 2, 4].entries()) {
                const y = row(0) + rowH * (0.08 + i * 0.17);
                yield sc.stroke(SH.line(X0, y, X0 + cw * 0.45, y), { size: cap(f), profile: "even" });
            }
            // pressure profiles
            const profs = ["even", "taper", "press", "flick", "swell", "rise"];
            sc.label(X0 + cw * 0.52, row(0) - rowH * 0.12, "pressure  " + profs.join(" · "));
            for (const [i, p] of profs.entries()) {
                const y = row(0) + rowH * (0.03 + i * 0.11);
                yield sc.stroke(SH.line(X0 + cw * 0.52, y, X1, y), { profile: p, size: cap(1.5) });
            }

            // 2: curves and corners
            sc.label(X0, row(1) - rowH * 0.12, "wave · zigzag · spiral · circle · dots");
            const ry = row(1) + rowH * 0.3, seg = cw / 5;
            yield sc.stroke(SH.wave(X0, ry, seg * 0.9, rowH * 0.22, 1.5));
            yield sc.stroke(SH.zigzag(X0 + seg, ry, seg * 0.85, rowH * 0.45, 4));
            yield sc.stroke(SH.spiral(X0 + seg * 2.45, ry, rowH * 0.3, 3));
            yield sc.stroke(SH.circle(X0 + seg * 3.45, ry, rowH * 0.28));
            for (let i = 0; i < 12; i++) {
                const dx = X0 + seg * 4.1 + (i % 4) * seg * 0.25, dy = ry - rowH * 0.2 + Math.floor(i / 4) * rowH * 0.22;
                yield sc.stroke([[dx, dy]], { profile: "even", size: cap(1 + (i % 3)) });
            }

            // 3: tone: hatch, crosshatch, scribble, 1/2/3 passes
            sc.label(X0, row(2) - rowH * 0.12, "hatch · cross-hatch · scribble · 1, 2, 3 passes");
            const ty = row(2) - rowH * 0.02, th = rowH * 0.72, tw = cw / 6 - mg * 0.3, pitch = Math.max(px * 1.8, tw * 0.05);
            for (const l of SH.hatch(X0, ty, tw, th, -Math.PI / 4, pitch)) yield sc.stroke(l);
            for (const a of [-Math.PI / 4, Math.PI / 4]) for (const l of SH.hatch(X0 + cw / 6, ty, tw, th, a, pitch)) yield sc.stroke(l);
            yield sc.stroke(SH.scribble(X0 + 2 * cw / 6, ty, tw, th, sc.rng, 10), { profile: "even" });
            for (let p = 1; p <= 3; p++) for (let rep = 0; rep < p; rep++)
                for (const l of SH.hatch(X0 + (2 + p) * cw / 6, ty, tw, th, -Math.PI / 4 + rep * 0.5, pitch)) yield sc.stroke(l);

            // 4: broad marks: heavy pressure fill vs light
            sc.label(X0, row(3) - rowH * 0.12, "broad strokes  light → heavy pressure");
            for (let i = 0; i < 5; i++) {
                const xx = X0 + i * cw / 5, p = 0.2 + 0.2 * i;
                for (let j = 0; j < 4; j++) {
                    const y = row(3) + rowH * (j * 0.16);
                    yield sc.stroke(SH.line(xx, y, xx + cw / 5 - mg * 0.5, y + rowH * 0.03), { pressure: p, size: cap(3), profile: "even" });
                }
            }
        },
    },

    surfaces: {
        label: "Material × every surface",
        note: "The selected material on each surface. The selected surface's knobs apply to its own cell.",
        layout(env) {
            const names = env.surfaces, cells = grid(names.length, 0, 0, env.W, env.H, 0);
            return names.map((s, i) => Object.assign({ surface: s, knobs: env.surfaceKnobs(s) }, cells[i]));
        },
        *run(sc) {
            const cells = grid(sc.surfaces.length, 0, 0, sc.W, sc.H, 0);
            for (const [i, s] of sc.surfaces.entries()) {
                sc.label(cells[i].x + 8, cells[i].y + 6, M.surfaces[s].label);
                yield* sampler(sc, cells[i]);
            }
        },
    },

    materials: {
        label: "Every material × surface",
        note: "Each material (with its own knob settings and colour) on the selected surface.",
        *run(sc) {
            const mg = Math.min(sc.W, sc.H) * 0.02, cells = grid(sc.materials.length, mg, mg, sc.W - 2 * mg, sc.H - 2 * mg, mg);
            for (const [i, m] of sc.materials.entries()) {
                sc.label(cells[i].x, cells[i].y, M.materials[m].label);
                yield* sampler(sc, cells[i], { material: m });
            }
        },
    },

    matrix: {
        label: "Matrix: materials × surfaces",
        note: "Rows are materials, columns surfaces. Heavy: one quick wave + patch per cell.",
        layout(env) {
            const names = env.surfaces, cw = env.W / names.length;
            return names.map((s, i) => ({ surface: s, knobs: env.surfaceKnobs(s), x: i * cw, y: 0, w: cw, h: env.H }));
        },
        *run(sc) {
            const S = sc.surfaces, Ms = sc.materials, cw = sc.W / S.length, top = 22, rh = (sc.H - top) / Ms.length;
            S.forEach((s, i) => sc.label(i * cw + 4, 4, M.surfaces[s].label));
            for (const [j, m] of Ms.entries()) {
                sc.label(4, top + j * rh + 2, M.materials[m].label);
                for (let i = 0; i < S.length; i++) {
                    const x = i * cw + cw * 0.1, y = top + j * rh + rh * 0.3, w = cw * 0.8, h = rh * 0.6;
                    const sz = Math.min(sc.size(m), h / sc.mm * 0.35);
                    yield sc.stroke(SH.wave(x, y + h * 0.1, w, h * 0.12, 1), { material: m, size: sz, profile: "taper" });
                    for (const l of SH.hatch(x, y + h * 0.35, w, h * 0.6, -0.6, Math.max(sz * sc.mm * 1.6, 3)))
                        yield sc.stroke(l, { material: m, size: sz });
                }
            }
        },
    },

    layering: {
        label: "Layering & glazing",
        note: "Five colours as horizontal bands, then the same five as vertical bands on top: how the material mixes and covers.",
        *run(sc) {
            const pal = ["#c0392b", "#e0a526", "#2e7d5b", "#2f5fa8", "#5b3f8c"];
            const mg = Math.min(sc.W, sc.H) * 0.08, w = sc.W - 2 * mg, h = sc.H - 2 * mg, s = sc.size();
            const bandStrokes = (x0, y0, x1, y1, vertical, col) => {
                const span = vertical ? x1 - x0 : y1 - y0, pitch = Math.max(s * sc.mm * 0.8, 2), out = [];
                for (let o = pitch / 2; o < span; o += pitch)
                    out.push(vertical ? SH.line(x0 + o, y0, x0 + o, y1) : SH.line(x0, y0 + o, x1, y0 + o));
                return out.map(p => [p, col]);
            };
            sc.label(mg, mg * 0.4, "horizontal bands first, then vertical on top");
            for (const [i, col] of pal.entries())
                for (const [p, c] of bandStrokes(mg, mg + i * h / 5, mg + w, mg + (i + 0.8) * h / 5, false, col)) yield sc.stroke(p, { color: c, profile: "even" });
            for (const [i, col] of pal.entries())
                for (const [p, c] of bandStrokes(mg + i * w / 5, mg, mg + (i + 0.8) * w / 5, mg + h, true, col)) yield sc.stroke(p, { color: c, profile: "even" });
        },
    },

    pressure: {
        label: "Pressure & speed study",
        note: "Columns: base pressure 0.1 → 1. Rows: each pressure profile. Bottom: one long stroke rising light → heavy.",
        *run(sc) {
            const mg = Math.min(sc.W, sc.H) * 0.06, profs = Object.keys(M.profiles), cols = 6;
            const cw = (sc.W - 2 * mg) / cols, rh = (sc.H - 2 * mg) / (profs.length + 2);
            for (let i = 0; i < cols; i++) sc.label(mg + i * cw, mg * 0.4, "p " + (0.1 + 0.9 * i / (cols - 1)).toFixed(2));
            for (const [j, p] of profs.entries()) {
                sc.label(4, mg + j * rh + rh * 0.3, p);
                for (let i = 0; i < cols; i++) {
                    const x = mg + i * cw + cw * 0.08, y = mg + j * rh + rh * 0.5;
                    yield sc.stroke(SH.wave(x, y, cw * 0.84, rh * 0.15, 0.5), { profile: p, pressure: 0.1 + 0.9 * i / (cols - 1) });
                }
            }
            const y = mg + (profs.length + 0.8) * rh;
            sc.label(mg, y - rh * 0.6, "rise (×2 size)");
            yield sc.stroke(SH.wave(mg, y, sc.W - 2 * mg, rh * 0.3, 2.5, 200), { profile: "rise", pressure: 1, size: sc.size() * 2 });
        },
    },

    mixed: {
        label: "Mixed media still",
        note: "A small generative piece: watercolour washes, ink contours, pencil hatching in shadow, chalk highlights.",
        *run(sc) {
            const rng = sc.rng, mm = sc.mm, mg = Math.min(sc.W, sc.H) * 0.08;
            // pack some circles
            const C = [];
            for (let tries = 0; tries < 4000 && C.length < 14; tries++) {
                const r = (0.06 + rng() * 0.16) * Math.min(sc.W, sc.H);
                const x = mg + r + rng() * (sc.W - 2 * mg - 2 * r), y = mg + r + rng() * (sc.H - 2 * mg - 2 * r);
                if (C.every(c => Math.hypot(c.x - x, c.y - y) > c.r + r + 4 * mm)) C.push({ x, y, r });
            }
            const pal = ["#2f66b3", "#d9822b", "#3c8d6e", "#b8434d", "#6b4c9a", "#e0b331"];
            for (const c of C) {                                  // washes
                c.col = rng.pick(pal);
                yield sc.stroke(SH.blob(c.x, c.y, c.r * 0.55, rng), { material: "watercolor", color: c.col, size: c.r * 0.9 / mm, wobble: 1.2 });
            }
            for (const c of C)                                    // second glaze, offset
                if (rng() < 0.6) yield sc.stroke(SH.blob(c.x + c.r * 0.2, c.y + c.r * 0.15, c.r * 0.4, rng), { material: "watercolor", color: c.col, size: c.r * 0.5 / mm, opacity: 0.35 });
            for (const c of C)                                    // pencil shadow hatching (lower right)
                for (const l of SH.hatch(c.x, c.y, c.r * 0.9, c.r * 0.9, -Math.PI / 4, 1.4 * mm))
                    if (Math.hypot((l[0][0] + l[1][0]) / 2 - c.x, (l[0][1] + l[1][1]) / 2 - c.y) < c.r * 0.85)
                        yield sc.stroke(l, { material: "pencil", size: 0.5, pressure: 0.45 });
            for (const c of C)                                    // ink contours
                yield sc.stroke(SH.circle(c.x, c.y, c.r, 120), { material: "ink", size: 0.45 });
            for (const c of C)                                    // chalk highlight
                yield sc.stroke(SH.wave(c.x - c.r * 0.55, c.y - c.r * 0.45, c.r * 0.5, c.r * 0.05, 0.5, 20), { material: "chalk", color: "#fbf8f0", size: Math.min(5, c.r * 0.12 / mm), pressure: 0.5 });
        },
    },

    draw: {
        label: "Draw (mouse / pen)",
        note: "Draw with the selected material. A pen tablet's pressure is used; with a mouse the pressure profile applies. Strokes replay when you change any setting.",
        interactive: true,
        *run(sc) {
            for (const s of sc.drawn || []) yield sc.stroke(s.pts, s.opts);
        },
    },
};


// ---- running a scene ----------------------------------------------------------------
// env: { W, H (css units), scale (device px per unit), zoom (units per mm), seed,
//        surface, surfaceKnobs: {name: {...}}, material, matKnobs: {name: {...}},
//        colors: {name: hex}, light, drawn }
// -> { med, gen, labels }  (step gen until done, then med.present / renderInto)
M.startScene = function (name, env) {
    const scene = M.SCENES[name];
    const surfaces = env.surfaces || Object.keys(M.surfaces), materials = env.materials || Object.keys(M.materials);
    const sk = s => (env.surfaceKnobs && env.surfaceKnobs[s]) || {};
    const layout = scene.layout
        ? scene.layout({ W: env.W, H: env.H, surfaces, surfaceKnobs: sk })
        : { surface: env.surface, knobs: sk(env.surface) };
    const med = new M.Medium({
        width: Math.round(env.W * env.scale), height: Math.round(env.H * env.scale), scale: env.scale,
        ppm: env.zoom * env.scale, seed: env.seed, surface: layout, light: env.light, material: env.material,
    });
    Object.assign(med.knobs, env.matKnobs || {});
    Object.assign(med.colors, env.colors || {});
    const labels = [];
    const sc = {
        W: env.W, H: env.H, mm: env.zoom, rng: M.rng(M.mix32(env.seed, 99)),
        material: env.material, materials, surfaces, drawn: env.drawn, med,
        size: m => M.knobValues(M.materials[m || env.material].knobs, med.knobs[m || env.material]).size,
        stroke: (pts, opts = {}) => med.stroke(pts, Object.assign({ material: env.material }, opts)),
        label: (x, y, text) => labels.push({ x, y, text }),
    };
    return { med, gen: scene.run(sc), labels, scene };
};

})(globalThis.MED = globalThis.MED || {});
