// p5 host for one demo piece: view.html?work=reef&seed=123
// Fills its window (the demos page shows it in an iframe); a resize re-runs the same seed. The demos page drives it with
// postMessage: { cmd: "save" } | { cmd: "seed", seed }; it reports { seed, running } back.
const PARAMS = new URLSearchParams(location.search);
const workName = PARAMS.get("work") || Object.keys(MED.works)[0];
let seed = PARAMS.has("seed") ? +PARAMS.get("seed") : Math.floor(Math.random() * 1e6);
let run = null, done = false;

function setup() {
  pixelDensity(Math.min(2, displayDensity()));
  createCanvas(windowWidth, windowHeight);   // the piece fills its frame
  run = MED.startWork(workName, { W: width, H: height, scale: pixelDensity(), seed });
}

function draw() {
  if (!run || done) return;
  const t = performance.now();
  while (performance.now() - t < 30) if (run.gen.next().done) { done = true; break; }
  run.med.present(drawingContext);
}

window.addEventListener("message", e => {
  const m = e.data || {};
  if (m.cmd === "save") saveCanvas(`${workName}_${seed}`, "png");
  if (m.cmd === "seed") location.search = `?work=${workName}&seed=${m.seed}`;
});
setInterval(() => {
  if (window.parent !== window) window.parent.postMessage({ demo: workName, seed, running: !done }, "*");
}, 400);

let resizeTimer = null;
function windowResized() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { location.search = `?work=${workName}&seed=${seed}`; }, 400);
}
