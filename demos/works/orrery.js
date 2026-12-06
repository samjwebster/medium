// =============================================================================
// ORRERY — graphite pencil · hot-press
//
// A solar system drawn like an illustrator would shade it: every body is a
// sphere rendered with cross-contour hatching — latitude lines for one pass,
// longitude for the next — and each pass only lays graphite where the sphere's
// shading is darker than that pass's threshold. Pressure follows the tone, so the
// pencil bites harder in the core shadow and the graphite sheen builds there.
//   1. sun        a large sphere, often off-centre
//   2. orbits     tilted ellipses around it, clipped: they break behind bodies
//   3. planets    on the orbits: plain, banded (gas giants) or ringed; small moons
//   4. asteroids  a dense fill of tiny spheres in everything left
// =============================================================================
MED.defineWork({
    name: "orrery", title: "Orrery", material: "pencil", surface: "hotPress", paperMm: [200, 250],
    about: "Graphite on hot-press. A solar system, every sphere shaded with cross-contour hatching.",
    light: { paper: 0.4, sheen: 1.2 },
    *compose(A) {
        const { mm, W, H, TAU } = A;
        const L = norm3([-0.55, -0.62, 0.56]);
        const pk = A.spacer({ padding: 1.6 * mm, margin: 10 * mm });
        const PASSES = [0.1, 0.3, 0.5, 0.7, 0.86];
        const pencil = (pts, pr, o = {}) => A.stroke(pts, Object.assign({ material: "pencil", size: 0.45, grade: 0.62, profile: "even", pointPressure: pr, wobble: 0.04 }, o));

        function norm3(v) { const l = Math.hypot(...v); return v.map(c => c / l); }

        // shading of a unit normal: 0 = lit paper, 1 = darkest
        function tone(n, body) {
            const lam = n[0] * L[0] + n[1] * L[1] + n[2] * L[2];
            let t = lam > 0 ? Math.pow(1 - lam, 1.6) * 0.8 : 0.8 + 0.2 * Math.min(1, -lam * 3);
            if (lam < 0) t -= 0.12 * Math.pow(1 - n[2], 2.5);          // reflected light at the shadow rim
            if (body.bands) { // gas giant: bands by latitude in the body's frame
                const lat = body.toLocal(n)[1];
                t += body.bands * (0.5 + 0.5 * Math.sin(lat * body.bandFreq + body.bandPhase) > 0.62 ? 1 : 0) * (1 - t * 0.5);
            }
            return A.clamp(body.base + (1 - body.base) * t, 0, 1);
        }

        function makeBody(cx, cy, r, kind) {
            const phi = A.random(0.25, 1.1), psi = A.random(TAU), cf = Math.cos(phi), sf = Math.sin(phi), cp = Math.cos(psi), sp = Math.sin(psi);
            return {
                cx, cy, r, kind, base: A.random(0, 0.25), bands: kind === "banded" ? A.random(0.2, 0.4) : 0,
                bandFreq: A.int(4, 9), bandPhase: A.random(TAU),
                // local sphere point (unit) -> view (unit)
                toView([x, y, z]) {
                    const y1 = y * cf - z * sf, z1 = y * sf + z * cf;
                    return [x * cp - y1 * sp, x * sp + y1 * cp, z1];
                },
                toLocal([X, Y, Z]) {
                    const x = X * cp + Y * sp, y1 = -X * sp + Y * cp;
                    return [x, y1 * cf + Z * sf, -y1 * sf + Z * cf];
                },
            };
        }

        // hatch the visible half of a body: returns [{pts, pr}] (pressure per point)
        function hatchBody(body, el) {
            const { cx, cy, r } = body, out = [];
            const p = A.clamp(r / 9, 0.75 * mm, 1.15 * mm);
            PASSES.forEach((th, k) => {
                const lat = k % 2 === 0, off = (k >> 1) * 0.5, step = p * (1 + 0.08 * k);
                const nCurves = Math.max(2, Math.round(Math.PI * r / step));
                for (let i = 0; i < nCurves; i++) {
                    const u = (i + off + 0.5) / nCurves; // 0..1
                    const pts = [], m = Math.max(16, Math.round(r / (0.5 * mm)));
                    for (let j = 0; j <= m; j++) {
                        const v = j / m;
                        let loc;
                        if (lat) { const b = (u - 0.5) * Math.PI, l = v * TAU; loc = [Math.cos(b) * Math.cos(l), Math.sin(b), Math.cos(b) * Math.sin(l)]; }
                        else { const l = u * Math.PI, b = (v - 0.5) * Math.PI; loc = [Math.cos(b) * Math.cos(l), Math.sin(b), Math.cos(b) * Math.sin(l)]; }
                        const n = body.toView(loc);
                        pts.push(n[2] > 0.02 ? { x: cx + n[0] * r, y: cy + n[1] * r, n } : null);
                    }
                    // segments where visible and darker than this pass's threshold
                    let cur = [];
                    const flush = () => { if (cur.length > 2) out.push(cur.map(q => [q.x, q.y])); cur = []; };
                    for (const q of pts) {
                        if (q && tone(q.n, body) > th + A.gauss(0, 0.02)) cur.push(q); else flush();
                    }
                    flush();
                }
            });
            const lines = out;
            return lines.map(pl => ({ pts: pl, pr: pl.map(([x, y]) => pressureAt(body, x, y)) }));
        }
        function pressureAt(body, x, y) {
            const dx = (x - body.cx) / body.r, dy = (y - body.cy) / body.r, nz = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
            return 0.35 + 0.75 * tone([dx, dy, nz], body);
        }

        function* drawBody(body, el) {
            let n = 0;
            for (const { pts, pr } of hatchBody(body, el)) { pencil(pts, pr); if (++n % 12 === 0) yield; }
            // contour: firm on the shadow side, gone on the lit side
            const ring = A.circle(body.cx, body.cy, body.r, Math.max(24, Math.round(body.r / mm * 3)));
            let seg = [];
            const segs = [];
            for (const [x, y] of ring) {
                const nx = (x - body.cx) / body.r, ny = (y - body.cy) / body.r;
                if (nx * L[0] + ny * L[1] < 0.15) seg.push([x, y]); else { if (seg.length > 1) segs.push(seg); seg = []; }
            }
            if (seg.length > 1) segs.push(seg);
            for (const s of segs) pencil(s, s.map(() => 0.8), { size: 0.4 });
            yield;
        }

        function* ring(body, tilt, rot) { // planetary ring: concentric ellipse arcs, hidden behind the body
            const ca = Math.cos(rot), sa = Math.sin(rot);
            for (let k = 0; k < 5; k++) {
                const R = body.r * (1.45 + k * 0.13), pts = [];
                for (let i = 0; i <= 160; i++) {
                    const a = i / 160 * TAU, ex = R * Math.cos(a), ey = R * Math.sin(a) * tilt;
                    const x = body.cx + ex * ca - ey * sa, y = body.cy + ex * sa + ey * ca;
                    const behind = Math.sin(a) < 0 && Math.hypot(x - body.cx, y - body.cy) < body.r * 1.03;
                    pts.push(behind ? null : [x, y]);
                }
                let cur = [];
                for (const q of pts) { if (q) cur.push(q); else { if (cur.length > 1) pencil(cur, cur.map(() => 0.55 + 0.1 * (k % 2))); cur = []; } }
                if (cur.length > 1) pencil(cur, cur.map(() => 0.55));
            }
            yield;
        }

        // 1. sun
        const sun = { x: A.random(0.3, 0.7) * W, y: A.random(0.3, 0.6) * H, r: A.random(0.16, 0.26) * Math.min(W, H) };
        pk.circle(sun.x, sun.y, sun.r, 4 * mm); const sunEl = null;
        const sunBody = makeBody(sun.x, sun.y, sun.r, "plain"); sunBody.base = 0;
        yield* drawBody(sunBody, sunEl);

        // 2. orbits (shared tilt), drawn after planets so they break behind them
        const tilt = A.random(0.3, 0.6), orot = A.random(-0.5, 0.5), nOrb = A.int(4, 7);
        const orbitR = Array.from({ length: nOrb }, (_, i) => sun.r * (1.35 + i * A.random(0.35, 0.55)));
        const orbitPt = (R, a) => [sun.x + R * Math.cos(a) * Math.cos(orot) - R * Math.sin(a) * tilt * Math.sin(orot),
            sun.y + R * Math.cos(a) * Math.sin(orot) + R * Math.sin(a) * tilt * Math.cos(orot)];

        // 3. planets on the orbits (+ moons)
        for (const R of orbitR) {
            const count = A.int(1, 3);
            for (let c = 0; c < count; c++) {
                for (let t = 0; t < 40; t++) {
                    const [x, y] = orbitPt(R, A.random(TAU));
                    const r = A.random(5, 17) * mm, kind = A.weighted({ plain: 3, banded: 2, ringed: 1.2 });
                    if (!pk.circle(x, y, kind === "ringed" ? r * 2.2 : r, 2.5 * mm)) continue;
                    const el = null;
                    const body = makeBody(x, y, r, kind);
                    yield* drawBody(body, kind === "ringed" ? null : el);
                    if (kind === "ringed") yield* ring(body, A.random(0.25, 0.4), orot + A.gauss(0, 0.15));
                    for (let m = 0, moons = A.int(0, 3); m < moons; m++) {
                        const a = A.random(TAU), d = r * A.random(1.6, 2.6), mr = A.random(1, 2.6) * mm;
                        if (pk.circle(x + d * Math.cos(a), y + d * Math.sin(a), mr, 0.8 * mm)) yield* drawBody(makeBody(x + d * Math.cos(a), y + d * Math.sin(a), mr, "plain"), null);
                    }
                    break;
                }
            }
        }
        for (const R of orbitR) {
            const pts = [];
            for (let i = 0; i <= 240; i++) pts.push(orbitPt(R, i / 240 * TAU));
            const el = pk.clipLine(pts, 0.35 * mm, { pad: 1.4 * mm, minKeep: 0.05, confine: false });
            if (el) for (const pl of el.lines) pencil(pl, pl.map(() => 0.75), { size: 0.4, grade: 0.6 });
            yield;
        }

        // 4. asteroid belt between two orbits (dense), plus a sparse sprinkle and a field-driven drift
        const bi = A.int(0, nOrb - 2), beltR = (orbitR[bi] + orbitR[bi + 1]) / 2, beltW = (orbitR[bi + 1] - orbitR[bi]) * A.random(0.25, 0.45);
        const drift = A.field(1.4);
        const ellR = (x, y) => { // elliptical "orbit radius" of a point
            const dx = x - sun.x, dy = y - sun.y, u = dx * Math.cos(orot) + dy * Math.sin(orot), v = -dx * Math.sin(orot) + dy * Math.cos(orot);
            return Math.hypot(u, v / tilt);
        };
        for (let t = 0; t < 9000; t++) {
            const r = A.lerp(4.5, 0.9, Math.pow(t / 9000, 0.45)) * mm * A.random(0.6, 1);
            const x = A.random(W), y = A.random(H);
            const inBelt = Math.exp(-Math.pow((ellR(x, y) - beltR) / beltW, 2));
            if (A.random() > Math.max(inBelt, 0.06 + 0.5 * Math.pow(drift(x, y), 6))) continue;
            if (!pk.circle(x, y, r, 0.9 * mm)) continue;
            yield* drawBody(makeBody(x, y, r, A.chance(0.15) ? "banded" : "plain"), null);
        }
    },
});
