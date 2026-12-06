// =============================================================================
// MED materials · dry media — pencil, charcoal, chalk/soft pastel, wax crayon.
//
// One shared model (dryDeposit), four parameter sets. The tool scrapes pigment off
// onto the peaks of the tooth: because `tooth` is a percentile, the tool's `reach`
// is literally the fraction of paper it touches. Pressure, grip (surface) and the
// tool's own streaky face set the reach; repeated passes raise `load`, which fills
// the tooth so later passes creep into the valleys.
// =============================================================================
(function (M) {
"use strict";

// knobs every dry medium has (values differ per material via `defaults`)
const DRY_KNOBS = () => ({
    bite: M.K(0.5, 0, 1.2, 0.01, "reach into the tooth at full pressure"),
    soft: M.K(0.1, 0.01, 0.4, 0.01, "softness of the contact edge (low = crisp, waxy)"),
    streak: M.K(0.3, 0, 1, 0.01, "streaks from the tool's face, along the stroke"),
    streakScale: M.K(0.08, 0.02, 1, 0.01, "streak spacing (mm)"),
    broken: M.K(0.2, 0, 1, 0.01, "irregular outer edge of the mark"),
    dust: M.K(0, 0, 1, 0.01, "loose powder and crumbs around the mark"),
    dustReach: M.K(0.8, 0.1, 4, 0.05, "how far dust falls (mm)"),
    fill: M.K(0.3, 0, 1, 0.01, "how much each pass fills the tooth"),
});

// o: { tip: cone falloff across the width, sheen: gloss added, matte: gloss removed,
//      wax: relief added (mm per full pass), mode: blend (null = glaze) }
function dryDeposit(R, S, k, c, o) {
    const ppm = c.ppm, sd = c.seed, ss = k.streakScale * ppm, dr = k.dustReach * ppm;
    const mode = o.mode ?? c.mode, waxPx = (o.wax || 0) * ppm;
    M.each(R, R.pad, (li, gi, gx, gy, d) => {
        const rr = R.r[li], v = R.v[li], p = Math.min(1.2, R.pr[li]);
        let de = d;
        if (k.broken > 0) {
            const sc = Math.max(1.5, rr * 0.45);
            de += k.broken * Math.max(1, rr * 0.3) * M.fbm2(gx / sc, gy / sc, sd, 3);
        }
        const cv = M.cov(de);
        let a = 0;
        if (cv > 0) {
            const st = k.streak > 0 ? k.streak * M.fbm1(v * rr / ss, sd + 7, 2) : 0;
            const across = 1 - o.tip * Math.min(1, v * v);
            // pressure both pushes the tool deeper into the tooth and lays down more pigment
            const reach = M.clamp(k.bite * (0.45 + 0.55 * p) * across * S.grip[gi] + 0.3 * st, 0, 1.3);
            a = k.opacity * (0.35 + 0.65 * Math.min(1, p)) * cv * M.contact(M.toothFor(S, gi, rr), S.load[gi], reach, k.soft + S.subSoft);
            // the stroke itself burnishes/fills the tooth a little, deposit or not
            S.load[gi] = Math.min(0.9, S.load[gi] + cv * p * k.fill * 0.06);
        }
        if (k.dust > 0) {
            const near = de >= 0 ? 1 : Math.exp(de / dr);
            if (near > 0.01) {
                const h = M.hash2(gx, gy, sd), crumb = M.hash2(gx >> 1, gy >> 1, sd + 3);
                let dust = k.dust * near * 0.08 * (1 - S.tooth[gi]) * p;                // fine powder settling
                if (h < k.dust * 0.035 * near) dust += k.dust * (0.3 + 0.5 * M.hash2(gx, gy, sd + 1)); // specks
                if (crumb < k.dust * 0.006 * near) dust += k.dust * 0.5;                // crumbs (2px)
                a = M.union(a, Math.min(1, dust) * k.opacity);
            }
        }
        if (a <= 0.002) return;
        S.paint(gi, c.col, a, mode);
        S.load[gi] = Math.min(0.9, S.load[gi] + a * k.fill * 0.25);
        if (o.sheen) S.gloss[gi] = Math.min(1, S.gloss[gi] + a * o.sheen * 0.35);
        if (o.matte) S.gloss[gi] *= 1 - a * o.matte;
        if (waxPx) S.relief[gi] += a * waxPx;
    });
}
M.dryDeposit = dryDeposit;
const dryPad = k => (c => k.dust > 0 ? k.dustReach * c.ppm * 4 : 2);

M.defineMaterial({
    name: "pencil", label: "Graphite pencil",
    note: "Graphite scraped onto the tooth peaks by a cone-shaped point (darker in the middle of the line). " +
        "Grade sets darkness and how deep it reaches; layered passes fill the tooth and graphite builds a " +
        "metallic sheen (raise the light's sheen / lower its elevation to see it).",
    color: "#2a2a2d", colorOnDark: "#b9bcc4",
    defaults: { size: 0.7, opacity: 0.75, pressure: 0.55, profile: "taper", wobble: 0.05, wobbleLen: 30, widthVar: 0.08, pressureJitter: 0.12,
        bite: 1.15, soft: 0.15, streak: 0.35, streakScale: 0.12, broken: 0.05, dust: 0, fill: 0.3 },
    pressureWidth: 0.25,
    knobs: Object.assign(DRY_KNOBS(), {
        grade: M.K(0.5, 0, 1, 0.01, "hardness: 0 = 4H, 0.5 = HB, 1 = 8B"),
        sheen: M.K(0.6, 0, 1.5, 0.01, "graphite shine"),
    }),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) {
        const g = k.grade;
        const kk = Object.assign({}, k, { opacity: k.opacity * (0.45 + 0.75 * g), bite: k.bite * (0.6 + 0.8 * g), soft: k.soft * (0.7 + 0.6 * g) });
        dryDeposit(R, S, kk, c, { tip: 0.45, sheen: k.sheen * (0.4 + 0.8 * g), mode: c.dark ? M.OVER : M.MULTIPLY });
    },
});

M.defineMaterial({
    name: "charcoal", label: "Charcoal",
    note: "A broad, brittle stick: irregular broken edges, a matte black that sits on the peaks, and loose " +
        "powder settling into the valleys and drifting just outside the mark.",
    color: "#1a1918", colorOnDark: "#d9d5cc",
    defaults: { size: 3.5, opacity: 0.85, pressure: 0.6, profile: "taper", wobble: 0.12, wobbleLen: 35, widthVar: 0.25, pressureJitter: 0.2,
        bite: 0.85, soft: 0.1, streak: 0.4, streakScale: 0.12, broken: 0.45, dust: 0.35, dustReach: 0.8, fill: 0.25 },
    pressureWidth: 0.4,
    knobs: DRY_KNOBS(),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.1, matte: 0.8, mode: c.dark ? M.OVER : M.MULTIPLY }); },
});

M.defineMaterial({
    name: "chalk", label: "Chalk / soft pastel",
    note: "Opaque pigment on the peaks only: the classic broken chalk line, crumbs and dust falling around it, " +
        "and the coloured ground showing through the valleys until heavy pressure or many passes fill them. " +
        "Try it on blackboard, pastel and sanded.",
    color: "#3d6a99", colorOnDark: "#f2efe6",
    defaults: { size: 6, opacity: 0.93, pressure: 0.55, profile: "taper", wobble: 0.15, wobbleLen: 40, widthVar: 0.2, pressureJitter: 0.2,
        bite: 0.95, soft: 0.07, streak: 0.5, streakScale: 0.5, broken: 0.35, dust: 0.3, dustReach: 1.2, fill: 0.35 },
    pressureWidth: 0.3,
    knobs: DRY_KNOBS(),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.35, matte: 0.5, mode: M.OVER }); },
});

M.defineMaterial({
    name: "crayon", label: "Wax crayon / oil pastel",
    note: "Waxy and crisp: a hard contact edge, strong streaks from the stick's face, and a little thickness " +
        "and shine (relief + gloss) so it catches the light. Raise fill and pressure for oil-pastel smearing.",
    color: "#c93f2b", colorOnDark: "#ffcf5a",
    defaults: { size: 4, opacity: 0.95, pressure: 0.6, profile: "even", wobble: 0.1, wobbleLen: 35, widthVar: 0.1, pressureJitter: 0.15,
        bite: 0.9, soft: 0.04, streak: 0.45, streakScale: 0.15, broken: 0.15, dust: 0, fill: 0.4 },
    pressureWidth: 0.2,
    knobs: Object.assign(DRY_KNOBS(), { wax: M.K(0.5, 0, 1.5, 0.01, "thickness and shine of the wax") }),
    pad: (k, c) => dryPad(k)(c),
    apply(R, S, k, c) { dryDeposit(R, S, k, c, { tip: 0.05, sheen: 0.3 * k.wax, wax: 0.012 * k.wax, mode: M.OVER }); },
});

})(globalThis.MED = globalThis.MED || {});
