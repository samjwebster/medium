// Builds dist/ from src/.   npm run build
//   dist/medium.js         core + surfaces + materials, one file (defines globalThis.MED)
//   dist/medium.min.js     same, minified
//   dist/medium.p5.js      optional p5 adapter: mediumBegin / mediumDraw / mediumFinish
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

// order matters: later files extend MED
const FILES = [
  "core/rng.js", "core/field.js", "core/surface.js", "core/stroke.js", "core/raster.js", "core/medium.js",
  "surfaces/papers.js", "surfaces/fabric.js",
  "materials/inks.js", "materials/dry.js", "materials/paint.js",
];

const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");
const write = (f, s) => { fs.writeFileSync(path.join(__dirname, f), s); console.log(`${f.padEnd(22)} ${(s.length / 1024).toFixed(1)} KB`); };
const version = require("./package.json").version;
const banner = `/* medium v${version} | simulated drawing materials on simulated surfaces */\n`;
const footer = `\n;if (typeof module !== "undefined" && module.exports) module.exports = globalThis.MED;\n`;
const min = src => esbuild.transformSync(src, { minify: true, target: "es2020", legalComments: "none" }).code;

const bundle = FILES.map(f => `// ---- ${f}\n${read("src/" + f)}`).join("\n;\n") + footer;
const adapter = read("src/adapters/p5.js");

fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });
write("dist/medium.js", banner + bundle);
write("dist/medium.min.js", banner + min(bundle));
write("dist/medium.p5.js", adapter);
write("dist/medium.p5.min.js", min(adapter));
