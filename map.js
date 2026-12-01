/* ============================================================
   map.js — THE WORLD: five circuits + scenery.
   ------------------------------------------------------------
   A "world" is a single-loop road sampled to evenly-spaced
   points. Everything downstream (walls, kerbs, lap progress,
   walls) reads that one object, so a new map is just a new
   centreline.

   MAPS
     1. STADIUM  — the classic: two long straights, two big
                   sweepers (~3.6 km). Pit building + grandstand.
     2. OVAL     — shorter high-speed bowl, long straights.
     3. FIGURE-8 — a true self-crossing lemniscate (drive over
                   the other arm at the crossover).
     4. TWIST    — a winding three-lobe clover: constant S-turns.
     5. STUNT    — a tighter twisty loop with obstacles on the
                   road (slalom of tyre stacks) → brake & swerve.

   Physics: same decoupled contract as before (nearestOnRoad /
   keepOnRoad / hitsObstacles / lap progress all feed off the
   world object). Building a track differently needs zero changes
   in car.js — it just follows the road the renderer draws.
   ============================================================ */

const WORLD = {
  halfW: 6,         // 12 m wide road — every map
  laps: 1,          // one lap, then the checker = win
};

const FIXED_SEED = 20240925;   // every map is always the same

/* ----- tiny seeded RNG (used for roadside scenery only) ----- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ----------------------------------------------------------
   worldFromPath(raw, opts) — resample a closed centreline to
   evenly-spaced points, derive tangents/normals/edges, rotate
   so sample 0 is a good start/finish line (a straight bit,
   heading +x, or the requested point), return the world object.
   ---------------------------------------------------------- */
function worldFromPath(raw, opts) {
  opts = opts || {};
  const HW = (opts.halfW != null) ? opts.halfW : WORLD.halfW;   // per-map road width
  let rawLen = 0;
  for (let i = 1; i < raw.length; i++)
    rawLen += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y);

  const N = Math.min(720, Math.max(320, Math.round(rawLen / 4.8)));
  const ds = rawLen / N;

  const pts = [];
  let cum = 0, j = 0;
  for (let k = 0; k < N; k++) {
    const aim = k * ds;
    while (j < raw.length - 1 && cum + Math.hypot(raw[j + 1].x - raw[j].x, raw[j + 1].y - raw[j].y) < aim) {
      cum += Math.hypot(raw[j + 1].x - raw[j].x, raw[j + 1].y - raw[j].y);
      j++;
    }
    const seg = Math.hypot(raw[j + 1].x - raw[j].x, raw[j + 1].y - raw[j].y) || 1e-9;
    const u = (aim - cum) / seg;
    pts.push({ x: raw[j].x + (raw[j + 1].x - raw[j].x) * u, y: raw[j].y + (raw[j + 1].y - raw[j].y) * u });
  }

  const tang = [], norm = [], left = [], right = [];
  let loopLength = 0, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let k = 0; k < N; k++) {
    const ax = pts[k].x, ay = pts[k].y;
    const b = (k + 1) % N, c = (k - 1 + N) % N;
    let tx = pts[b].x - pts[c].x, ty = pts[b].y - pts[c].y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    loopLength += Math.hypot(pts[b].x - ax, pts[b].y - ay);
    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
    if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
    tang.push({ x: tx, y: ty });
    norm.push({ x: -ty, y: tx });
    left.push ({ x: ax - ty * HW, y: ay + tx * HW });
    right.push({ x: ax + ty * HW, y: ay - tx * HW });
  }

  // rotate so sample 0 sits on a straight, heading +x
  let idx0 = 0;
  if (opts.startAt) {
    let bd = Infinity;
    for (let i = 0; i < N; i++) {
      const d = (pts[i].x - opts.startAt.x) * (pts[i].x - opts.startAt.x)
              + (pts[i].y - opts.startAt.y) * (pts[i].y - opts.startAt.y);
      if (d < bd) { bd = d; idx0 = i; }
    }
  } else {
    let best = Infinity;
    for (let i = 0; i < N; i++) {
      if (tang[i].x > 0.2) {
        const ad = Math.abs(tang[i].y);
        if (ad < best) { best = ad; idx0 = i; }
      }
    }
  }
  const rot = (a) => a.slice(idx0).concat(a.slice(0, idx0));
  const rpts = rot(pts), rtang = rot(tang), rnorm = rot(norm);

  if (rtang[0].x < 0) {   // keep heading +x across the start line
    const rev = (a) => [a[0]].concat(a.slice(1).reverse());
    const rp = rev(rpts), rt = rev(rtang), rn = rev(rnorm);
    rpts.length = 0; rpts.push(...rp);
    rtang.length = 0; rtang.push(...rt);
    rnorm.length = 0; rnorm.push(...rn);
  }

  const world = {
    id: opts.id || "track", name: opts.name || "TRACK",
    pts: rpts, tang: rtang, norm: rnorm,
    left: rot(left), right: rot(right),
    N, loopLength, halfW: HW,
    size: Math.max(maxX - minX, maxY - minY),
    pitSpan: opts.pitSpan || 0,
    laps: opts.laps || 1,
  };

  const sIdx = N - 3;                 // ≈ 15 m before the line
  world.spawn = {
    x: world.pts[sIdx].x, y: world.pts[sIdx].y,
    heading: Math.atan2(world.tang[sIdx].y, world.tang[sIdx].x),
  };
  return world;
}

function addTree(items, x, y, r, roll) {
  items.push({ kind: "tree", x, y, r, shade: roll < 0.5 });
}

/* ----------------------------------------------------------
   THE FIVE MAPS — each build() returns a ready world object.
   ---------------------------------------------------------- */
const MAPS = [
  /* 1 · STADIUM — the original F1 loop (pit + grandstand) */
  {
    id: "stadium", name: "STADIUM", tag: "fast straights · big sweepers",
    build() {
      const STRAIGHT = 1200, CR = 190;
      const targetLen = 2 * STRAIGHT + 2 * Math.PI * CR;
      const raw = [], step = 2;
      for (let d = -STRAIGHT / 2; d <= STRAIGHT / 2; d += step) raw.push({ x: d, y: -CR });
      for (let t = -Math.PI / 2; t <= Math.PI / 2; t += step / CR) raw.push({ x: STRAIGHT / 2 + CR * Math.cos(t), y: CR * Math.sin(t) });
      for (let d = STRAIGHT / 2; d >= -STRAIGHT / 2; d -= step) raw.push({ x: d, y: CR });
      for (let t = Math.PI / 2; t >= -Math.PI / 2; t -= step / CR) raw.push({ x: -STRAIGHT / 2 - CR * Math.cos(t), y: CR * Math.sin(t) });

      const rawLen = raw.reduce((L, p, i) => L + (i ? Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) : 0), 0);
      const kS = targetLen / rawLen;
      for (let i = 0; i < raw.length; i++) { raw[i].x *= kS; raw[i].y *= kS; }

      const world = worldFromPath(raw, { id: "stadium", name: "STADIUM", startAt: { x: 0, y: -CR }, pitSpan: 56 });
      world.items = buildStadiumScenery(world, FIXED_SEED, { STRAIGHT, CR });
      return world;
    },
  },

  /* 2 · OVAL — shorter high-speed bowl */
  {
    id: "oval", name: "OVAL", tag: "short bowl · flat-out racing",
    build() {
      const S = 700, R = 140;
      const raw = [], step = 2;
      for (let d = -S / 2; d <= S / 2; d += step) raw.push({ x: d, y: -R });
      for (let t = -Math.PI / 2; t <= Math.PI / 2; t += step / R) raw.push({ x: S / 2 + R * Math.cos(t), y: R * Math.sin(t) });
      for (let d = S / 2; d >= -S / 2; d -= step) raw.push({ x: d, y: R });
      for (let t = Math.PI / 2; t >= -Math.PI / 2; t -= step / R) raw.push({ x: -S / 2 - R * Math.cos(t), y: R * Math.sin(t) });

      const world = worldFromPath(raw, { id: "oval", name: "OVAL", startAt: { x: 0, y: -R }, pitSpan: 40 });
      world.items = genericScenery(world, FIXED_SEED + 1);
      return world;
    },
  },

  /* 3 · FIGURE-8 — Bernoulli lemniscate: the road crosses itself */
  {
    id: "figure8", name: "FIGURE-8", tag: "self-crossing crossover",
    build() {
      const A = 280;
      const raw = [];
      for (let t = 0; t < Math.PI * 2 + 0.001; t += 0.012) {
        const den = 1 + Math.sin(t) * Math.sin(t);
        raw.push({ x: A * Math.cos(t) / den, y: A * Math.sin(t) * Math.cos(t) / den });
      }
      const world = worldFromPath(raw, { id: "figure8", name: "FIGURE-8", pitSpan: 0 });
      world.items = genericScenery(world, FIXED_SEED + 2);
      return world;
    },
  },

  /* 4 · TWIST — three-lobe clover, constant S-curves */
  {
    id: "twist", name: "TWIST", tag: "winding clover · apex after apex",
    build() {
      const R = 340, A = 80;
      const raw = [];
      for (let t = 0; t < Math.PI * 2 + 0.001; t += 0.01) {
        const r = R + A * Math.cos(3 * t);
        raw.push({ x: r * Math.cos(t), y: r * Math.sin(t) });
      }
      const world = worldFromPath(raw, { id: "twist", name: "TWIST", pitSpan: 0 });
      world.items = genericScenery(world, FIXED_SEED + 3);
      return world;
    },
  },

  /* 5 · STUNT — tight twisty loop with obstacles ON the road */
  {
    id: "stunt", name: "STUNT", tag: "obstacles · slalom · drift",
    build() {
      const R = 290, A = 62;
      const raw = [];
      for (let t = 0; t < Math.PI * 2 + 0.001; t += 0.01) {
        const r = R + A * Math.cos(3 * t);
        raw.push({ x: r * Math.cos(t), y: r * Math.sin(t) });
      }
      const world = worldFromPath(raw, { id: "stunt", name: "STUNT", pitSpan: 0 });
      world.items = genericScenery(world, FIXED_SEED + 4);

      // obstacles: alternating sides of the road so you must swerve
      world.obstacles = [];
      for (let q = 0; q < 6; q++) {
        const k = Math.floor(((q + 0.55) / 6) * world.N) % world.N;
        const side = q % 2 === 0 ? 1 : -1;
        const p = world.pts[k], n = world.norm[k];
        world.obstacles.push({
          x: p.x + n.x * side * 0.6,
          y: p.y + n.y * side * 0.6,
          r: 1.6 + (q % 3) * 0.35,
          kind: "tyres",
        });
        // a matching mirror one further round, so two shortcuts are blocked
        const k2 = (k + Math.floor(world.N / 2)) % world.N;
        const n2 = world.norm[k2], p2 = world.pts[k2];
        world.obstacles.push({
          x: p2.x + n2.x * -side * 0.6,
          y: p2.y + n2.y * -side * 0.6,
          r: 1.6 + ((q + 1) % 3) * 0.35,
          kind: "tyres",
        });
      }
      return world;
    },
  },

  /* 6 · AIRPORT — massive twin runways, an open apron infield, big
        jump ramps and parked planes. Built as the DRIFT arena: thick
        (44 m) runways, giant sweepers, tons of room to hang slides
        out. The two big ramps are here for the future air-time game —
        their wheels-up code drops onto this same world later. */
  {
    id: "airport", name: "AIRPORT", tag: "runways · ramps · drift arena",
    build() {
      const RUNWAY = 1400, CR = 200;         // two runways + 200 m sweepers
      const raw = [], step = 3;
      for (let d = -RUNWAY / 2; d <= RUNWAY / 2; d += step) raw.push({ x: d, y: -CR });
      for (let t = -Math.PI / 2; t <= Math.PI / 2; t += step / CR) raw.push({ x: RUNWAY / 2 + CR * Math.cos(t), y: CR * Math.sin(t) });
      for (let d = RUNWAY / 2; d >= -RUNWAY / 2; d -= step) raw.push({ x: d, y: CR });
      for (let t = Math.PI / 2; t >= -Math.PI / 2; t -= step / CR) raw.push({ x: -RUNWAY / 2 - CR * Math.cos(t), y: CR * Math.sin(t) });

      const world = worldFromPath(raw, { id: "airport", name: "AIRPORT", halfW: 22, startAt: { x: 0, y: -CR } });
      world.items = buildAirportScenery(world, FIXED_SEED + 5);
      return world;
    },
  },
];

const MAP_BY_ID = {};
for (const m of MAPS) MAP_BY_ID[m.id] = m;

/* ----------------------------------------------------------
   buildWorld() — legacy name for the standard STADIUM map
   (kept so old callers and tests still work unchanged)
   ---------------------------------------------------------- */
function buildWorld(id) {
  return (MAP_BY_ID[id] || MAP_BY_ID.stadium).build();
}

/* ----------------------------------------------------------
   buildStadiumScenery — original F1 dressing: pit building on
   the left of start/finish, grandstand opposite, trees.
   ---------------------------------------------------------- */
function buildStadiumScenery(R, seed, geo) {
  const rnd = mulberry32(seed);
  const items = [];
  const p0 = R.pts[0], t0 = R.tang[0], n0 = R.norm[0];
  const at = (s, lat) => ({
    x: p0.x + t0.x * s + n0.x * lat,
    y: p0.y + t0.y * s + n0.y * lat,
  });

  /* pit building: 280 m each way, 9 m deep, 9 m tall (pits LEFT) */
  const S = 280, L0 = R.halfW + 9, L1 = R.halfW + 30, PH = 9;
  items.push({ kind: "pit", c00: at(-S, L0), c10: at(S, L0), c11: at(S, L1), c01: at(-S, L1), h: PH, doors: 12 });

  /* grandstand opposite */
  const G = 200, G0 = R.halfW + 14, G1 = R.halfW + 42;
  items.push({ kind: "stand", f0: at(-G, -G0), f1: at(G, -G0), b0: at(-G, -G1), b1: at(G, -G1), z0: 2.5, z1: 13 });

  /* trees far out, both sides */
  for (let k = 0; k < R.N; k += 24) {
    const side = rnd() < 0.5 ? 1 : -1;
    const n = R.norm[k];
    const off = 55 + rnd() * 50;
    addTree(items, R.pts[k].x + n.x * side * off, R.pts[k].y + n.y * side * off, 3 + rnd() * 3, rnd());
  }
  for (let i = 0; i < 12; i++) {
    const x = -geo.STRAIGHT / 2 + rnd() * geo.STRAIGHT;
    const y = -geo.CR + 2 + rnd() * (2 * geo.CR - 24);
    let dmin = 1e9;
    for (let q = 0; q < R.N; q += 6) {
      const dx = R.pts[q].x - x, dy = R.pts[q].y - y;
      dmin = Math.min(dmin, dx * dx + dy * dy);
    }
    if (dmin < (R.halfW + 40) * (R.halfW + 40)) continue;
    for (let q = 0; q < 5; q++) addTree(items, x + (rnd() - 0.5) * 40, y + (rnd() - 0.5) * 40, 3 + rnd() * 3, rnd());
  }
  return items;
}

/* ----------------------------------------------------------
   genericScenery — trees + one grandstand at the start line,
   so every non-stadium map still has some dressing and the
   crowd/stand renderers find something.
   ---------------------------------------------------------- */
function genericScenery(R, seed) {
  const rnd = mulberry32(seed);
  const items = [];
  const p0 = R.pts[0], t0 = R.tang[0], n0 = R.norm[0];
  const at = (s, lat) => ({ x: p0.x + t0.x * s + n0.x * lat, y: p0.y + t0.y * s + n0.y * lat });

  const G = 150, G0 = R.halfW + 13, G1 = R.halfW + 38;
  items.push({ kind: "stand", f0: at(-G, -G0), f1: at(G, -G0), b0: at(-G, -G1), b1: at(G, -G1), z0: 2.5, z1: 12 });

  for (let k = 0; k < R.N; k += 26) {
    const side = rnd() < 0.5 ? 1 : -1;
    const n = R.norm[k];
    const off = 50 + rnd() * 45;
    addTree(items, R.pts[k].x + n.x * side * off, R.pts[k].y + n.y * side * off, 3 + rnd() * 3, rnd());
  }
  for (let i = 0; i < 8; i++) {
    const x = (rnd() - 0.5) * R.size * 0.8, y = (rnd() - 0.5) * R.size * 0.8;
    let dmin = 1e9;
    for (let q = 0; q < R.N; q += 6) {
      const dx = R.pts[q].x - x, dy = R.pts[q].y - y;
      dmin = Math.min(dmin, dx * dx + dy * dy);
    }
    if (dmin < (R.halfW + 40) * (R.halfW + 40)) continue;
    for (let q = 0; q < 4; q++) addTree(items, x + (rnd() - 0.5) * 36, y + (rnd() - 0.5) * 36, 3 + rnd() * 3, rnd());
  }
  return items;
}

/* ----------------------------------------------------------
   buildAirportScenery — AIRPORT dressing: terminal, control
   tower, hangars, parked planes, TWO big jump ramps (visual
   staging for the future air-time game), runway edge lights
   and a windsock.
   ---------------------------------------------------------- */
function buildAirportScenery(R, seed) {
  const rnd = mulberry32(seed);
  const items = [];
  const HW = R.halfW, CR = 200;
  const p0 = R.pts[0], t0 = R.tang[0], n0 = R.norm[0];   // start straight: y ≈ -CR, heading +x
  const at = (s, lat) => ({ x: p0.x + t0.x * s + n0.x * lat, y: p0.y + t0.y * s + n0.y * lat });

  // TERMINAL: long low building behind the start runway (outside the loop)
  const T = 150, L0 = -(HW + 14), L1 = -(HW + 34), TH = 10;
  items.push({
    kind: "terminal",
    c00: at(-T, L0), c10: at(T, L0), c11: at(T, L1), c01: at(-T, L1), h: TH,
  });

  // CONTROL TOWER beside the terminal, a windsock next to it
  const tw = at(T + 30, L1 - 14);
  items.push({ kind: "tower", x: tw.x, y: tw.y });
  const ws = at(T + 120, L1 - 8);
  items.push({ kind: "wind", x: ws.x, y: ws.y });

  // TWO HANGARS beyond the far runway (opposite straight, y ≈ +CR)
  const HY = CR + HW + 14;
  items.push({ kind: "hangar", x: -130, y: HY, yaw: 0, w: 46, d: 30, h: 12 });
  items.push({ kind: "hangar", x: 100, y: HY, yaw: 0, w: 46, d: 30, h: 12 });

  // PARKED PLANES on the apron infield (seeded row, safe inside the loop)
  const planes = [[-330, 120, 0.2], [-175, 135, 0.05], [-280, -70, -0.15], [250, 80, 0.35]];
  planes.forEach((pl) => {
    items.push({ kind: "plane", x: pl[0], y: pl[1], yaw: pl[2], s: 0.9 + rnd() * 0.25 });
  });

  // TWO BIG JUMP RAMPS on the infield apron — solid wedges. They are
  // drive-able-looking staging for the future air-time competition; the
  // height/wheels-off code will hook into these same world marks.
  items.push({ kind: "ramp", x: -360, y: 30, yaw: 0, L: 85, W: 42, h: 9 });
  items.push({ kind: "ramp", x: 90, y: -95, yaw: 0, L: 85, W: 42, h: 9 });

  // RUNWAY EDGE LIGHTS: amber posts along the two long straights
  for (let k = 0; k < R.N; k += 9) {
    if (Math.abs(R.tang[k].y) > 0.12) continue;         // straights only (heading ±x)
    const p = R.pts[k], n = R.norm[k];
    for (const side of [1, -1]) {
      items.push({ kind: "light", x: p.x + n.x * side * (HW + 1.0), y: p.y + n.y * side * (HW + 1.0) });
    }
  }

  return items;
}

/* ----------------------------------------------------------
   nearestOnRoad(px, py) → closest point on the loop
   returns { idx, side } (side = signed lateral offset, + = left)
   ---------------------------------------------------------- */
let W = null;   // set by game.js once a world is built

function nearestOnRoad(px, py) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < W.N; i++) {
    const dx = px - W.pts[i].x, dy = py - W.pts[i].y;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  const k = best;
  const side = (px - W.pts[k].x) * W.norm[k].x + (py - W.pts[k].y) * W.norm[k].y;
  return { idx: k, side };
}

/* ----------------------------------------------------------
   keepOnRoad(car) — the BARRIER sits on the white edge line.
   Same as before, works on whatever world W points at.
   ---------------------------------------------------------- */
function keepOnRoad(car) {
  car.wallRub = 0;
  const RW = W.halfW - CAR_R + 0.05;
  const info = nearestOnRoad(car.x, car.y);
  const nx = W.norm[info.idx].x, ny = W.norm[info.idx].y;
  const side = (car.x - W.pts[info.idx].x) * nx + (car.y - W.pts[info.idx].y) * ny;

  if (Math.abs(side) <= RW) return;

  const over = Math.abs(side) - RW;
  const outX = Math.sign(side) * nx, outY = Math.sign(side) * ny;
  car.wallNX = outX; car.wallNY = outY;
  const intoWall = car.vx * outX + car.vy * outY;
  if (intoWall > 0.5) {
    car.vx -= outX * intoWall * 1.35;
    car.vy -= outY * intoWall * 1.35;
    if (intoWall > 7 && car.wallCd <= 0) {
      car.vx *= 0.7; car.vy *= 0.7;
      car.wallCd = 0.6;
      car.wallRub = 2;
    } else {
      car.vx *= 0.985; car.vy *= 0.985;
      car.wallRub = 1;
    }
  }
  car.x -= outX * over;
  car.y -= outY * over;
}

/* ----------------------------------------------------------
   hitsObstacles(car) — STUNT map's road furniture (tyre stacks).
   Circle push-out + deadened bounce, reports wallRub like a wall
   so sparks/sound/shake reuse the same pipeline.
   ---------------------------------------------------------- */
function hitsObstacles(car) {
  if (!W.obstacles) return;
  for (const o of W.obstacles) {
    const dx = car.x - o.x, dy = car.y - o.y;
    const rr = o.r + CAR_R + 0.05;
    const d = Math.hypot(dx, dy);
    if (d >= rr || d < 1e-6) continue;
    const nx = dx / d, ny = dy / d;
    car.x = o.x + nx * rr;
    car.y = o.y + ny * rr;
    const into = car.vx * nx + car.vy * ny;
    if (into <= 0.3) continue;
    car.vx -= nx * into * 1.6;
    car.vy -= ny * into * 1.6;
    if (into > 5 && car.wallCd <= 0) {
      car.vx *= 0.75; car.vy *= 0.75;
      car.wallCd = 0.5;
      car.wallRub = 2;
    } else {
      car.vx *= 0.99; car.vy *= 0.99;
      car.wallRub = 1;
    }
    car.wallNX = nx; car.wallNY = ny;
  }
}