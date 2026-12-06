// =============================================================================
// MED adapter · p5 — use the medium framework from a p5 sketch, with the same call
// shapes as penDraw / chalkDraw:
//
//   mediumBegin({ surface: "coldPress", material: "pencil", seed, mm, light, surfaceKnobs, paper })
//                                     paper 0..1: how strongly the paper's own texture shows
//   mediumDraw(pts, col, sz, opts?)   pts = [[x,y],...], sz = HALF the line width in px
//                                     (like penDraw), opts = { material, ...knobs }
//   mediumFinish()                    shade + put the result onto the p5 canvas
//
// The medium owns the whole canvas: it renders the paper too, so call mediumBegin
// instead of background(). Uses its own seeded randomness (never touches p5's random()).
// Load after the MED scripts (core, surfaces, materials) and p5.
// =============================================================================

let _med = null;

function mediumBegin(o = {}) {
    const d = pixelDensity();
    const mm = o.mm ?? (typeof one_mm !== "undefined" && one_mm ? one_mm : min(width, height) / 200);
    _med = new MED.Medium({
        width: drawingContext.canvas.width, height: drawingContext.canvas.height, scale: d, ppm: mm * d,
        seed: o.seed ?? 7, light: Object.assign({ paper: o.paper ?? 0.6 }, o.light), material: o.material ?? "ink",
        surface: { surface: o.surface ?? "hotPress", knobs: o.surfaceKnobs || {} },
    });
    _med._mmCss = mm;
    return _med;
}

function mediumDraw(pts, col, sz, opts = {}) {
    if (!_med) mediumBegin();
    if (typeof opts === "string") opts = { material: opts };
    const o = Object.assign({}, opts);
    if (col != null) o.color = col;
    if (sz != null && o.size == null) o.size = (2 * sz) / _med._mmCss; // px half-width -> mm full width
    return _med.stroke(pts, o);
}

function mediumFinish() {
    if (_med) _med.present(drawingContext, true);
}

// knob overrides for every later stroke of a material, e.g. mediumKnobs("chalk", { dust: 0.6 })
function mediumKnobs(material, knobs) {
    if (!_med) mediumBegin();
    _med.knobs[material] = Object.assign(_med.knobs[material] || {}, knobs);
}
