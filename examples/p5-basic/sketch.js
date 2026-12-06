// Flow lines drawn with medium from a p5 sketch.
// The page's controls set `material`, `surface` and `seed`, then call redraw().
let material = "pencil", surface = "coldPress", seed = 7;

function setup() {
  createCanvas(800, 540).parent("stage");
  noLoop();
}

function draw() {
  randomSeed(seed);
  noiseSeed(seed);

  // a 200 mm wide sheet: sizes in mediumDraw opts are in mm
  mediumBegin({ surface, material, seed, mm: width / 200 });

  for (let i = 0; i < 90; i++) {
    let x = random(width), y = random(height);
    const pts = [];
    for (let k = 0; k < 60; k++) {
      pts.push([x, y]);
      const a = noise(x * 0.004, y * 0.004) * TWO_PI * 2;
      x += cos(a) * 4;
      y += sin(a) * 4;
    }
    mediumDraw(pts); // null colour / size = the material's defaults
  }

  mediumFinish();
}

function keyPressed() {
  if (key === "s") saveCanvas(`medium-${material}-${surface}-${seed}`, "png");
}
