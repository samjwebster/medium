// Loads src/ into node's global scope, like <script> tags do, and returns MED.
// (Plain indirect eval rather than a vm context: vm globals make hot loops ~20x slower.)
const fs = require("fs");
const path = require("path");

const FILES = [
  "src/core/rng.js", "src/core/field.js", "src/core/surface.js", "src/core/stroke.js", "src/core/raster.js", "src/core/medium.js",
  "src/surfaces/papers.js", "src/surfaces/fabric.js",
  "src/materials/inks.js", "src/materials/dry.js", "src/materials/paint.js",
  "test/tests.js",
];

module.exports = function load() {
  const root = path.join(__dirname, "..");
  if (!globalThis.MED || !globalThis.MED.Medium)
    for (const f of FILES) (0, eval)(fs.readFileSync(path.join(root, f), "utf8") + "\n//# sourceURL=" + f);
  return globalThis.MED;
};
module.exports.FILES = FILES;
