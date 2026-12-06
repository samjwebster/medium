// Headless render to PNG, no browser.
//   node examples/node-render.js [out.png]
const fs = require("fs");
const MED = require("../dist/medium.min.js");
const encodePNG = require("./png");

const out = process.argv[2] || "medium.png";
const med = new MED.Medium({ width: 1200, height: 600, ppm: 6, surface: "rough", seed: 1 });

const wave = (y, amp) => Array.from({ length: 80 }, (_, i) => [80 + i * 13, y + Math.sin(i * 0.12) * amp]);
med.stroke(wave(150, 40), { material: "watercolor", color: "#2f66b3" });
med.stroke(wave(300, 30), { material: "charcoal", size: 6 });
med.stroke(wave(450, 20), { material: "ink", size: 0.8 });

const rgba = new Uint8ClampedArray(med.W * med.H * 4);
med.renderInto(rgba, true);
fs.writeFileSync(out, encodePNG(rgba, med.W, med.H));
console.log(`wrote ${out} (${med.W}x${med.H})`);
