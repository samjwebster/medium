// =============================================================================
// MED bench · app.js — the explorer UI. Plain DOM + canvas (no p5 needed).
//
// Everything you set lives in `state` and is mirrored to the URL hash, so a
// reload (or a copied link) brings back the same scene, knobs and seed.
// Keys: r = new seed   s = save PNG   l = toggle labels   1-8 = scene
// =============================================================================
(function (M) {
"use strict";

const DEFAULT_STATE = {
    scene: "specimen", surface: "coldPress", material: "ink",
    zoom: 4, hidpi: false, seed: 7, labels: true,
    light: { azimuth: 125, elevation: 40, strength: 1, sheen: 1, paper: 0.6 },
    surfKnobs: {}, matKnobs: {}, colors: {},
};
let state = loadState();
let run = null, strokes = 0, t0 = 0, drawn = [], restartTimer = null;

const paper = document.getElementById("paper"), overlay = document.getElementById("overlay");
const pctx = paper.getContext("2d"), octx = overlay.getContext("2d");
const panel = document.getElementById("panel"), status = document.getElementById("status");

// ---- state <-> URL ------------------------------------------------------------------

function loadState() {
    try {
        const s = JSON.parse(decodeURIComponent(location.hash.slice(1)));
        return Object.assign(structuredClone(DEFAULT_STATE), s, { light: Object.assign({}, DEFAULT_STATE.light, s.light) });
    } catch (e) { return structuredClone(DEFAULT_STATE); }
}
let saveTimer = null;
function saveState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => history.replaceState(null, "", "#" + encodeURIComponent(JSON.stringify(state))), 300);
}

// ---- rendering ------------------------------------------------------------------------

function size() {
    // the sheet fills the area beside the panel
    const well = document.getElementById("well");
    const W = Math.floor(Math.max(300, well.clientWidth - 2)), H = Math.floor(Math.max(300, well.clientHeight - 2));
    const dpr = state.hidpi ? Math.min(2, window.devicePixelRatio || 1) : 1;
    return { W, H, dpr };
}

function restart(delay = 0) {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
        setStatus("building surface…");
        // let the status paint before the (synchronous) surface build
        requestAnimationFrame(() => setTimeout(start, 0));
    }, delay);
}

function start() {
    const { W, H, dpr } = size();
    const stage = document.getElementById("stage");
    stage.style.width = W + "px"; stage.style.height = H + "px";
    for (const c of [paper, overlay]) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
        c.style.width = W + "px"; c.style.height = H + "px";
    }
    const tb = performance.now();
    run = M.startScene(state.scene, {
        W, H, scale: dpr, zoom: state.zoom, seed: state.seed,
        surface: state.surface, surfaceKnobs: state.surfKnobs,
        material: state.material, matKnobs: state.matKnobs, colors: state.colors,
        light: state.light, drawn,
    });
    run.buildMs = performance.now() - tb;
    strokes = 0; t0 = performance.now();
    run.med.present(pctx, true);
    drawOverlay();
}

function frame() {
    if (run && run.gen) {
        const t = performance.now();
        let done = false;
        while (performance.now() - t < 28) {
            if (run.gen.next().done) { done = true; break; }
            strokes++;
        }
        run.med.present(pctx);
        drawOverlay();
        if (done) run.gen = null;
        setStatus(`${done ? "done" : "drawing…"}  ${strokes} strokes · ${((performance.now() - t0) / 1000).toFixed(1)} s` +
            ` · surface ${run.buildMs.toFixed(0)} ms · ${run.med.W}×${run.med.H}px @ ${(run.med.ppm).toFixed(1)} px/mm`);
    }
    requestAnimationFrame(frame);
}

function drawOverlay(preview) {
    const { dpr } = size();
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (state.labels && run) {
        octx.font = "11px ui-monospace, Menlo, monospace";
        octx.textBaseline = "top";
        for (const l of run.labels) {
            const p = run.med.S.paperAt(l.x * dpr + 4, l.y * dpr + 6);
            octx.fillStyle = M.lum(p) > 120 ? "rgba(40,36,30,0.75)" : "rgba(240,236,228,0.8)";
            octx.fillText(l.text, l.x, l.y);
        }
    }
    if (preview && preview.length > 1) {
        octx.strokeStyle = "rgba(120,120,120,0.6)"; octx.lineWidth = 1;
        octx.beginPath(); octx.moveTo(...preview[0]);
        for (const p of preview) octx.lineTo(...p);
        octx.stroke();
    }
}

function setStatus(s) { status.textContent = s; }

// ---- drawing (scene "draw") ----------------------------------------------------------------

let live = null;
overlay.addEventListener("pointerdown", e => {
    if (!run || !run.scene.interactive) return;
    overlay.setPointerCapture(e.pointerId);
    live = { pts: [[e.offsetX, e.offsetY]], pr: [e.pressure || 0.5], pen: e.pointerType === "pen" };
});
overlay.addEventListener("pointermove", e => {
    if (!live) return;
    for (const ev of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) {
        live.pts.push([ev.offsetX, ev.offsetY]); live.pr.push(ev.pressure || 0.5);
    }
    drawOverlay(live.pts);
});
overlay.addEventListener("pointerup", () => {
    if (!live) return;
    const opts = { material: state.material };
    if (live.pen) { opts.pointPressure = live.pr.map(p => Math.min(1.2, p * 1.4)); opts.profile = "even"; }
    const s = { pts: live.pts, opts };
    drawn.push(s);
    run.med.stroke(s.pts, s.opts);
    run.med.present(pctx);
    live = null;
    drawOverlay();
});

// ---- panel ------------------------------------------------------------------------------

function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
        else if (k === "text") e.textContent = v;
        else if (v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids) if (k) e.append(k);
    return e;
}
function select(options, value, onChange, labels) {
    const s = el("select", { onchange: e => onChange(e.target.value) });
    for (const o of options) s.append(el("option", { value: o, text: labels ? labels(o) : o, selected: o === value }));
    return s;
}
function section(title, ...kids) { return el("section", {}, el("h3", { text: title }), ...kids); }

// one control per knob. def = {v, min, max, step, options?, color?, hint}
function knobRow(name, def, value, onChange) {
    let input, out;
    if (def.options) input = select(def.options, value, onChange);
    else if (def.color) input = el("input", { type: "color", value, oninput: e => onChange(e.target.value) });
    else {
        out = el("output", { text: fmt(value) });
        input = el("input", {
            type: "range", min: def.min, max: def.max, step: def.step, value,
            oninput: e => { out.textContent = fmt(+e.target.value); onChange(+e.target.value); },
        });
    }
    return el("label", { class: "knob", title: def.hint || "" }, el("span", { text: name }), input, out);
}
const fmt = v => (Math.abs(v) >= 10 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));

function buildPanel() {
    panel.innerHTML = "";
    const scene = M.SCENES[state.scene], surf = M.surfaces[state.surface], mat = M.materials[state.material];
    const sk = state.surfKnobs[state.surface] || {}, mk = state.matKnobs[state.material] || {};
    const set = (fn, delay = 150, rebuild = false) => { fn(); saveState(); if (rebuild) buildPanel(); restart(delay); };

    panel.append(section("Scene",
        select(Object.keys(M.SCENES), state.scene, v => set(() => { state.scene = v; }, 0, true), k => M.SCENES[k].label),
        el("p", { class: "note", text: scene.note }),
        scene.interactive ? el("div", { class: "row" },
            el("button", { text: "Clear drawing", onclick: () => { drawn.length = 0; restart(); } }),
            el("button", { text: "All → current material", onclick: () => { drawn.forEach(s => (s.opts.material = state.material)); restart(); } })) : null,
    ));

    const surfKnobs = el("div", { class: "knobs" });
    for (const [name, def] of Object.entries(surf.knobs))
        surfKnobs.append(knobRow(name, def, sk[name] ?? def.v, v => set(() => {
            (state.surfKnobs[state.surface] ||= {})[name] = v;
        }, 350)));
    panel.append(section("Surface",
        select(Object.keys(M.surfaces), state.surface, v => set(() => { state.surface = v; }, 0, true), k => M.surfaces[k].label),
        el("p", { class: "note", text: surf.note || "" }),
        surfKnobs,
        el("button", { text: "Reset surface knobs", onclick: () => set(() => { delete state.surfKnobs[state.surface]; }, 0, true) }),
    ));

    const matKnobs = el("div", { class: "knobs" });
    const colour = state.colors[state.material] ?? mat.color;
    matKnobs.append(knobRow("color", { color: true, hint: "pigment colour (default switches on dark paper)" }, colour,
        v => set(() => { state.colors[state.material] = v; })));
    for (const [name, def] of Object.entries(mat.knobs))
        matKnobs.append(knobRow(name, def, mk[name] ?? def.v, v => set(() => {
            (state.matKnobs[state.material] ||= {})[name] = v;
        })));
    panel.append(section("Material",
        select(Object.keys(M.materials), state.material, v => set(() => { state.material = v; }, 0, true), k => M.materials[k].label),
        el("p", { class: "note", text: mat.note || "" }),
        matKnobs,
        el("button", { text: "Reset material knobs", onclick: () => set(() => { delete state.matKnobs[state.material]; delete state.colors[state.material]; }, 0, true) }),
    ));

    const L = state.light, lightDefs = {
        paper: M.K(L.paper ?? 0.6, 0, 1, 0.01, "how strongly the paper itself shows (look only: materials still feel the full tooth)"),
        azimuth: M.K(L.azimuth, 0, 360, 1, "direction the light comes from (deg, 90 = top)"),
        elevation: M.K(L.elevation, 3, 90, 1, "height of the light: low = raking light, shows texture"),
        strength: M.K(L.strength, 0, 2, 0.01, "how much relief shading shows"),
        sheen: M.K(L.sheen, 0, 3, 0.01, "specular on glossy media (graphite, wax, oil)"),
    };
    const lightKnobs = el("div", { class: "knobs" });
    for (const [name, def] of Object.entries(lightDefs))
        lightKnobs.append(knobRow(name, def, L[name], v => {
            L[name] = v; saveState();
            if (run) { run.med.light = Object.assign({}, L); run.med.present(pctx, true); }
        }));
    panel.append(section("Paper & light", lightKnobs));

    panel.append(section("View",
        el("div", { class: "knobs" },
            knobRow("zoom", { options: ["2", "3", "4", "6", "8", "12", "16", "24"], hint: "screen px per mm" }, String(state.zoom),
                v => set(() => { state.zoom = +v; }, 0)),
            knobRow("seed", { v: state.seed, min: 1, max: 999, step: 1, hint: "surface + stroke randomness" }, state.seed,
                v => set(() => { state.seed = v; }, 300)),
        ),
        el("label", { class: "check" }, el("input", { type: "checkbox", checked: state.hidpi, onchange: e => set(() => { state.hidpi = e.target.checked; }, 0) }), " hi-dpi (slower)"),
        el("label", { class: "check" }, el("input", { type: "checkbox", checked: state.labels, onchange: e => { state.labels = e.target.checked; saveState(); drawOverlay(); } }), " labels"),
        el("div", { class: "row" },
            el("button", { text: "New seed", onclick: newSeed }),
            el("button", { text: "Redraw", onclick: () => restart() }),
            el("button", { text: "Save PNG", onclick: savePNG })),
        el("div", { class: "row" },
            el("button", { text: "Run tests", onclick: runTests }),
            el("button", { text: "Reset all", onclick: () => { state = structuredClone(DEFAULT_STATE); drawn.length = 0; saveState(); buildPanel(); restart(); } })),
        el("pre", { id: "tests" }),
    ));
}

function newSeed() { state.seed = 1 + Math.floor(Math.random() * 999); saveState(); buildPanel(); restart(); }

function savePNG() {
    const a = document.createElement("a");
    a.download = `medium-${state.scene}-${state.surface}-${state.material}-${state.seed}.png`;
    a.href = paper.toDataURL("image/png");
    a.click();
}

function runTests() {
    const out = document.getElementById("tests");
    out.textContent = "running…";
    setTimeout(() => {
        const r = M.runTests(), failed = r.filter(x => !x.pass);
        out.textContent = `${r.length - failed.length}/${r.length} passed\n` +
            (failed.length ? failed.map(f => "FAIL " + f.name + " — " + f.detail).join("\n") : "");
    }, 10);
}

window.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === "r") newSeed();
    if (e.key === "s") savePNG();
    if (e.key === "l") { state.labels = !state.labels; saveState(); buildPanel(); drawOverlay(); }
    const n = +e.key, names = Object.keys(M.SCENES);
    if (n >= 1 && n <= names.length) { state.scene = names[n - 1]; saveState(); buildPanel(); restart(); }
});
let resizeTimer = null;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => restart(), 250); });

buildPanel();
restart();
requestAnimationFrame(frame);

})(globalThis.MED);
