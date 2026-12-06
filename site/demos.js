// Demos for the medium site. Each demo is a p5 instance-mode sketch (several canvases on one page)
// driving MED.Medium directly; the snippets on the page show the p5 adapter in global mode.
(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const PAL = ["#1f3a5f", "#3d7dd8", "#c93f2b", "#e2a33c", "#29a19c", "#7a4fa3"];
  const MATS = Object.keys(MED.materials);
  const SURFS = Object.keys(MED.surfaces);

  // ---- helpers -------------------------------------------------------------------------

  function options(sel, names, registry, value) {
    sel.innerHTML = names.map(n => `<option value="${n}">${registry[n].label}</option>`).join("");
    sel.value = value;
  }

  // p5 instance in a container; loops only while on screen; density capped at 2
  function sketch(id, w, h, fn) {
    return new p5(p => {
      fn(p);
      const setup = p.setup;
      p.setup = () => {
        p.pixelDensity(Math.min(2, p.displayDensity()));
        p.createCanvas(w, h);
        setup && setup();
        new IntersectionObserver(([e]) => (e.isIntersecting ? p.loop() : p.noLoop())).observe(p.canvas);
      };
    }, $(id));
  }

  // a Medium covering a p5 canvas. mm = css px per mm
  function makeMed(p, o) {
    const d = p.pixelDensity();
    return new MED.Medium({
      width: p.width * d, height: p.height * d, scale: d, ppm: o.mm * d,
      seed: o.seed ?? 7, surface: o.surface, material: o.material, light: o.light,
    });
  }

  // run a generator for up to `ms` per frame; returns null once finished
  function step(gen, ms = 24) {
    if (!gen) return null;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) if (gen.next().done) return null;
    return gen;
  }

  // absolutely positioned labels over a sketch: [[text, leftPct, topPct], ...]
  function labels(id, list) {
    const host = $(id);
    host.querySelectorAll(".lbl").forEach(e => e.remove());
    for (const [text, x, y] of list) {
      const e = document.createElement("span");
      e.className = "lbl";
      e.textContent = text;
      e.style.left = x + "%";
      e.style.top = y + "%";
      host.appendChild(e);
    }
  }

  const debounce = (fn, ms = 120) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };

  // ---- shapes ------------------------------------------------------------------------------

  function sCurve(x0, x1, y, amp, periods = 1.5, n = 50) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI * 2 * periods) * amp]);
    }
    return pts;
  }

  function spiral(cx, cy, r0, r1, turns, n = 60) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = t * turns * Math.PI * 2, r = r0 + (r1 - r0) * t;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8]);
    }
    return pts;
  }

  function circleRing(cx, cy, rf, n = 120) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = rf(a);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return pts;
  }

  // grids cap big tools so they stay inside their cell
  const specSize = name => Math.min(6, MED.materials[name].knobs.size.v);

  // a material specimen inside a cell: an S-curve, a loop and a few hatches
  function specimen(x, y, w, h, matName, mm) {
    const sizePx = specSize(matName) * mm;
    const out = [];
    out.push(sCurve(x + 16, x + w - 16, y + h * 0.3, h * 0.1));
    out.push(spiral(x + w * 0.2, y + h * 0.66, 6, Math.min(h * 0.22, 26), 1.6));
    const gap = Math.max(8, sizePx * 1.3), n = Math.max(2, Math.min(6, Math.floor((w * 0.5) / gap)));
    for (let i = 0; i < n; i++) {
      const hx = x + w * 0.42 + i * gap;
      out.push([[hx, y + h * 0.86], [hx + h * 0.2, y + h * 0.5]]);
    }
    return out;
  }

  // ===========================================================================================
  // Drawing pad
  // ===========================================================================================
  sketch("pad", 1000, 420, p => {
    const MM = 4;
    const ui = { mat: $("pad-mat"), surf: $("pad-surf"), size: $("pad-size"), swatches: $("pad-swatches") };
    const SWATCHES = [null, "#151417", "#1f3a5f", "#3d7dd8", "#c93f2b", "#e2a33c", "#29a19c", "#f2efe6"];
    let med, history = [], live = null, color = null;

    options(ui.mat, MATS, MED.materials, "ink");
    options(ui.surf, SURFS, MED.surfaces, "coldPress");
    ui.size.value = MED.materials.ink.knobs.size.v;

    ui.swatches.innerHTML = SWATCHES.map((c, i) =>
      `<button class="sw${i ? "" : " auto on"}" data-i="${i}" title="${c || "material default"}" style="${c ? `background:${c}` : ""}">${c ? "" : "auto"}</button>`).join("");
    ui.swatches.onclick = e => {
      const b = e.target.closest("button");
      if (!b) return;
      color = SWATCHES[+b.dataset.i];
      ui.swatches.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    };
    ui.mat.onchange = () => { ui.size.value = MED.materials[ui.mat.value].knobs.size.v; };
    ui.surf.onchange = () => rebuild();
    $("pad-clear").onclick = () => { history = []; med.reset(); med.present(p.drawingContext, true); };

    // starting strokes, one per material family
    function intro() {
      const W = p.width;
      return [
        { pts: sCurve(60, W * 0.42, 150, 40, 1), opts: { material: "watercolor", size: 9 } },
        { pts: sCurve(W * 0.5, W - 60, 120, 30, 1.2), opts: { material: "paint", color: "#c93f2b" } },
        { pts: sCurve(80, W * 0.45, 300, 28, 2), opts: { material: "charcoal" } },
        { pts: spiral(W * 0.62, 290, 8, 70, 2.5), opts: { material: "ink" } },
        ...Array.from({ length: 9 }, (_, i) => ({ pts: [[W * 0.78 + i * 12, 360], [W * 0.78 + i * 12 + 50, 230]], opts: { material: "pencil" } })),
      ];
    }

    function rebuild() {
      med = makeMed(p, { mm: MM, surface: ui.surf.value });
      for (const s of history) med.stroke(s.pts, s.opts);
      med.present(p.drawingContext, true);
    }

    // Smoothing for raw mouse input. Mouse samples sit on whole pixels ~1px apart, so the
    // stair-steps are only a vertex or two each and Chaikin alone just rounds tiny corners.
    // So: first simplify (Ramer–Douglas–Peucker drops every vertex within `eps` px of the
    // line through its neighbours, collapsing the steps into long segments), then Chaikin.
    // Per-point values (pen pressure) follow the same operations so they stay aligned.
    const simplify = (pts, vals, eps) => {
      if (pts.length < 3) return { pts, vals };
      const keep = new Uint8Array(pts.length);
      keep[0] = keep[pts.length - 1] = 1;
      const stack = [[0, pts.length - 1]];
      while (stack.length) {
        const [i0, i1] = stack.pop(), [ax, ay] = pts[i0], [bx, by] = pts[i1];
        const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
        let worst = -1, wi = -1;
        for (let i = i0 + 1; i < i1; i++) {
          const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
          if (d > worst) { worst = d; wi = i; }
        }
        if (worst > eps) { keep[wi] = 1; stack.push([i0, wi], [wi, i1]); }
      }
      const P = [], V = [];
      keep.forEach((k, i) => { if (k) { P.push(pts[i]); V.push(vals[i]); } });
      return { pts: P, vals: V };
    };
    const chaikin = (pts, vals, passes = 1) => {
      const mix = (a, b, t) => a + (b - a) * t;
      for (let n = 0; n < passes && pts.length >= 3; n++) {
        const P = [pts[0]], V = [vals[0]];   // ends kept
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          P.push([mix(a[0], b[0], 0.25), mix(a[1], b[1], 0.25)], [mix(a[0], b[0], 0.75), mix(a[1], b[1], 0.75)]);
          V.push(mix(vals[i], vals[i + 1], 0.25), mix(vals[i], vals[i + 1], 0.75));
        }
        P.push(pts[pts.length - 1]); V.push(vals[vals.length - 1]);
        pts = P; vals = V;
      }
      return { pts, vals };
    };
    const smoothPath = (pts, vals) => {
      const s = simplify(pts, vals, 4);
      return chaikin(s.pts, s.vals, 3);
    };
    const toLocal = e => [e.offsetX * (p.width / p.canvas.clientWidth), e.offsetY * (p.height / p.canvas.clientHeight)];

    p.setup = () => {
      history = intro();
      rebuild();
      const cv = p.canvas;
      cv.style.touchAction = "none";
      cv.addEventListener("pointerdown", e => {
        cv.setPointerCapture(e.pointerId);
        live = { pts: [toLocal(e)], pr: [e.pressure || 0.5], pen: e.pointerType === "pen" };
      });
      cv.addEventListener("pointermove", e => {
        if (!live) return;
        const ctx = p.drawingContext;
        ctx.strokeStyle = "rgba(60,60,60,0.5)"; ctx.lineWidth = 1;
        for (const ev of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) {
          const q = toLocal(ev), last = live.pts[live.pts.length - 1];
          if (q[0] === last[0] && q[1] === last[1]) continue; // repeated samples would weaken the smoothing
          ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
          live.pts.push(q); live.pr.push(ev.pressure || 0.5);
        }
      });
      const end = () => {
        if (!live) return;
        // simplify, then 3 Chaikin passes: a smooth curve from the stair-stepped mouse path
        const smooth = smoothPath(live.pts, live.pr);
        const opts = { material: ui.mat.value, size: +ui.size.value };
        if (color) opts.color = color;
        if (live.pen) { opts.pointPressure = smooth.vals.map(v => Math.min(1.2, v * 1.4)); opts.profile = "even"; }
        history.push({ pts: smooth.pts, opts });
        med.stroke(smooth.pts, opts);
        // also repaint where the preview line was drawn
        const d = p.pixelDensity(), xs = live.pts.map(q => q[0] * d), ys = live.pts.map(q => q[1] * d);
        med.markDirty(Math.max(0, Math.min(...xs) - 4), Math.max(0, Math.min(...ys) - 4), Math.min(med.W, Math.max(...xs) + 4), Math.min(med.H, Math.max(...ys) + 4));
        med.present(p.drawingContext);
        live = null;
      };
      cv.addEventListener("pointerup", end);
      cv.addEventListener("pointercancel", end);
    };
    p.draw = () => { };
  });

  // ===========================================================================================
  // Materials grid: one Medium, 9 cells
  // ===========================================================================================
  sketch("mats", 960, 480, p => {
    const MM = 4, CW = 320, CH = 160, sel = $("mats-surf");
    let med, gen;
    options(sel, SURFS, MED.surfaces, "coldPress");
    sel.onchange = () => restart();

    function* run() {
      for (const [i, name] of MATS.entries()) {
        const x = (i % 3) * CW, y = Math.floor(i / 3) * CH;
        for (const pts of specimen(x, y, CW, CH, name, MM)) {
          med.stroke(pts, { material: name, size: specSize(name) });
          yield;
        }
        $("mats-status").textContent = `rendering ${i + 1}/${MATS.length}`;
      }
      $("mats-status").textContent = "";
    }

    function restart() {
      med = makeMed(p, { mm: MM, surface: sel.value, seed: 3 });
      med.present(p.drawingContext, true);
      gen = run();
    }

    p.setup = () => {
      labels("mats", MATS.map((n, i) => [`${MED.materials[n].label} · "${n}"`, (i % 3) * 33.333 + 1, Math.floor(i / 3) * 33.333 + 1.5]));
      restart();
    };
    p.draw = () => {
      if (!gen) return;
      gen = step(gen);
      med.present(p.drawingContext);
    };
  });

  // ===========================================================================================
  // Surfaces grid: one Medium with 12 surface regions
  // ===========================================================================================
  sketch("surfs", 960, 480, p => {
    const MM = 4, CW = 240, CH = 160, sel = $("surfs-mat");
    let med, gen;
    options(sel, MATS, MED.materials, "chalk");
    sel.onchange = () => restart();
    const cell = i => ({ x: (i % 4) * CW, y: Math.floor(i / 4) * CH });

    function* run() {
      for (const [i] of SURFS.entries()) {
        const { x, y } = cell(i);
        for (const pts of specimen(x, y, CW, CH, sel.value, MM)) {
          med.stroke(pts, { material: sel.value, size: specSize(sel.value) });
          yield;
        }
        $("surfs-status").textContent = `rendering ${i + 1}/${SURFS.length}`;
      }
      $("surfs-status").textContent = "";
    }

    function restart() {
      $("surfs-status").textContent = "building surfaces…";
      setTimeout(() => {
        med = makeMed(p, {
          mm: MM, seed: 5,
          surface: SURFS.map((s, i) => Object.assign({ surface: s, w: CW, h: CH }, cell(i))),
        });
        med.present(p.drawingContext, true);
        gen = run();
      }, 20);
    }

    p.setup = () => {
      labels("surfs", SURFS.map((n, i) => [`"${n}"`, (i % 4) * 25 + 1, Math.floor(i / 4) * 33.333 + 1.5]));
      restart();
    };
    p.draw = () => {
      if (!gen) return;
      gen = step(gen);
      med.present(p.drawingContext);
    };
  });

  // ===========================================================================================
  // Pressure profiles
  // ===========================================================================================
  sketch("prof", 480, 360, p => {
    const MM = 3, PROFILES = Object.keys(MED.profiles);
    const ui = { mat: $("prof-mat"), pressure: $("prof-pressure"), wobble: $("prof-wobble") };
    let med, gen;
    options(ui.mat, MATS, MED.materials, "charcoal");
    for (const el of Object.values(ui)) el.oninput = debounce(() => restart());

    function* run() {
      const mat = MED.materials[ui.mat.value];
      const size = Math.min(10, Math.max(1.6, mat.knobs.size.v));
      for (const [i, prof] of PROFILES.entries()) {
        const y = 38 + i * 56;
        med.stroke(sCurve(110, 455, y, 6, 1), {
          material: mat.name, profile: prof, size, pressureWidth: 0.7, pressure: +ui.pressure.value, wobble: +ui.wobble.value, seed: i,
        });
        yield;
      }
    }

    function restart() {
      med = makeMed(p, { mm: MM, surface: "hotPress", seed: 11 });
      med.present(p.drawingContext, true);
      gen = run();
    }

    p.setup = () => {
      labels("prof", PROFILES.map((n, i) => [`"${n}"`, 1.5, ((38 + i * 56) / 360) * 100 - 3]));
      restart();
    };
    p.draw = () => {
      if (!gen) return;
      gen = step(gen);
      med.present(p.drawingContext);
    };
  });

  // ===========================================================================================
  // Region fills
  // ===========================================================================================
  sketch("fills", 960, 340, p => {
    const MM = 4, ui = { mat: $("fills-mat"), angle: $("fills-angle") };
    const FILLABLE = ["watercolor", "marker", "chalk", "paint", "crayon", "charcoal", "pencil", "ink"];
    let med;
    options(ui.mat, FILLABLE, MED.materials, "watercolor");
    ui.mat.onchange = () => render();
    ui.angle.oninput = debounce(() => render());

    function shapes() {
      const cy = 170;
      const rect = (cx, s, a) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) =>
        [cx + (u * Math.cos(a) - v * Math.sin(a)) * s, cy + (u * Math.sin(a) + v * Math.cos(a)) * s]);
      return [
        [circleRing(120, cy, a => 95 * (1 + 0.15 * Math.sin(3 * a) + 0.07 * Math.sin(7 * a + 1)))],
        [circleRing(360, cy, a => (Math.round((a / (Math.PI * 2)) * 14) % 2 ? 52 : 108), 14)],
        [circleRing(600, cy, () => 100), circleRing(600, cy, () => 46)],
        [rect(840, 88, 0.3), circleRing(815, 150, () => 32)],
      ];
    }

    function render() {
      med = med || makeMed(p, { mm: MM, surface: "coldPress", seed: 2 });
      med.reset();
      const angle = (+ui.angle.value * Math.PI) / 180;
      shapes().forEach((rings, i) => med.fill(rings, { material: ui.mat.value, color: PAL[i], angle, seed: i }));
      med.present(p.drawingContext, true);
    }

    p.setup = render;
    p.draw = () => { };
  });

  // ===========================================================================================
  // Light
  // ===========================================================================================
  sketch("light", 480, 360, p => {
    const ui = { az: $("light-az"), el: $("light-el"), paper: $("light-paper"), sheen: $("light-sheen") };
    let med, queued = false;

    p.setup = () => {
      med = makeMed(p, { mm: 4, surface: "canvas", seed: 4 });
      const cols = ["#c93f2b", "#e2a33c", "#1f3a5f", "#29a19c"];
      for (let i = 0; i < 4; i++) med.stroke(sCurve(40, 300, 60 + i * 52, 14, 1), { material: "paint", color: cols[i], seed: i });
      for (let i = 0; i < 14; i++) med.stroke([[320 + i * 9, 300], [360 + i * 9, 40]], { material: "pencil", size: 1.2, pressure: 0.9 });
      med.stroke(sCurve(40, 300, 290, 18, 2), { material: "crayon", size: 5 });
      med.present(p.drawingContext, true);
      for (const el of Object.values(ui)) el.oninput = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          Object.assign(med.light, { azimuth: +ui.az.value, elevation: +ui.el.value, paper: +ui.paper.value, sheen: +ui.sheen.value });
          med.present(p.drawingContext, true);
        });
      };
    };
    p.draw = () => { };
  });

  // ===========================================================================================
  // Custom material: runs the snippet shown on the page
  // ===========================================================================================
  new Function("MED", $("custom-src").textContent)(MED);

  sketch("custom", 480, 360, p => {
    const ui = { cell: $("custom-cell"), surf: $("custom-surf") };
    let med;
    options(ui.surf, SURFS, MED.surfaces, "hotPress");
    ui.surf.onchange = () => { med = null; render(); };
    ui.cell.oninput = debounce(() => render());

    function render() {
      med = med || makeMed(p, { mm: 4, surface: ui.surf.value, seed: 9 });
      med.reset();
      for (let i = 0; i < 4; i++) med.stroke(sCurve(40, 440, 60 + i * 80, 22, 1 + i * 0.25), { material: "halftone", cell: +ui.cell.value, size: 7 + i * 2, seed: i });
      med.present(p.drawingContext, true);
    }
    p.setup = render;
    p.draw = () => { };
  });

  // ===========================================================================================
  // API tables, generated from the registry
  // ===========================================================================================
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const range = k => (k.options ? k.options.map(o => `"${o}"`).join(" ") : k.color ? "colour" : `${k.min} – ${k.max}`);
  const base = MED.MATERIAL_KNOBS(), surfBase = MED.SURFACE_KNOBS();

  $("api-base").innerHTML = `<tr><th>knob</th><th>range</th><th></th></tr>` +
    Object.entries(base).map(([n, k]) => `<tr><td><code>${n}</code></td><td>${esc(range(k))}</td><td>${esc(k.hint)}</td></tr>`).join("");

  const knobList = (knobs, skip) => Object.entries(knobs).filter(([n]) => !(n in skip))
    .map(([n, k]) => `<code title="${esc(k.hint || "")} (${esc(range(k))}, default ${esc(k.v)})">${n}</code>`).join(" ");

  $("api-mats").innerHTML = `<tr><th>name</th><th></th><th>own knobs</th></tr>` +
    MATS.filter(n => n !== "halftone").map(n => {
      const m = MED.materials[n];
      return `<tr><td><code>"${n}"</code></td><td>${esc(m.label)}</td><td>${knobList(m.knobs, base)}</td></tr>`;
    }).join("");

  $("api-surfs").innerHTML = `<tr><th>name</th><th></th><th>own knobs</th></tr>` +
    SURFS.map(n => {
      const s = MED.surfaces[n];
      return `<tr><td><code>"${n}"</code></td><td>${esc(s.label)}</td><td>${knobList(s.knobs, surfBase) || '<span class="dim">–</span>'}</td></tr>`;
    }).join("");

  // ===========================================================================================
  // code highlighting
  // ===========================================================================================
  const KW = /\b(const|let|new|return|for|of|in|if|else|function|true|false|null|class)\b/;
  const TOKENS = new RegExp(String.raw`(\/\/.*$|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\x60[^\x60]*\x60)|${KW.source}|\b(\d+(?:\.\d+)?)\b`, "gm");
  for (const code of document.querySelectorAll("pre > code")) {
    const src = code.textContent;
    let out = "", last = 0, m;
    TOKENS.lastIndex = 0;
    while ((m = TOKENS.exec(src))) {
      const cls = m[1] ? "c" : m[2] ? "s" : m[3] ? "k" : "n";
      out += esc(src.slice(last, m.index)).replace(/&quot;/g, '"') + `<span class="${cls}">${esc(m[0]).replace(/&quot;/g, '"')}</span>`;
      last = m.index + m[0].length;
    }
    code.innerHTML = out + esc(src.slice(last)).replace(/&quot;/g, '"');
  }
})();
