/* ============================================================
   renderer.js — REAL 3D CIRCUIT RENDERER (Three.js / WebGL)
   ------------------------------------------------------------
   The website that inspired this (Shopify's Horizon Drive) runs
   2D track data under 3D visual models — we do exactly that:
   car.js / map.js / game.js are UNTOUCHED 2D physics, and this
   file only turns the world into GPU meshes.

   World (x, y) + height h  →  three (x, h, -y), so a heading of
   0 still drives down +x and the pits stay on the left.

   Same outside contract as before: resize / render / setTheme,
   plus status() for diagnostics. If WebGL is missing entirely,
   the game still boots (HUD + timers run) with a stub renderer.
   ============================================================ */

const Renderer = (() => {
  const canvas = document.getElementById("game");
  let renderer3 = null, scene = null, camera = null;

  const VIEW = {
    back: 13.5,    // camera sits this far behind the car
    height: 6.2,   // …and this high above the track
    lookAhead: 11, // lens aims this far up the road
    lookUp: 1.2,
    fovDeg: 68,
  };

  /* ----------------------------------------------------------
     WORLD THEMES — sky, light and every material colour.
     T key cycles day → sunset → night ("worlds beyond").
     ---------------------------------------------------------- */
  const THEMES = {
    day: {
      sky: 0xa9c9e8, fogNear: 150, fogFar: 1500,
      hemiSky: 0xbfd8ff, hemiGround: 0x3f7a34, hemiInt: 0.95,
      sun: 0xfff2dd, sunInt: 0.95,
      grass: 0x3f7a34, asphalt: 0x0d0d12,
      kerbR: 0xc8352b, kerbW: 0xe8e8e8,
      wall: 0xb9b3a8, pitwall: 0xdcdcdc,
      edge: 0xe8c33c, dash: 0xf2d23c, checkD: 0x16161c, checkW: 0xf5f5f5,
      rail: 0x6e6860, pit: 0x9aa0a8, pitEnd: 0x7d838c, roof: 0x3a3f46,
      fascia: 0x2e3238, glass: 0xb7cddc, canopy: 0xcfd4da,
      stand: 0x8b8f96, step: 0x5c6067, post: 0x22252b,
      leafA: 0x2d5a27, leafB: 0x3f7a33, trunk: 0x4a3521,
      cloud: 0xffffff,
      concrA: 0xc8ccd2, concrB: 0x8f959d, hudBg: 0x101016, hudFill: 0xffb02c,
    },
    sunset: {
      sky: 0xf0a05c, fogNear: 130, fogFar: 1300,
      hemiSky: 0xffc890, hemiGround: 0x4a6b2a, hemiInt: 0.85,
      sun: 0xffb060, sunInt: 1.0,
      grass: 0x4a6b2a, asphalt: 0x101014,
      kerbR: 0xb83026, kerbW: 0xd9d4c6,
      wall: 0xa3967f, pitwall: 0xcfc0a8,
      edge: 0xe8c33c, dash: 0xf2d23c, checkD: 0x14141a, checkW: 0xf5efe0,
      rail: 0x6b5a48, pit: 0x9d8d78, pitEnd: 0x7f7263, roof: 0x322e29,
      fascia: 0x221e1a, glass: 0xd9ac7f, canopy: 0xd9c2a4,
      stand: 0x907f6e, step: 0x5c5347, post: 0x1e1a16,
      leafA: 0x2c5522, leafB: 0x44702a, trunk: 0x3d2c1c,
      cloud: 0xffe0c0,
      concrA: 0xb6bbbf, concrB: 0x80858c, hudBg: 0x151014, hudFill: 0xffaa22,
    },
    night: {
      sky: 0x0b1026, fogNear: 100, fogFar: 1100,
      hemiSky: 0x2a3a66, hemiGround: 0x1e4026, hemiInt: 0.7,
      sun: 0x8fa8ff, sunInt: 0.45,
      grass: 0x1e4026, asphalt: 0x08080c,
      kerbR: 0x8e2a22, kerbW: 0xb5b5b5,
      wall: 0x6b655a, pitwall: 0x858585,
      edge: 0xc2a12c, dash: 0xc2a12c, checkD: 0x0d0d12, checkW: 0xd4d4d4,
      rail: 0x47443c, pit: 0x545962, pitEnd: 0x41454c, roof: 0x22252b,
      fascia: 0x121418, glass: 0x2f4358, canopy: 0x666c74,
      stand: 0x484c54, step: 0x313439, post: 0x0e1013,
      leafA: 0x1b4222, leafB: 0x29592b, trunk: 0x241a10,
      cloud: 0x8a93b8,
      concrA: 0x565b63, concrB: 0x3c4149, hudBg: 0x16161e, hudFill: 0x3f7bd8,
    },
  };
  let themeName = "day";

  /* material registry — setTheme repaints these, nothing else */
  const MATS = {};
  let hemi = null, sun = null;

  function mat(key, opts) {
    // shared + cached: every mesh with the same key repaints together
    if (!MATS[key]) {
      MATS[key] = new THREE.MeshLambertMaterial(Object.assign({ color: THEMES.day[key] }, opts || {}));
    }
    return MATS[key];
  }

  function setTheme(name) {
    if (!THEMES[name]) return;
    themeName = name;
    if (!scene) return;
    const T = THEMES[name];
    scene.background.set(T.sky);
    scene.fog.near = T.fogNear;
    scene.fog.far = T.fogFar;
    hemi.color.set(T.hemiSky);
    hemi.groundColor.set(T.hemiGround);
    hemi.intensity = T.hemiInt;
    sun.color.set(T.sun);
    sun.intensity = T.sunInt;
    for (const k of Object.keys(MATS)) {
      if (T[k] !== undefined) MATS[k].color.set(T[k]);
    }
    // kerb / dash / checker soup repaints from its colour keys
    const c = new THREE.Color();
    for (const s of SOUPS) {
      const attr = s.geom.getAttribute("color");
      s.cks.forEach((ck, qi) => {
        c.set(T[ck]);
        for (let vi = 0; vi < 6; vi++) {
          const o = (qi * 6 + vi) * 3;
          attr.array[o] = c.r; attr.array[o + 1] = c.g; attr.array[o + 2] = c.b;
        }
      });
      attr.needsUpdate = true;
    }
  }

  const SOUPS = [];

  /* ----------------------------------------------------------
     TRACK GEOMETRY — ribbons extruded from the 2D centreline
     ---------------------------------------------------------- */
  const KERB_W = 1.3, WALL_D = 2.2, WALL_H = 1.1;

  // world lateral point: sample k, side ±1 (norm+ = left), dist out
  function latPt(k, side, dist) {
    return {
      x: world.pts[k].x + world.norm[k].x * side * dist,
      y: world.pts[k].y + world.norm[k].y * side * dist,
    };
  }

  // flat ground strip between two lateral offsets (indexed, DoubleSide)
  function stripMesh(offA, offB, y, material) {
    const N = world.N;
    const pos = new Float32Array(N * 2 * 3);
    for (let i = 0; i < N; i++) {
      const p = world.pts[i], n = world.norm[i];
      const ax = p.x + n.x * offA, ay = p.y + n.y * offA;
      const bx = p.x + n.x * offB, by = p.y + n.y * offB;
      pos[i * 6] = ax; pos[i * 6 + 1] = y; pos[i * 6 + 2] = -ay;
      pos[i * 6 + 3] = bx; pos[i * 6 + 4] = y; pos[i * 6 + 5] = -by;
    }
    const idx = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idx.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }

  // crisp vertex-coloured quads (kerbs, dashes, checker): one mesh.
  // quad = { …, y, ck } where ck is a THEMES colour key (repaintable).
  function quadSoupMesh(quads) {
    const pos = new Float32Array(quads.length * 6 * 3);
    const col = new Float32Array(quads.length * 6 * 3);
    const c = new THREE.Color();
    quads.forEach((q, qi) => {
      c.set(THEMES[themeName][q.ck]);
      const vs = [[q.ax, q.ay], [q.bx, q.by], [q.cx, q.cy],
                  [q.ax, q.ay], [q.cx, q.cy], [q.dx, q.dy]];
      vs.forEach((v, vi) => {
        const o = (qi * 6 + vi) * 3;
        pos[o] = v[0]; pos[o + 1] = q.y; pos[o + 2] = -v[1];
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const nrm = new Float32Array(quads.length * 6 * 3);
    for (let i = 0; i < nrm.length; i += 3) { nrm[i] = 0; nrm[i + 1] = 1; nrm[i + 2] = 0; }
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    SOUPS.push({ geom: g, cks: quads.map((q) => q.ck) });
    return m;
  }

  // vertical wall ribbon at a lateral offset (skips a sample range)
  function wallMesh(side, dist, h, skipTest, matKey) {
    const N = world.N;
    const ids = [];
    for (let i = 0; i < N; i++) if (!skipTest(i)) ids.push(i);
    const pos = new Float32Array(ids.length * 2 * 3);
    ids.forEach((i, k) => {
      const p = latPt(i, side, dist);
      pos[k * 6] = p.x; pos[k * 6 + 1] = 0; pos[k * 6 + 2] = -p.y;
      pos[k * 6 + 3] = p.x; pos[k * 6 + 4] = h; pos[k * 6 + 5] = -p.y;
    });
    const idx = [];
    for (let k = 0; k < ids.length - 1; k++) {
      idx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat(matKey || "wall", { side: THREE.DoubleSide }));
  }

  /* small box helper: centre (x, y-world, z-h) + size + yaw */
  function box(w, h, d, colorKey, flatColor) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      flatColor !== undefined
        ? new THREE.MeshLambertMaterial({ color: flatColor })
        : mat(colorKey)
    );
    return m;
  }
  function place(mesh, wx, wy, h, yaw) {
    mesh.position.set(wx, h, -wy);
    mesh.rotation.y = yaw || 0;
    scene.add(mesh);
    return mesh;
  }
  function yawOf(t) { return Math.atan2(t.y, t.x); }
  function lerp2(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

  /* ----------------------------------------------------------
     THE F1 CAR — boxes in McLaren white/red, wheels that really
     roll (rotation.z) and fronts that really steer (parent yaw)
     ---------------------------------------------------------- */
  let palBody = 0xeef0f2, palTrim = 0xd42a2a;
  const DARK = 0x101014, TYRE = 0x0b0b0d;

  function buildF1(ghost) {
    const g = new THREE.Group();
    const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); g.add(mesh); return mesh; };
    const lam = (c) => {
      const m = new THREE.MeshLambertMaterial({ color: c });
      if (ghost) { m.transparent = true; m.opacity = 0.45; }
      return m;
    };
    const B = (w, h, d, c) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(c));

    add(B(4.2, 0.12, 1.9, DARK), 0, 0.18, 0);                    // floor
    add(B(1.6, 0.28, 0.5, palBody), 1.6, 0.45, 0);                // nose
    add(B(0.5, 0.1, 0.2, palTrim), 1.6, 0.62, 0);                 // nose stripe
    add(B(0.5, 0.08, 2.0, palBody), 2.3, 0.15, 0);                // front wing
    add(B(0.5, 0.3, 0.06, DARK), 2.3, 0.25, -1.0);               // endplates
    add(B(0.5, 0.3, 0.06, DARK), 2.3, 0.25, 1.0);
    add(B(1.8, 0.5, 0.55, palBody), -0.2, 0.5, -0.7);             // sidepods
    add(B(1.8, 0.5, 0.55, palBody), -0.2, 0.5, 0.7);
    add(B(1.8, 0.08, 0.55, palTrim), -0.2, 0.78, -0.7);           // red trim
    add(B(1.8, 0.08, 0.55, palTrim), -0.2, 0.78, 0.7);
    add(B(1.6, 0.5, 0.5, palBody), -0.9, 0.85, 0);                // engine cover
    add(B(1.6, 0.12, 0.52, palTrim), -0.9, 1.12, 0);              // red spine
    add(B(0.7, 0.5, 0.45, palBody), -0.9, 1.25, 0);               // airbox
    add(B(0.3, 0.25, 0.3, 0x0c0d10), -1.2, 1.28, 0);             // intake
    add(B(0.7, 0.15, 0.5, 0x101116), -0.3, 0.78, 0);             // cockpit
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), lam(0xf2f3f5));
    add(helmet, -0.3, 0.95, 0);                                 // helmet
    add(B(0.5, 0.08, 2.0, DARK), -2.0, 1.0, 0);                  // rear wing main
    add(B(0.4, 0.06, 2.0, DARK), -2.0, 1.25, 0);                 // flap
    add(B(0.6, 0.55, 0.06, palBody), -2.0, 1.0, -1.0);            // endplates
    add(B(0.6, 0.55, 0.06, palBody), -2.0, 1.0, 1.0);
    add(B(0.6, 0.1, 0.07, palTrim), -2.0, 1.1, -1.0);             // red stripes
    add(B(0.6, 0.1, 0.07, palTrim), -2.0, 1.1, 1.0);
    const rain = add(B(0.1, 0.12, 0.24, palTrim), -2.28, 1.0, 0); // rain light
    // suspension arms
    const armM = lam(0x1a1b1f);
    [[0.9, -0.62], [0.9, 0.62], [-0.6, -0.72], [-0.6, 0.72]].forEach((a) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.5), armM);
      add(arm, a[0], 0.42, a[1]);
    });
    // wheels: axle across (z), roll = rotation.z, steer = parent yaw
    const wheels = {};
    const mkWheel = (r, wdt, x, y, z, steerable) => {
      const geo = new THREE.CylinderGeometry(r, r, wdt, 20);
      geo.rotateX(Math.PI / 2);   // axle → lateral (z)
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const tyre = new THREE.Mesh(geo, lam(TYRE));
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, wdt + 0.02, 12), lam(0x3c3f45));
      hub.geometry.rotateX(Math.PI / 2);
      pivot.add(tyre); pivot.add(hub);
      g.add(pivot);
      return { pivot, tyre, hub, r, steerable };
    };
    wheels.rr = mkWheel(0.33, 0.4, -1.4, 0.33, -0.95, false);
    wheels.rl = mkWheel(0.33, 0.4, -1.4, 0.33, 0.95, false);
    wheels.fr = mkWheel(0.30, 0.35, 1.5, 0.30, -0.85, true);
    wheels.fl = mkWheel(0.30, 0.35, 1.5, 0.30, 0.85, true);

    if (!ghost) {   // soft blob shadow (cheap, no shadow maps)
      const sh = new THREE.Mesh(
        new THREE.CircleGeometry(2.4, 20),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.scale.set(1.25, 0.62, 1);
      sh.position.y = 0.02;
      g.add(sh);
    }
    return { group: g, wheels, rain };
  }

  let car = null, ghostCar = null, driftBar = null, builtId = null;

  /* ----------------------------------------------------------
     TEAR-DOWN — drop the whole scene so a different map can be
     rendered (map picker swaps the backdrop between races).
     Geometries are disposed; shared MATS materials are kept.
     ---------------------------------------------------------- */
  function teardownScene() {
    if (!scene) return;
    scene.traverse((o) => {
      if (o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
      const ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of ms) {
        let shared = false;
        for (const k in MATS) if (MATS[k] === m) { shared = true; break; }
        if (!shared) { try { m.dispose(); } catch (e) {} }
      }
    });
    while (scene.children.length) scene.remove(scene.children[0]);
    SOUPS.length = 0;
    pGeo = null; lampMat = null; flagGeo = null; flagBase = null;
    car = null; ghostCar = null; driftBar = null; builtId = null;
  }

  /* ----------------------------------------------------------
     SCENE BUILD — runs once per map. When the map id changes
     (pick a different backdrop), the old scene is torn down and
     rebuilt from scratch.
     ---------------------------------------------------------- */
  function buildScene() {
    if (scene) teardownScene();
    scene = new THREE.Scene();
    const T = THEMES[themeName];
    scene.background = new THREE.Color(T.sky);
    scene.fog = new THREE.Fog(T.sky, T.fogNear, T.fogFar);

    camera = new THREE.PerspectiveCamera(VIEW.fovDeg, 1, 0.5, 4000);

    hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiInt);
    scene.add(hemi);
    sun = new THREE.DirectionalLight(T.sun, T.sunInt);
    sun.position.set(300, 420, 180);
    scene.add(sun);

    const HW = world.halfW, N = world.N;

    // grass disc (airport is a big open field)
    const grass = new THREE.Mesh(new THREE.CircleGeometry(Math.max(1600, world.size * 1.7), 48), mat("grass"));
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.05;
    scene.add(grass);

    // asphalt
    const asph = stripMesh(-HW, HW, 0, mat("asphalt"));
    asph.material.polygonOffset = true;
    asph.material.polygonOffsetFactor = 1;
    scene.add(asph);

    // kerbs + dashes + checker: one vertex-coloured soup
    const quads = [];
    const isAir = world.id === "airport";
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      // solid edge strips: white left, red right (GP style), the road
      // between them stays clean black asphalt with yellow markings.
      // AIRPORT runways use white shoulders on BOTH sides like a real
      // runway, and the centre dash becomes a long white runway bar.
      const iL0 = latPt(i, -1, HW), iL1 = latPt(j, -1, HW);
      const oL0 = latPt(i, -1, HW + KERB_W), oL1 = latPt(j, -1, HW + KERB_W);
      const iR0 = latPt(i, 1, HW), iR1 = latPt(j, 1, HW);
      const oR0 = latPt(i, 1, HW + KERB_W), oR1 = latPt(j, 1, HW + KERB_W);
      quads.push({ ax: oL0.x, ay: oL0.y, bx: oL1.x, by: oL1.y, cx: iL1.x, cy: iL1.y, dx: iL0.x, dy: iL0.y, y: 0.005, ck: "kerbW" });
      quads.push({ ax: oR0.x, ay: oR0.y, bx: oR1.x, by: oR1.y, cx: iR1.x, cy: iR1.y, dx: iR0.x, dy: iR0.y, y: 0.005, ck: isAir ? "kerbW" : "kerbR" });
      if (i % 2 === 0) {   // centre dash: 2.5 m of yellow (7.5 m runway bar)
        const p = world.pts[i], t = world.tang[i], n = world.norm[i];
        const dashLen = isAir ? 7 : 2.5;
        const dashWid = isAir ? 0.5 : 0.25;
        quads.push({
          ax: p.x - n.x * dashWid, ay: p.y - n.y * dashWid,
          bx: p.x + t.x * dashLen - n.x * dashWid, by: p.y + t.y * dashLen - n.y * dashWid,
          cx: p.x + t.x * dashLen + n.x * dashWid, cy: p.y + t.y * dashLen + n.y * dashWid,
          dx: p.x + n.x * dashWid, dy: p.y + n.y * dashWid,
          y: 0.02, ck: isAir ? "kerbW" : "dash",
        });
      }
    }
    // checker strip at the line (1 m squares, 2 × 12)
    {
      const p0 = world.pts[0], n0 = world.norm[0], t0 = world.tang[0];
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 12; c++) {
          const L0 = -HW + c, L1 = -HW + c + 1, S0 = -2 + r, S1 = -2 + r + 1;
          quads.push({
            ax: p0.x + t0.x * S0 + n0.x * L0, ay: p0.y + t0.y * S0 + n0.y * L0,
            bx: p0.x + t0.x * S0 + n0.x * L1, by: p0.y + t0.y * S0 + n0.y * L1,
            cx: p0.x + t0.x * S1 + n0.x * L1, cy: p0.y + t0.y * S1 + n0.y * L1,
            dx: p0.x + t0.x * S1 + n0.x * L0, dy: p0.y + t0.y * S1 + n0.y * L0,
            y: 0.025, ck: (r + c) % 2 ? "checkD" : "checkW",
          });
        }
      }
    }
    scene.add(quadSoupMesh(quads));

    // yellow edge lines (thin strips on the asphalt edge)
    scene.add(stripMesh(HW - 0.45, HW - 0.05, 0.02, mat("edge")));
    scene.add(stripMesh(-HW + 0.05, -HW + 0.45, 0.02, mat("edge")));

    // walls: right all round, left with a pit-straight gap + pit wall
    const inPit = (i) => (i < world.pitSpan) || (i > N - world.pitSpan);
    scene.add(wallMesh(-1, HW + WALL_D, WALL_H, () => false, "wall"));
    scene.add(wallMesh(1, HW + WALL_D, WALL_H, inPit, "wall"));
    scene.add(wallMesh(1, HW + 1.6, 1.0, (i) => !inPit(i), "pitwall"));

    buildPitStraight();
    buildStand();
    buildGantry();
    buildFences();
    buildTrees();
    buildClouds();
    buildParticles();
    buildMarshals();
    buildCrowd();
    buildBoards();
    buildStacks();
    buildAirport();

    car = buildF1(false);
    scene.add(car.group);
    ghostCar = buildF1(true);
    ghostCar.group.visible = false;
    scene.add(ghostCar.group);

    // drift level bar rides above the player car
    driftBar = buildDriftBar();
    scene.add(driftBar.grp);

    setTheme(themeName);
    builtId = world.id;
    status.meshes = scene.children.length;
  }

  /* ----- pit straight furniture (frame at the start line) ----- */
  function buildPitStraight() {
    const pit = world.items.find((it) => it.kind === "pit");
    if (!pit) return;
    const t0 = world.tang[0], yaw = yawOf(t0);
    const cx = (pit.c00.x + pit.c11.x) / 2, cy = (pit.c00.y + pit.c11.y) / 2;
    const len = Math.hypot(pit.c10.x - pit.c00.x, pit.c10.y - pit.c00.y);
    const dep = Math.hypot(pit.c01.x - pit.c00.x, pit.c01.y - pit.c00.y);
    place(box(len, pit.h, dep, "pit"), cx, cy, pit.h / 2, yaw);
    place(box(len, 0.4, dep, "roof"), cx, cy, pit.h + 0.2, yaw);
    // canopy slab toward the track + fascia
    const f0 = lerp2(pit.c00, pit.c01, -4.5 / 21), f1 = lerp2(pit.c10, pit.c11, -4.5 / 21);
    const k0 = lerp2(pit.c00, pit.c01, 0.5 / 21), k1 = lerp2(pit.c10, pit.c11, 0.5 / 21);
    const cmx = (f0.x + f1.x + k0.x + k1.x) / 4, cmy = (f0.y + f1.y + k0.y + k1.y) / 4;
    place(box(len, 0.35, 5.2, "canopy"), cmx, cmy, 8.9, yaw);
    // garage doors + banners along the front
    const banners = [0x1c4f9c, 0xc8352b, 0xe8e8e8, 0x1a7a3c];
    for (let d = 0; d < pit.doors; d++) {
      const a = lerp2(pit.c00, pit.c10, (d + 0.03) / pit.doors);
      const b = lerp2(pit.c00, pit.c10, (d + 0.97) / pit.doors);
      const dw = Math.hypot(b.x - a.x, b.y - a.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      place(box(dw, 5.0, 0.3, null, 0x24262c), mx, my, 2.9, yaw);
      // banner above the door (front face): offset toward track
      const n0 = world.norm[0];
      const ba = lerp2(pit.c00, pit.c10, d / pit.doors);
      const bb = lerp2(pit.c00, pit.c10, (d + 1) / pit.doors);
      const bw = Math.hypot(bb.x - ba.x, bb.y - ba.y);
      place(box(bw, 1.4, 0.3, null, banners[d % 4]),
        (ba.x + bb.x) / 2 - n0.x * 0.1, (ba.y + bb.y) / 2 - n0.y * 0.1, 6.4, yaw);
    }
    // glass band above the banners
    const n0b = world.norm[0];
    place(box(len, 1.4, 0.3, "glass"),
      cx - n0b.x * (dep / 2 - 0.1), cy - n0b.y * (dep / 2 - 0.1), 8.1, yaw);
  }

  function buildStand() {
    const st = world.items.find((it) => it.kind === "stand");
    if (!st) return;
    const t0 = world.tang[0], yaw = yawOf(t0);
    const rampLen = Math.hypot(st.f1.x - st.f0.x, st.f1.y - st.f0.y);
    // bleacher steps rising to the back (5 slabs, stadium style)
    const c0 = { x: (st.f0.x + st.f1.x) / 2, y: (st.f0.y + st.f1.y) / 2 };
    const c1 = { x: (st.b0.x + st.b1.x) / 2, y: (st.b0.y + st.b1.y) / 2 };
    for (let s = 0; s < 5; s++) {
      const t = (s + 0.5) / 5;
      const pz = st.z0 + (st.z1 - st.z0) * t;
      place(box(rampLen, 1.6, 6.6, "stand"),
        c0.x + (c1.x - c0.x) * t, c0.y + (c1.y - c0.y) * t, pz - 0.55, yaw);
    }
    // roof slab on posts
    const rF = lerp2(st.f0, st.b0, -0.08), rB = lerp2(st.f0, st.b0, 1.08);
    const rcx = (rF.x + rB.x) / 2 + (st.f1.x - st.f0.x) / 2;
    const rcy = (rF.y + rB.y) / 2 + (st.f1.y - st.f0.y) / 2;
    const rlen = rampLen * 1.1;
    place(box(rlen, 0.5, 34, "fascia"), rcx, rcy, 15.7, yaw);
    for (const t of [0.05, 0.35, 0.65, 0.95]) {
      const b = lerp2(st.f0, st.f1, t);
      place(box(0.5, 15.2, 0.5, "post"), b.x, b.y, 7.6, 0);
    }
  }

  function buildGantry() {
    const p0 = world.pts[0], n0 = world.norm[0];
    const HW = world.halfW, D = HW + 1.8, ZH = 6.2;
    for (const s of [-D, D]) {
      const post = box(0.6, ZH, 0.6, "post");
      post.position.set(p0.x + n0.x * s, ZH / 2, -(p0.y + n0.y * s));
      scene.add(post);
    }
    for (let b = 0; b < 8; b++) {
      const l0 = -D + (2 * D * b) / 8, l1 = -D + (2 * D * (b + 1)) / 8;
      const seg = box(0.5, 1.6, (l1 - l0), null, b % 2 ? 0xe8e8e8 : 0x16161c);
      seg.position.set(p0.x, ZH + 0.8, -(p0.y + n0.y * ((l0 + l1) / 2)));
      seg.rotation.y = yawOf(world.tang[0]);
      scene.add(seg);
    }
    // start lights: red on the grid, green at GO, dark after
    lampMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    for (let li = 0; li < 5; li++) {
      const l = (li - 2) * 1.6;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lampMat);
      lamp.position.set(p0.x + n0.x * l, ZH - 0.6, -(p0.y + n0.y * l));
      scene.add(lamp);
    }
  }

  function buildFences() {
    const N = world.N, HW = world.halfW;
    const S = world.pitSpan + 4;
    const postGeo = new THREE.BoxGeometry(0.25, 3.1, 0.25);
    const postMat = mat("roof");
    const posts = [];
    const meshMat = new THREE.MeshBasicMaterial({
      color: 0xd2d2d2, transparent: true, opacity: 0.22, side: THREE.DoubleSide,
    });
    for (let k = -S; k < S; k += 4) {
      const a = (((k % N) + N) % N), b = (a + 4) % N;
      const A = latPt(a, -1, HW + WALL_D), B = latPt(b, -1, HW + WALL_D);
      posts.push([A.x, -A.y]);
      const g = new THREE.BufferGeometry();
      const v = new Float32Array([
        A.x, WALL_H, -A.y, B.x, WALL_H, -B.y, B.x, 4.2, -B.y,
        A.x, WALL_H, -A.y, B.x, 4.2, -B.y, A.x, 4.2, -A.y,
      ]);
      g.setAttribute("position", new THREE.BufferAttribute(v, 3));
      g.computeVertexNormals();
      scene.add(new THREE.Mesh(g, meshMat));
    }
    const inst = new THREE.InstancedMesh(postGeo, postMat, posts.length);
    const m4 = new THREE.Matrix4();
    posts.forEach((p, i) => {
      m4.makeTranslation(p[0], WALL_H + 1.55, p[1]);
      inst.setMatrixAt(i, m4);
    });
    inst.instanceMatrix.needsUpdate = true;
    scene.add(inst);
  }

  function buildTrees() {
    const list = world.items.filter((it) => it.kind === "tree");
    if (!list.length) return;
    const trunkG = new THREE.CylinderGeometry(0.25, 0.35, 2.5, 6);
    const canG = new THREE.IcosahedronGeometry(1, 0);
    const trunks = new THREE.InstancedMesh(trunkG, mat("trunk"), list.length);
    const cans = new THREE.InstancedMesh(canG, mat("leafA"), list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
    list.forEach((t, i) => {
      pv.set(t.x, 1.25, -t.y); sc.set(1, 1, 1); q.identity();
      m4.compose(pv, q, sc);
      trunks.setMatrixAt(i, m4);
      const r = t.r * 1.1;
      pv.set(t.x, 2.5 + r, -t.y); sc.set(r, r * 1.15, r);
      m4.compose(pv, q, sc);
      cans.setMatrixAt(i, m4);
    });
    trunks.instanceMatrix.needsUpdate = true;
    cans.instanceMatrix.needsUpdate = true;
    scene.add(trunks);
    scene.add(cans);
  }

  function buildClouds() {
    const cm = new THREE.MeshBasicMaterial({ color: THEMES.day.cloud });
    MATS.cloud = cm;
    const geo = new THREE.SphereGeometry(1, 10, 8);
    const seeds = [[-260, 150, 420, 46], [80, 190, 520, 60], [420, 140, 380, 40],
                   [-80, 170, -480, 52], [300, 200, -420, 64], [-420, 160, -260, 38]];
    for (const s of seeds) {
      const m = new THREE.Mesh(geo, cm);
      m.position.set(s[0], s[1], s[2]);
      m.scale.set(s[3], s[3] * 0.22, s[3] * 0.6);
      scene.add(m);
    }
  }

  /* ----------------------------------------------------------
     SPARKS + TYRE SMOKE — one additive Points cloud, ring buffer
     ---------------------------------------------------------- */
  const PMAX = 240;
  let pGeo = null;
  const pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX);
  let pHead = 0, shake = 0;
  let lampMat = null, flagGeo = null, flagBase = null;

  function buildParticles() {
    const pos = new Float32Array(PMAX * 3), col = new Float32Array(PMAX * 3);
    for (let i = 0; i < PMAX; i++) { pos[i * 3 + 1] = -100; pLife[i] = 0; }
    pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({
      size: 0.5, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    pts.frustumCulled = false;
    scene.add(pts);
  }

  function emit(wx, wy, h, vx, vy, vz, life, r, g, b) {
    const i = pHead; pHead = (pHead + 1) % PMAX;
    const pa = pGeo.getAttribute("position").array;
    const ca = pGeo.getAttribute("color").array;
    pa[i * 3] = wx; pa[i * 3 + 1] = h; pa[i * 3 + 2] = -wy;
    pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
    pLife[i] = life;
    ca[i * 3] = r; ca[i * 3 + 1] = g; ca[i * 3 + 2] = b;
  }

  function addSpark(wx, wy) {
    if (!pGeo) return;
    for (let k = 0; k < 6; k++) {
      emit(wx, wy, 0.5 + Math.random() * 0.5,
        (Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7,
        0.4 + Math.random() * 0.3, 1.0, 0.72, 0.2);
    }
  }

  function addPuff(wx, wy) {
    if (!pGeo) return;
    for (let k = 0; k < 4; k++) {
      emit(wx, wy, 0.4 + Math.random() * 0.4,
        (Math.random() - 0.5) * 2.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 2.5,
        0.8 + Math.random() * 0.4, 0.72, 0.72, 0.75);
    }
  }

  function addShake(v) { shake = Math.max(shake, v); }

  function stepParticles(dt) {
    if (!pGeo) return;
    const pa = pGeo.getAttribute("position").array;
    for (let i = 0; i < PMAX; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      if (pLife[i] <= 0) { pa[i * 3 + 1] = -100; continue; }
      pVel[i * 3 + 1] -= 9 * dt;
      pa[i * 3] += pVel[i * 3] * dt;
      pa[i * 3 + 1] += pVel[i * 3 + 1] * dt;
      pa[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      if (pa[i * 3 + 1] < 0.03) { pa[i * 3 + 1] = 0.03; pVel[i * 3 + 1] = 0; }
    }
    pGeo.getAttribute("position").needsUpdate = true;
    pGeo.getAttribute("color").needsUpdate = true;
  }

  /* ----------------------------------------------------------
     MARSHALS — orange figures on the pit wall, one waving a
     yellow flag (plane vertices ripple in render()).
     ---------------------------------------------------------- */
  function buildMarshals() {
    const p0 = world.pts[0], t0 = world.tang[0], n0 = world.norm[0];
    const bodyM = new THREE.MeshLambertMaterial({ color: 0xe8641c });
    const headM = new THREE.MeshLambertMaterial({ color: 0xd9a066 });
    [140, 170, 200].forEach((s, si) => {
      const bx = p0.x + t0.x * s + n0.x * (world.halfW + 3.2);
      const by = p0.y + t0.y * s + n0.y * (world.halfW + 3.2);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.35), bodyM);
      body.position.set(bx, 0.85, -by);
      scene.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), headM);
      head.position.set(bx, 1.55, -by);
      scene.add(head);
      if (si === 1) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6),
          new THREE.MeshLambertMaterial({ color: 0x888888 }));
        pole.position.set(bx, 1.9, -by);
        scene.add(pole);
        flagGeo = new THREE.PlaneGeometry(1.6, 1.0, 6, 4);
        flagBase = flagGeo.getAttribute("position").array.slice();
        const flag = new THREE.Mesh(flagGeo, new THREE.MeshLambertMaterial({
          color: 0xf2c21c, side: THREE.DoubleSide,
        }));
        flag.position.set(bx + 0.8, 2.6, -by);
        flag.rotation.y = yawOf(t0);
        scene.add(flag);
      }
    });
  }

  /* ----------------------------------------------------------
     CROWD — instanced bodies + heads on the bleacher steps and
     standing along the fence (two draw calls, CapsuleGeometry).
     ---------------------------------------------------------- */
  function buildCrowd() {
    const st = world.items.find((it) => it.kind === "stand");
    if (!st) return;
    const rnd = mulberry32(777);
    const seats = [];
    for (let i = 0; i < 130; i++) {
      const u = rnd(), t = (0.5 + ((rnd() * 5) | 0)) / 5;
      const fx = st.f0.x + (st.f1.x - st.f0.x) * u, fy = st.f0.y + (st.f1.y - st.f0.y) * u;
      const bx = st.b0.x + (st.b1.x - st.b0.x) * u, by = st.b0.y + (st.b1.y - st.b0.y) * u;
      seats.push({ x: fx + (bx - fx) * t, y: fy + (by - fy) * t,
                   z: st.z0 + (st.z1 - st.z0) * t, seated: true });
    }
    for (let i = 0; i < 24; i++) {
      const p = latPt((rnd() * world.N) | 0, -1, world.halfW + 6 + rnd() * 4);
      seats.push({ x: p.x, y: p.y, z: 0, seated: false });
    }
    const bodies = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.22, 0.7, 4, 8),
      new THREE.MeshLambertMaterial({ color: 0xffffff }), seats.length);
    const heads = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshLambertMaterial({ color: 0xffffff }), seats.length);
    const shirts = [0xd42a2a, 0x1c4f9c, 0xe8e8e8, 0x1a7a3c, 0xf2c21c, 0x7a3fa0, 0xe8641c];
    const skins = [0xd9a066, 0x8d5524, 0xf1c27d, 0x5c3a21];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    const sc = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3(), cc = new THREE.Color();
    seats.forEach((s, i) => {
      const by = s.seated ? s.z + 0.6 : 0.62;
      pv.set(s.x, by, -s.y); q.identity(); m4.compose(pv, q, sc);
      bodies.setMatrixAt(i, m4);
      pv.set(s.x, by + (s.seated ? 0.75 : 0.8), -s.y); m4.compose(pv, q, sc);
      heads.setMatrixAt(i, m4);
      bodies.setColorAt(i, cc.setHex(shirts[(rnd() * shirts.length) | 0]));
      heads.setColorAt(i, cc.setHex(skins[(rnd() * skins.length) | 0]));
    });
    bodies.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    scene.add(bodies);
    scene.add(heads);
  }

  /* ----------------------------------------------------------
     BILLBOARDS — canvas-texture sponsor boards facing the track
     ---------------------------------------------------------- */
  function textTexture(text, bg) {
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 128;
    const g = cv.getContext("2d");
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#ffffff";
    g.font = "italic 900 76px system-ui, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, 256, 68);
    return new THREE.CanvasTexture(cv);
  }

  function buildBoards() {
    const N = world.N, HW = world.halfW;
    const boards = [
      ["APEX", "#c8352b"], ["TURBO", "#1c4f9c"], ["F1 RACER", "#16161c"],
      ["NITRO", "#e8641c"], ["POLE", "#1a7a3c"], ["SLIPSTREAM", "#7a3fa0"],
      ["VELOCITY", "#8a6d00"], ["PODIUM", "#c8352b"],
    ];
    boards.forEach((bd, bi) => {
      const k = (bi * 90) % N;
      const side = bi % 2 === 0 ? 1 : -1;
      if (side === 1 && (k < 70 || k > N - 70)) return;   // pit building zone
      if (side === -1 && (k < 50 || k > N - 50)) return;  // grandstand zone
      const p = latPt(k, side, HW + 13);
      const n = world.norm[k];
      const grp = new THREE.Group();
      grp.position.set(p.x, 0, -p.y);
      grp.rotation.y = Math.atan2(-side * n.x, side * n.y);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.2),
        new THREE.MeshLambertMaterial({ map: textTexture(bd[0], bd[1]), side: THREE.DoubleSide }));
      face.position.y = 3.8;
      grp.add(face);
      for (const px of [-6, 6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.8, 0.4), mat("post"));
        post.position.set(px, 1.9, 0);
        grp.add(post);
      }
      scene.add(grp);
    });
  }

  /* ----------------------------------------------------------
     TYRE STACKS — red/white track furniture at the sweeper apexes
     ---------------------------------------------------------- */
  function buildStacks() {
    let apexR = 0, apexL = 0;
    for (let i = 0; i < world.N; i++) {
      if (world.pts[i].x > world.pts[apexR].x) apexR = i;
      if (world.pts[i].x < world.pts[apexL].x) apexL = i;
    }
    const cols = [0x1c1c20, 0xe8e8e8, 0xc8352b];
    for (const a of [apexR, apexL]) {
      for (const off of [-6, 0, 6]) {
        const k = (((a + off) % world.N) + world.N) % world.N;
        for (const side of [1, -1]) {
          const p = latPt(k, side, world.halfW + 4.5);
          for (let s = 0; s < 3; s++) {
            const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.42, 12),
              new THREE.MeshLambertMaterial({ color: cols[s] }));
            tyre.position.set(p.x, 0.21 + s * 0.42, -p.y);
            scene.add(tyre);
          }
        }
      }
    }
  }

  /* ----------------------------------------------------------
     AIRPORT FURNITURE — terminal, tower, hangars, planes, jump
     ramps, windsock and runway lights. Ramps use a wedge geometry
     built from 6 verts (bottom / back / slope + two end caps).
     ---------------------------------------------------------- */
  function boxPlane(len, ht, dep, key, col, x, y, yaw) {
    place(box(len, ht, dep, key, col), x, y, ht / 2, yaw);
  }

  function rampGeo(L, W, H) {
    const eps = 0.01;
    const verts = [
      0, 0, -W / 2,  0, 0, W / 2,    L, 0, W / 2,   L, 0, -W / 2,   // base floor
      0, H, -W / 2,  0, H, W / 2,                                  // back top
    ];
    const idx = [
      0, 1, 2,   0, 2, 3,     // bottom
      0, 1, 5,   0, 5, 4,     // back wall (x = 0)
      4, 5, 2,   4, 2, 3,     // top slope (rise toward +x)
      0, 4, 3,                // left end cap
      1, 5, 2,                // right end cap
    ];
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(verts.length * 3);
    pos.set(verts);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildAirport() {
    if (world.id !== "airport" || !world.items) return;
    // runway edge lights (amber posts, InstancedMesh)
    const lights = world.items.filter((it) => it.kind === "light");
    if (lights.length) {
      const lm = new THREE.MeshLambertMaterial({ color: 0xffd24a, emissive: 0x8a5a00 });
      const lg = new THREE.CylinderGeometry(0.07, 0.09, 0.55, 6);
      lg.translate(0, 0.27, 0);
      const head = new THREE.SphereGeometry(0.14, 8, 6);
      head.translate(0, 0.62, 0);
      const inst = new THREE.InstancedMesh(lg, lm, lights.length);
      const dummy = new THREE.Object3D();
      lights.forEach((l, i) => {
        dummy.position.set(l.x, 0, -l.y);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      scene.add(inst);
      const inst2 = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: 0xffd24a }), lights.length);
      lights.forEach((l, i) => {
        dummy.position.set(l.x, 0, -l.y);
        dummy.updateMatrix();
        inst2.setMatrixAt(i, dummy.matrix);
      });
      scene.add(inst2);
    }
    for (const it of world.items) {
      switch (it.kind) {
        case "terminal": {
          const t0 = world.tang[0], yaw = yawOf(t0);
          const len = Math.hypot(it.c10.x - it.c00.x, it.c10.y - it.c00.y);
          const dep = Math.hypot(it.c01.x - it.c00.x, it.c01.y - it.c00.y);
          const cx = (it.c00.x + it.c11.x) / 2, cy = (it.c00.y + it.c11.y) / 2;
          boxPlane(len, it.h, dep, null, 0xdfe2e6, cx, cy, yaw);
          // glass band + fascia line + roof edge
          const n0 = world.norm[0];
          place(box(len, 2.2, 0.4, "glass"), cx + n0.x * (dep / 2 - 0.2), cy + n0.y * (dep / 2 - 0.2), it.h - 1.2, yaw);
          place(box(len, 0.5, dep + 0.3, null, 0x9aa3ad), cx, cy, it.h + 0.05, yaw);
          break;
        }
        case "tower": {
          place(box(4.2, 13, 4.2, null, 0xc7ccd2), it.x, it.y, 6.5, 0);
          place(box(2.8, 0.5, 2.8, null, 0x22262c), it.x, it.y, 13.2, 0);
          const ctl = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.2, 2.0),
            new THREE.MeshLambertMaterial({ color: 0x22262c }));
          ctl.position.set(it.x, 13.9, -it.y);
          scene.add(ctl);
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(2.4, 2.4, 0.35, 14, 1, true),
            new THREE.MeshLambertMaterial({ color: 0xff3b30, side: THREE.DoubleSide }));
          beam.position.set(it.x, 15.0, -it.y);
          scene.add(beam);
          break;
        }
        case "hangar": {
          const yaw = it.yaw || 0;
          boxPlane(it.w, it.h, it.d, null, 0x6a7078, it.x, it.y, yaw);
          // broad arched roof
          const lid = new THREE.Mesh(new THREE.BoxGeometry(it.w * 1.06, 1.2, it.d * 1.06),
            new THREE.MeshLambertMaterial({ color: 0x3d434a }));
          lid.position.set(it.x, it.h + 0.6, -it.y);
          lid.rotation.y = yaw;
          scene.add(lid);
          // door band on the front (toward the runway centre, +y for this map)
          place(box(it.w * 0.82, it.h - 2, 0.3, null, 0x262a30), it.x, it.y + Math.sign(it.y) * (it.d / 2 - 0.5), it.h / 2, yaw);
          break;
        }
        case "plane": {
          const yaw = it.yaw || 0;
          const s = it.s || 1;
          const grp = new THREE.Group();
          const fus = new THREE.Mesh(new THREE.CapsuleGeometry(1.15 * s, 12 * s, 6, 10),
            new THREE.MeshLambertMaterial({ color: 0xf2f4f6 }));
          fus.rotation.z = Math.PI / 2;
          fus.position.y = 1.5 * s;
          grp.add(fus);
          const wing = new THREE.Mesh(new THREE.BoxGeometry(16 * s, 0.16 * s, 2.2 * s),
            new THREE.MeshLambertMaterial({ color: 0xd7dade }));
          wing.position.y = 1.5 * s;
          wing.position.z = -4.4 * s;
          grp.add(wing);
          // tail fin
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 2.2 * s, 3.4 * s),
            new THREE.MeshLambertMaterial({ color: 0xb43a30 }));
          fin.position.set(5.6 * s, 2.6 * s, 2.0 * s);
          grp.add(fin);
          // engines under the wings
          for (const zs of [-4.4, 4.4]) {
            const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * s, 0.5 * s, 2.0 * s, 10),
              new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }));
            eng.rotation.x = Math.PI / 2;
            eng.position.set(2.2 * s, 0.8 * s, zs);
            grp.add(eng);
          }
          grp.position.set(it.x, 0, -it.y);
          grp.rotation.y = yaw + Math.PI / 2;
          scene.add(grp);
          break;
        }
        case "ramp": {
          const yaw = it.yaw || 0;
          const g = rampGeo(it.L, it.W, it.h);
          const m = new THREE.MeshLambertMaterial({ color: 0x9aa2ab, side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(g, m);
          mesh.position.set(it.x, 0, -it.y);
          mesh.rotation.y = yaw;
          scene.add(mesh);
          // paint a landing strip down the slope of the ramp
          const stripe = new THREE.Mesh(new THREE.PlaneGeometry(it.L * 0.92, it.W * 0.24),
            new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
          stripe.position.set(it.x, it.h * 0.5, -it.y);
          stripe.rotation.x = -Math.atan2(it.h, it.L);
          stripe.rotation.y = yaw;
          scene.add(stripe);
          // side chevrons go away from base
          const chev = new THREE.Mesh(new THREE.BoxGeometry(2.2, it.h * 0.45, 2.2),
            new THREE.MeshBasicMaterial({ color: 0xffb02c }));
          chev.position.set(it.x + it.L * 0.18, it.h * 0.62, -it.y + it.W * 0.5);
          scene.add(chev);
          break;
        }
        case "wind": {   // windsock
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 7, 8),
            new THREE.MeshLambertMaterial({ color: 0xcccccc }));
          pole.position.set(it.x, 3.5, -it.y);
          scene.add(pole);
          const sock = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 10, 1, true),
            new THREE.MeshLambertMaterial({ color: 0xff6a2a, side: THREE.DoubleSide }));
          sock.position.set(it.x, 7.2, -it.y);
          sock.rotation.y = 0.6;
          scene.add(sock);
          break;
        }
        default: break;
      }
    }
  }

  /* ----------------------------------------------------------
     DRIFT BAR — the settled head-bar above the player car, filled
     with drift heat (0..1). Reset per map pick / rebuild.
     ---------------------------------------------------------- */
  function buildDriftBar() {
    const grp = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 0.18), mat("hudBg"));
    grp.add(frame);
    const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 0.18, 0.24), mat("hudFill"));
    fill.position.x = -1.2;
    fill.scale.x = 0.001;
    grp.add(fill);
    grp.position.set(0, 2.55, 0);
    return { grp, fill };
  }

  /* ----------------------------------------------------------
     FRAME — chase camera on camAngle, wheels roll + steer,
     ghost re-drives the best lap, HUD stays DOM
     ---------------------------------------------------------- */
  let lastT = 0;

  function render() {
    if (!renderer3) return;
    // scene builds lazily on the first frame (world only exists after
    // game.js runs newRace) and is rebuilt whenever the map id swaps
    if (!scene || builtId !== (world && world.id)) {
      try {
        buildScene();
        status.scene = true;
        status.meshes = scene.children.length;
        status.reason = "ok";
        resize();   // size the canvas now the camera exists
      } catch (err) {
        status.scene = false;
        status.reason = String((err && err.message) || err);
        return;
      }
    }
    if (!car || !world.player) return;
    const carState = world.player;

    const fx = Math.cos(camAngle), fz = -Math.sin(camAngle);
    const px = carState.x, pz = -carState.y;

    car.group.position.set(px, 0, pz);
    car.group.rotation.y = carState.heading;

    // drift heat bar over the roof (only in the drift game modes)
    const Dr = world.drift || {};
    if (driftBar && Dr.show) {
      driftBar.grp.visible = true;
      const dw = Math.max(0, Math.min(1, Dr.heat || 0));
      driftBar.fill.position.x = -1.2 + 1.2 * dw;
      driftBar.fill.scale.x = Math.max(0.001, dw * 2.4);
    } else if (driftBar) driftBar.grp.visible = false;

    const now = performance.now();
    const dt = Math.min((now - (lastT || now)) / 1000, 0.1);
    lastT = now;
    const spin = carState.speed * dt / 0.33;
    const steer = ((InputState.right ? 1 : 0) - (InputState.left ? 1 : 0)) * 0.38;
    for (const k of ["rr", "rl", "fr", "fl"]) {
      const w = car.wheels[k];
      w.tyre.rotation.z -= spin;
      w.hub.rotation.z -= spin;
      if (w.steerable) w.pivot.rotation.y = -steer;
    }
    car.rain.material.color.setHex((world.elapsed * 1.5) % 1 < 0.55 ? 0xff2a2a : 0x5a1212);

    // ghost rival (translucent best lap)
    const g = world.ghost;
    if (g && g.length && (raceState === "racing" || raceState === "finished")) {
      const s = g[Math.min(Math.floor(world.elapsed / STEP), g.length - 1)];
      if (s) {
        ghostCar.group.visible = true;
        ghostCar.group.position.set(s[0], 0, -s[1]);
        ghostCar.group.rotation.y = s[2];
      } else ghostCar.group.visible = false;
    } else ghostCar.group.visible = false;

    // start lights: red on the grid, green just after GO, dark after
    if (lampMat) {
      if (raceState === "countdown") lampMat.color.setHex(0xff2222);
      else if (raceState === "racing" && world.elapsed < 1.5) lampMat.color.setHex(0x22ff44);
      else lampMat.color.setHex(0x1a1a1a);
    }

    // marshal's flag ripples
    if (flagGeo) {
      const pos = flagGeo.getAttribute("position");
      const tt = now / 1000;
      for (let vi = 0; vi < pos.count; vi++) {
        const bx = flagBase[vi * 3];
        pos.array[vi * 3 + 2] = Math.sin(tt * 7 + bx * 3) * 0.18 * (bx / 1.6 + 0.5);
      }
      pos.needsUpdate = true;
    }

    stepParticles(dt);

    // crash rumble decays fast; speed stretches the lens (FOV kick)
    shake *= Math.exp(-5 * dt);
    const shx = (Math.random() - 0.5) * shake * 2.2;
    const shy = (Math.random() - 0.5) * shake * 1.4;
    camera.position.set(px - fx * VIEW.back + shx, VIEW.height + shy, pz - fz * VIEW.back);
    camera.lookAt(px + fx * VIEW.lookAhead, VIEW.lookUp, pz + fz * VIEW.lookAhead);
    const wantFov = VIEW.fovDeg + 9 * Math.min(1, carState.speed / CAR.maxSpeed);
    if (Math.abs(camera.fov - wantFov) > 0.01) {
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }

    renderer3.render(scene, camera);
    drawHUD();
  }

  /* ----------------------------------------------------------
     HUD — DOM, exactly like before (speed, clock, lap, best…)
     ---------------------------------------------------------- */
  function drawHUD() {
    const kmh = Math.round(world.player.speed * 3.6);
    document.getElementById("speed").textContent = kmh;
    // gear: the real box reading (D while sliding, R reversing, else the gear)
    const slipDr = world.player.slip || 0;
    const drifting = world.player.speed > 12 && slipDr > 0.18;
    const gearEl = document.getElementById("gear");
    if (gearEl) {
      gearEl.textContent = drifting ? "D"
        : (world.player.reversing ? "R"
        : (world.player.gear >= 1 ? String(world.player.gear) : gearFor(kmh)));
    }
    const driftEl = document.getElementById("driftTag");
    if (driftEl) {
      driftEl.style.display = drifting ? "flex" : "none";
      if (drifting) driftEl.textContent = "DRIFT " + Math.round(slipDr * 180 / Math.PI) + "°";
    }
    // drift competition box (top-centre HUD)
    const driftBoxEl = document.getElementById("driftBox");
    if (driftBoxEl) {
      const Dr = world.drift || {};
      driftBoxEl.style.display = (Dr.show && (raceState === "racing" || raceState === "finished"))
        ? "flex" : "none";
      const ptsEl = document.getElementById("driftPts");
      if (ptsEl) ptsEl.textContent = (Dr.points || 0).toLocaleString();
      const chEl = document.getElementById("driftChain");
      if (chEl) chEl.textContent = Dr.label || "";
    }
    document.getElementById("time").textContent = fmtTime(world.elapsed);
    document.getElementById("laps").textContent = world.finished ? "FINISH" : "1";
    document.getElementById("rank").textContent = "1/1";
    document.getElementById("best").textContent = fmtClock(bestRec ? bestRec.time : null);
    drawDevPanel(world.player);
  }

  /* ---- DEV-ONLY TELEMETRY (never in the shipping game: requires ?dev) ---- */
  let devPanelEl = null;
  function drawDevPanel(p) {
    if (!window.__DEV) return;
    if (!devPanelEl) {
      devPanelEl = document.createElement("div");
      devPanelEl.id = "devPanel";
      devPanelEl.style.cssText = "position:absolute;left:10px;top:10px;z-index:50;font:10px/1.45 monospace;color:#7dff9a;background:rgba(0,0,0,0.78);padding:8px 10px;border:1px solid #2a5;border-radius:6px;white-space:pre;pointer-events:none;min-width:210px;";
      document.body.appendChild(devPanelEl);
    }
    if (devPanelEl.style.display === "none") return;
    const r2 = (x) => (Math.round(x * 10) / 10);
    const L = [];
    L.push("SPEED   " + r2(p.speed * 3.6) + " km/h");
    L.push("THROTT  " + (p.throttle * 100).toFixed(0) + "%   BRAKE " + (p.pedal * 100).toFixed(0) + "%");
    L.push("STEER   " + (p.steerAngle * 180 / Math.PI).toFixed(1) + "°  GEAR " + (p.reversing ? "R" : p.gear)
      + "  RPM " + Math.round(p.rpm));
    L.push("ENG TQ  " + Math.round(p.engineTorque) + " N·m  DRIVE " + Math.round(p.driveForce) + " N");
    L.push("FyF/FyR " + Math.round(p.FyF) + " / " + Math.round(p.FyR) + " N");
    L.push("FxF/FxR " + Math.round(p.FxF) + " / " + Math.round(p.FxR) + " N");
    L.push("SLIP    " + (p.slip * 180 / Math.PI).toFixed(1) + "°");
    L.push("DOWNF   " + Math.round(p.downforce) + " N  (" + (p.downforce / (p.FzF + p.FzR) * 100).toFixed(0) + "% grip)");
    L.push("FzF/FzR " + Math.round(p.FzF) + " / " + Math.round(p.FzR) + " N  (" + (p.FzF / (p.FzF + p.FzR) * 100).toFixed(0) + "% F)");
    L.push("AX/AY   " + r2(p.ax) + " / " + r2(p.ay) + " m/s²");
    devPanelEl.textContent = L.join("\n");
  }

  function gearFor(kmh) {
    if (kmh < 55) return 1;
    if (kmh < 80) return 2;
    if (kmh < 105) return 3;
    if (kmh < 130) return 4;
    if (kmh < 155) return 5;
    if (kmh < 180) return 6;
    if (kmh < 205) return 7;
    return 8;
  }

  function fmtTime(s) {
    if (s == null || isNaN(s)) s = 0;
    const m = Math.floor(s / 60);
    const sec = s - m * 60;
    return `${m}:${sec.toFixed(1).padStart(4, "0")}`;
  }

  function resize() {
    if (!renderer3 || !camera) return;   // camera exists after first render
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer3.setPixelRatio(dpr);
    renderer3.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function getStatus() {
    return { webgl: status.webgl, scene: !!status.scene, meshes: status.meshes, reason: status.reason };
  }

  const toColor = (c, fallback) => (typeof c === 'number' ? c : parseInt(String(c).replace('#', ''), 16)) || fallback;

  /* -- repaint the player car (and ghost) for garage selection -- */
  function setCarPalette(body, trim) {
    palBody = toColor(body, palBody);
    palTrim = toColor(trim, palTrim);
    if (!car || !scene) return;
    scene.remove(car.group);
    car = buildF1(false);
    scene.add(car.group);
    if (ghostCar && ghostCar.group) {
      ghostCar.group.visible = false;
      scene.remove(ghostCar.group);
      ghostCar = buildF1(true);
      scene.add(ghostCar.group);
    }
  }

  /* -- boot: WebGL context now, circuit on the first frame (world
        only exists after game.js runs newRace, i.e. after us) -- */
  let status = { webgl: false, scene: false, meshes: 0, reason: "init" };
  try {
    if (typeof THREE === "undefined") throw new Error("three.min.js not loaded");
    renderer3 = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer3.outputEncoding = THREE.sRGBEncoding;
    status.webgl = true;
    status.reason = "context-ok";
    window.addEventListener("resize", resize);
  } catch (err) {
    status.webgl = false;
    status.reason = String((err && err.message) || err);
  }

  return { resize, render, setTheme, setCarPalette, status: getStatus, addSpark, addPuff, addShake };
})();
