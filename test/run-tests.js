// Headless test runner.
//   node test/run-tests.js          tests the files in src/
//   node test/run-tests.js --dist   tests dist/medium.min.js (via require)
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const dist = process.argv.includes("--dist");

const MED = dist ? require(path.join(root, "dist/medium.min.js")) : require("./load")();
if (dist) (0, eval)(fs.readFileSync(path.join(__dirname, "tests.js"), "utf8"));

let failed = 0;
const results = MED.runTests();
for (const r of results) {
  if (!r.pass) failed++;
  if (!r.pass || !dist) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
}
console.log(`${dist ? "[dist] " : ""}${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
