# medium

Drawing materials simulated per pixel: ink, ballpoint, marker, pencil, charcoal, chalk, crayon,
watercolour and brush paint, on twelve papers and boards. Any material works on any surface.
Plain JavaScript, no dependencies, with a small adapter for p5.

Demos and API: [GitHub Pages](https://samjwebster.github.io/medium/)

Created by Sam Webster · [samjwebster.com](https://samjwebster.com) · [github.com/samjwebster](https://github.com/samjwebster) · [instagram.com/tntwntythr](https://instagram.com/tntwntythr)

## Use with p5

```html
<script src="p5.min.js"></script>
<script src="dist/medium.min.js"></script>
<script src="dist/medium.p5.min.js"></script>
```

```js
function setup() {
  createCanvas(800, 500);
  noLoop();
}

function draw() {
  mediumBegin({ surface: "coldPress", material: "pencil", seed: 7 });  // instead of background()
  for (let i = 0; i < 60; i++) {
    let x = random(width), y = random(height);
    const pts = [];
    for (let k = 0; k < 50; k++) {
      pts.push([x, y]);
      const a = noise(x * 0.004, y * 0.004) * TWO_PI * 2;
      x += cos(a) * 4;
      y += sin(a) * 4;
    }
    mediumDraw(pts);   // or mediumDraw(pts, col, halfWidthPx, { material: "chalk", ...knobs })
  }
  mediumFinish();
}
```

The medium renders the paper as well, so it owns the canvas. Sizes are in mm; by default the shorter
side of the canvas is 200 mm (`mediumBegin({ mm })` sets px per mm). Rendering is CPU-side and per pixel,
so it suits still images and slow-building sketches rather than 60 fps animation.

## Without p5

```js
const med = new MED.Medium({ width, height, ppm: 4, surface: "kraft", seed: 1 });
med.stroke(pts, { material: "chalk", color: "#fff", size: 5 });
med.fill(rings, { material: "watercolor", angle: 0.5 });
med.present(canvas.getContext("2d"));          // browser
med.renderInto(rgbaBuffer, true);              // or Node: see examples/node-render.js
```

## Files

| | |
|---|---|
| `dist/medium.min.js` | core + surfaces + materials, minified (43 KB); defines `MED` (and `module.exports` in Node) |
| `dist/medium.js` | same, unminified |
| `dist/medium.p5.min.js` | p5 adapter: `mediumBegin`, `mediumDraw`, `mediumFinish`, `mediumKnobs` |
| `src/core/` | randomness and fields, surface model, stroke geometry, rasterizer, `Medium` + lighting |
| `src/surfaces/`, `src/materials/` | the built-in surfaces and materials |
| `examples/p5-basic/` | flow lines in p5, with material / surface / seed controls |
| `examples/node-render.js` | headless render to PNG |
| `playground/` | the explorer: scenes, all knobs, drawing, tests |
| `demos/` | generative pieces, one material each, with the seeded kit they share |

## How it works

A stroke goes through: **hand** (resample, wander, pressure profile) → **stroke field** (every nearby pixel
gets distance to edge `d`, arc length `s`, across-position `v`, pressure `pr`, direction, radius) →
**material** (decides how much pigment lands per pixel, given the surface's `tooth`, `absorb`, `grip`, ...) →
**light** (relief from paper and deposited paint is shaded at the end, so changing the light never redraws strokes).

New materials and surfaces register with `MED.defineMaterial` / `MED.defineSurface`; see the site for an example.

## Build and test

```
npm install
npm run build    # src/ -> dist/
npm test         # 33 tests against src/, then against the minified bundle
```
