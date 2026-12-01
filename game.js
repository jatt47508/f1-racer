/* ============================================================
   game.js — CONDUCTOR: fixed 20Hz logic + 60fps render
   ------------------------------------------------------------
   World = buildWorld(): ONE fixed, gently-curved looped road.
   You race to the FINISH FLAG in one lap (~2 min).
   Press R to restart the race, M to mute.
   ============================================================ */

let world, player, playerRace, cars;
let camAngle = 0;   // where the lens LOOKS — chases the car's nose with
                    // a beat of lag, so steering and slides swing the car
                    // visibly (even sideways) before the camera catches up

const STEP = PHYSICS_TICK;
const CAM_LAG = 5.5;   // /s — lower = looser, swingier camera
const COUNTDOWN = 3.0;   // seconds of 3·2·1 before GO
const THEME_ORDER = ["day", "sunset", "night"];
let accumulator = 0, lastTime = 0;
let paused = false;             // Esc / ⏸ pauses the 20 Hz logic (render keeps going)

// Horizon-Drive-inspired race flow:
//   menu → countdown → racing → finished → (R) countdown → …
let raceState = "menu";
let countdownT = 0;
let finishFlashT = 0;
let bestRec = null;    // { time, ghost: [[x,y,heading],…] } (localStorage, per map)
let ghostRec = [];     // this run's recording (20 Hz samples)
let themeName = "day";
let mapId = "stadium";   // selected map (start-screen picker, per player).

function newRace() {
  world = buildWorld(mapId);
  W = world;                   // the world-module global used by map fns

  player = new Car(world.spawn.x, world.spawn.y, world.spawn.heading);
  player.color = currentCar ? currentCar.body : "#eef0f2";   // garage livery
  cars = [player];
  world.player = player;   // renderer reads the live car through the world
  camAngle = world.spawn.heading;   // lens starts on the nose

  // lap is measured in metres driven FORWARD along the loop
  playerRace = { progress: 0, lap: 1, finished: false };
  world.remaining = world.loopLength;
  world.finished = false;
  world.elapsed = 0;              // race clock, frozen once you cross the flag

  // drift competition state (airport arena): the settled head-bar
  world.drift = {
    show: world.id === "airport",
    heat: 0, chain: 0, combo: 0, comboTime: 0, points: 0, label: "",
    best: loadDriftBest(),
  };

  bestRec = loadBest();
  world.ghost = bestRec ? bestRec.ghost : null;   // the rival to beat
  ghostRec = [];
  raceState = "countdown";
  countdownT = COUNTDOWN;
  showCountdown("3");
  refreshBestLine();
  setPauseBtn(true);   // pause/stop is available from the grid on

  Audio.resetMilestone();
}

/* ----------------------------------------------------------
   20Hz LOGIC
   ---------------------------------------------------------- */
function update() {
  if (raceState === "menu") return;   // parked behind the start screen
  if (raceState === "countdown") {
    countdownT -= STEP;
    if (countdownT > 0) showCountdown(String(Math.ceil(countdownT)));
    else showCountdown("GO!");
    if (countdownT <= -0.8) { raceState = "racing"; hideCountdown(); }
    return;   // car held on the grid until GO
  }
  player.prevX = player.x; player.prevY = player.y;
  if (!world.finished) world.elapsed += STEP;   // race clock
  if (raceState === "racing" && !world.finished) {
    ghostRec.push([r2(player.x), r2(player.y), r3(player.heading)]);
  }
  player.update(STEP, InputState);
  // spin the wheels like a rolling tyre (radius ≈ 0.33 m)
  player.wheelSpin = (player.wheelSpin + player.speed * STEP / 0.33) % (Math.PI * 2);
  if (player.wallCd > 0) player.wallCd -= STEP;   // crash cooldown ticks down
  // swing the lens toward the nose (shortest way round)
  let dh = player.heading - camAngle;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;
  camAngle += dh * Math.min(1, STEP * CAM_LAG);
  keepOnRoad(player);
  hitsObstacles(player);
  updateDrift();
  updateLapProgress();
  if (world.finished && raceState === "racing") onFinish();

  Audio.engineTick(InputState, player.speed, STEP, player.rpm, player.throttle);
  if (player.shiftUp || player.shiftDown) Audio.shiftTick(player.shiftUp);
  Audio.brakeTick(InputState, player.speed);
  Audio.scrapeTick(player.wallRub || 0, player.speed);
  // drift tyre scrub: louder the deeper and faster the slide
  const dI = Math.max(0, Math.min(1, ((player.slip || 0) - 0.2) / 0.55)) * Math.min(1, player.speed / 26);
  Audio.driftTick(dI);
  if (player.wallRub > 0) {   // sparks + rumble off the barrier
    Renderer.addSpark(player.x + (player.wallNX || 0) * 1.4,
                      player.y + (player.wallNY || 0) * 1.4);
    Renderer.addShake(player.wallRub === 2 ? 0.7 : 0.06);
  }
  if (player.puffCd > 0) player.puffCd -= STEP;
  if ((player.slip || 0) > 0.24 && player.speed > 15 && player.puffCd <= 0) {
    player.puffCd = 0.07;   // tyre smoke when the slide hangs out
    Renderer.addPuff(player.x - Math.cos(player.heading) * 1.6,
                     player.y - Math.sin(player.heading) * 1.6);
  }
  if (raceState === "finished" && finishFlashT > 0) {
    finishFlashT -= STEP;
    if (finishFlashT <= 0) hideCountdown();
  }
}

/* ----------------------------------------------------------
   BEST TIME + GHOST (Horizon-Drive style: "what's your best
   time?" — beat it and your ghost becomes the new rival)
   ---------------------------------------------------------- */
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

function loadBest() {
  try {
    const raw = localStorage.getItem("f1racer.best." + mapId);
    if (!raw) return null;
    const b = JSON.parse(raw);
    if (!b || !isFinite(b.time) || !Array.isArray(b.ghost) || !b.ghost.length) return null;
    return b;
  } catch (err) { return null; }
}

/* ----------------------------------------------------------
   DRIFT COMPETITION — run in the airport arena. Slip past 10°
   while moving → the head-bar CHARGES (velocity + angle scaled)
   and decays ("settles") the moment the slide stops. A full,
   clean 1 s of drifting chains the combo (up to ×9). Grinding a
   wall or stack dumps the slide. Best score saves per map.
   ---------------------------------------------------------- */
const DRIFT = { minSpeed: 14, minSlip: 0.175, gainRate: 0.55, decayRate: 0.8, comboStep: 1, maxChain: 9 };

function updateDrift() {
  const D = world.drift;
  if (!D || !D.show) return;
  const p = world.player;
  const speed = p.speed || 0;
  const slipRad = p.slip || 0;
  const slipDeg = slipRad * 180 / Math.PI;
  const drifting = speed > DRIFT.minSpeed && slipRad > DRIFT.minSlip;

  // hard barrier / obstacle smack breaks the slide
  if (p.wallRub >= 2) {
    D.heat = Math.min(D.heat, 0.12);
    D.combo = 0;
    D.comboTime = 0;
  }

  if (drifting) {
    D.heat = Math.min(1, D.heat + STEP * (DRIFT.gainRate + Math.min(1, speed / 30) * Math.min(2, slipDeg / 20)));
    D.comboTime += STEP;
    if (D.comboTime >= DRIFT.comboStep) {
      D.comboTime -= DRIFT.comboStep;
      D.combo = Math.min(DRIFT.maxChain, D.combo + 1);
    }
    const speedK = Math.min(1.4, Math.max(0.6, speed / 46));
    const slipK = Math.min(2.5, slipDeg / 14);
    D.points += 5 * speedK * slipK * (1 + D.combo) * STEP;
  } else {
    D.heat = Math.max(0, D.heat - STEP * DRIFT.decayRate);
    D.comboTime = 0;
    D.combo = 0;
  }
  D.chain = Math.max(D.chain, D.combo);
  D.label = D.combo >= 2 ? (D.combo + "× CHAIN") : "";
}

function loadDriftBest() {
  try {
    const j = JSON.parse(localStorage.getItem("f1racer.driftbest") || "null");
    return (j && j[mapId] != null) ? j[mapId] : 0;
  } catch (err) { return 0; }
}

function saveDriftBest(v) {
  try {
    const j = JSON.parse(localStorage.getItem("f1racer.driftbest") || "null") || {};
    j[mapId] = v;
    localStorage.setItem("f1racer.driftbest", JSON.stringify(j));
  } catch (err) {}
}

function onFinish() {
  raceState = "finished";
  const t = world.elapsed;
  const prev = bestRec ? bestRec.time : null;
  const isBest = prev === null || t < prev;
  if (isBest) {
    bestRec = { time: t, ghost: ghostRec };
    try { localStorage.setItem("f1racer.best." + mapId, JSON.stringify(bestRec)); } catch (err) {}
    refreshBestLine();
  }
  // racing earns money → unlock the next car
  addCoins(isBest ? 350 : 150);
  toast((isBest ? "+350" : "+150") + " ¢ earned");
  // flash the result over the track (QoL: how was that lap?)
  const lines = [];
  const d = prev === null ? null : t - prev;
  lines.push(prev === null ? "FIRST TIME!"
    : ((d <= 0 ? "−" : "+") + Math.abs(d).toFixed(1) + (d <= 0 ? " NEW BEST!" : "")));
  const D = world.drift;
  if (D && D.show) {
    const pts = Math.round(D.points || 0);
    let driftLine = "DRIFT " + pts.toLocaleString() + " PTS";
    if (pts > (D.best || 0)) {
      D.best = pts;
      saveDriftBest(pts);
      driftLine += "  ★ NEW DRIFT BEST!";
    }
    lines.push(driftLine);
  }
  showCountdown(lines.join("\n"));
  finishFlashT = 2.8;
}

function fmtClock(s) {
  if (s == null || !isFinite(s)) return "--:--.-";
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
}

function refreshBestLine() {
  const el = document.getElementById("bestLine");
  if (el) el.textContent = "BEST: " + fmtClock(bestRec ? bestRec.time : null);
}

/* ----------------------------------------------------------
   GARAGE — render the car roster, detail panel and coins.
   viewCarId = car whose detail is shown (may be locked);
   only unlocked cars become currentCar (physics + paint).
   ---------------------------------------------------------- */
const STAT_LABELS = [["spd", "SPEED"], ["acc", "ACCEL"], ["grip", "GRIP"], ["brk", "BRAKE"], ["steer", "TURN"]];
let viewCarId = null;

function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function renderGarage() {
  const row = document.getElementById("carRow");
  if (!row) return;
  row.innerHTML = "";
  const coinsEl = document.getElementById("garageCoins");
  if (coinsEl) coinsEl.textContent = String(coins);
  for (const c of CAR_TYPES) {
    const locked = !isUnlocked(c);
    const card = document.createElement("div");
    card.className = "carCard" + (locked ? " locked" : "") +
      (currentCar && currentCar.id === c.id ? " selected" : "");
    card.dataset.id = c.id;
    card.style.setProperty("--body", c.body);
    card.style.setProperty("--trim", c.trim);
    card.innerHTML = '<div class="carThumb"></div>' +
      '<div class="carName">' + c.name + '</div>' +
      '<div class="carFoot">' + (locked ? c.price.toLocaleString() + " ¢" : "UNLOCKED") + '</div>' +
      (locked ? '<div class="lockBadge">LOCKED</div>' : "");
    row.appendChild(card);
  }
  if (!viewCarId || !CAR_TYPES.find((c) => c.id === viewCarId)) viewCarId = (currentCar || CAR_TYPES[0]).id;
  renderDetail(viewCarId);
}

function renderDetail(id) {
  const c = CAR_TYPES.find((x) => x.id === id) || CAR_TYPES[0];
  viewCarId = c.id;
  const locked = !isUnlocked(c);
  const big = document.getElementById("carThumbBig");
  if (big) { big.style.setProperty("--body", c.body); big.style.setProperty("--trim", c.trim); }
  const name = document.getElementById("carDetailName");
  const tag = document.getElementById("carDetailTag");
  const desc = document.getElementById("carDetailDesc");
  if (name) name.textContent = c.name;
  if (tag) tag.textContent = locked ? "locked — " + c.price.toLocaleString() + " ¢" : c.tag;
  if (desc) desc.textContent = c.desc;
  const st = document.getElementById("carStats");
  if (st) {
    st.innerHTML = "";
    for (const [key, label] of STAT_LABELS) {
      const n = Math.max(1, Math.min(5, c.stats[key] || 1));
      let dots = "";
      for (let i = 1; i <= 5; i++) dots += '<i class="' + (i <= n ? "on" : "") + '"></i>';
      st.insertAdjacentHTML("beforeend",
        '<div class="statRow"><span class="sLabel">' + label + '</span><div class="statDots">' + dots + '</div></div>');
    }
  }
  const un = document.getElementById("unlockBtn");
  const sel = document.getElementById("selectedTag");
  if (un) {
    un.style.display = locked ? "inline-block" : "none";
    un.disabled = coins < c.price;
    un.textContent = "UNLOCK · " + c.price.toLocaleString() + " ¢";
  }
  if (sel) sel.style.display = locked ? "none" : "block";
}

function selectCar(id) {
  const c = CAR_TYPES.find((x) => x.id === id);
  if (!c) { renderDetail(id); return; }
  if (!isUnlocked(c)) { renderDetail(id); return; }   // locked → preview only
  currentCar = c;
  saveGarage();
  try { Renderer.setCarPalette(currentCar.body, currentCar.trim); } catch (err) {}
  renderGarage();
}

/* -- overlays -- */
function showCountdown(txt) {
  const el = document.getElementById("countdown");
  if (!el) return;
  el.textContent = txt;
  el.style.display = "flex";
}
function hideCountdown() {
  const el = document.getElementById("countdown");
  if (el) el.style.display = "none";
}
function showStart() {
  refreshBestLine();
  renderGarage();          // coins may have changed since the last visit
  renderMapRow();          // which arena is selected?
  const el = document.getElementById("startScreen");
  if (el) el.style.display = "flex";
}
function hideStart() {
  const el = document.getElementById("startScreen");
  if (el) el.style.display = "none";
}

function cycleTheme() {
  themeName = THEME_ORDER[(THEME_ORDER.indexOf(themeName) + 1) % THEME_ORDER.length];
  try { localStorage.setItem("f1racer.theme", themeName); } catch (err) {}
  Renderer.setTheme(themeName);
}

/* ----------------------------------------------------------
   MAP SELECTOR — pick the arena from the start screen. Picking
   a map rebuilds the menu backdrop behind the start screen so
   you SEE what you chose. Your pick + per-map records persist.
   ---------------------------------------------------------- */
function renderMapRow() {
  const row = document.getElementById("mapRow");
  if (!row) return;
  row.innerHTML = "";
  for (const m of MAPS) {
    const chip = document.createElement("div");
    chip.className = "mapChip" + (m.id === mapId ? " selected" : "");
    chip.dataset.id = m.id;
    chip.innerHTML = '<div class="mapChipName">' + m.name + '</div>' +
      '<div class="mapChipTag">' + (m.tag || "") + '</div>';
    row.appendChild(chip);
  }
}

function selectMap(id) {
  if (!MAP_BY_ID[id]) return;
  mapId = id;
  try { localStorage.setItem("f1racer.map", id); } catch (err) {}
  renderMapRow();
  buildMenuScene();   // swap the backdrop to the picked map
}

function buildMenuScene() {
  newRace();               // world = picked map
  raceState = "menu";      // hold behind the start screen, no countdown
  hideCountdown();
  setPauseBtn(false);
  Renderer.setTheme(themeName);
}

/* ----------------------------------------------------------
   LAP PROGRESS — integrate forward METRES along the centreline
   (nearestOnRoad → tangent direction at the car's closest point).
   Cross the full loop once → FINISHED (win, the HUD says so).
   ---------------------------------------------------------- */
function updateLapProgress() {
  const info = nearestOnRoad(player.x, player.y);
  const t = world.tang[info.idx];
  playerRace.progress += (player.vx * t.x + player.vy * t.y) * STEP;

  const distanceToFlag = world.loopLength - playerRace.progress;
  world.remaining = distanceToFlag;

  if (playerRace.progress >= world.loopLength) {
    playerRace.finished = true;
    world.finished = true;
  }
}

/* ----------------------------------------------------------
   RENDER LOOP + fixed-step accumulator
   ---------------------------------------------------------- */
function gameFrame(now) {
  requestAnimationFrame(gameFrame);
  const dt = Math.min((now - lastTime) / 1000 || 0, 0.25);
  lastTime = now;

  if (!paused) {
    accumulator += dt;
    while (accumulator >= STEP) {
      update();
      accumulator -= STEP;
    }
  } else {
    accumulator = 0;   // don't burst-catch-up after resuming
  }

  Renderer.render();
}

/* ----------------------------------------------------------
   PAUSE / STOP — Esc or the ⏸ button. Stops the race clock
   and physics (the scene keeps rendering behind the menu).
   STOP returns you to the start screen.
   ---------------------------------------------------------- */
function showPauseMenu() {
  const el = document.getElementById("pauseMenu");
  if (el) el.style.display = "flex";
}
function hidePauseMenu() {
  const el = document.getElementById("pauseMenu");
  if (el) el.style.display = "none";
}
function setPauseBtn(on) {
  const el = document.getElementById("pauseBtn");
  if (!el) return;
  el.style.display = on ? "flex" : "none";
}
function togglePause(force) {
  if (raceState === "menu") {          // not in a race → nothing to pause
    paused = false;
    hidePauseMenu();
    return;
  }
  paused = (typeof force === "boolean") ? force : !paused;
  if (paused) showPauseMenu(); else hidePauseMenu();
}
function stopToMenu() {
  paused = false;
  hidePauseMenu();
  hideCountdown();
  setPauseBtn(false);
  raceState = "menu";
  player.prevX = player.x; player.prevY = player.y;
  showStart();
}

/* ----------------------------------------------------------
   KEYS: M = mute, R = restart (back to the countdown),
   T = cycle the world theme (day → sunset → night)
   ---------------------------------------------------------- */
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyM") Audio.toggleMute();
  if (e.code === "KeyT") cycleTheme();
  if (e.code === "Escape") togglePause();
  if (e.code === "KeyR" && raceState !== "menu") {
    paused = false;
    hidePauseMenu();
    hideStart();
    newRace();
  }
});

/* -- DEV-ONLY telemetry panel: only exists with ?dev in the URL.
       F toggles it. Shipping game has no ?dev → never active. -- */
window.__DEV = (typeof location !== "undefined") && /[?&]dev/.test(location.search || "");
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyF" && window.__DEV) {
    const el = document.getElementById("devPanel");
    if (el) el.style.display = el.style.display === "none" ? "" : "none";
  }
});

document.getElementById("playBtn").addEventListener("click", () => {
  if (!currentCar || !isUnlocked(currentCar)) { toast("Pick an unlocked car first"); return; }
  try { Audio.unlock(); } catch (err) {}   // the click is the audio gesture
  hideStart();
  newRace();
});

/* -- garage: pick cars, unlock them with coins, admin bypass -- */
document.getElementById("carRow").addEventListener("click", (e) => {
  const card = e.target.closest(".carCard");
  if (card) selectCar(card.dataset.id);
});
document.getElementById("unlockBtn").addEventListener("click", () => {
  const c = CAR_TYPES.find((x) => x.id === viewCarId);
  if (!c || c.price <= 0) return;
  if (coins < c.price) { toast("Need " + (c.price - coins).toLocaleString() + " more ¢"); return; }
  spendCoins(c.price);
  unlockCar(c.id);
  currentCar = c;
  saveGarage();
  try { Renderer.setCarPalette(currentCar.body, currentCar.trim); } catch (err) {}
  renderGarage();
  toast(c.name + " unlocked — PLAY it!");
});
document.getElementById("adminBtn").addEventListener("click", () => {
  adminUnlock();
  renderGarage();
  toast("ADMIN — all cars unlocked");
});
document.getElementById("roomBtn").addEventListener("click", () => {
  toast("Rooms + map select are coming soon");
});
document.getElementById("mapRow").addEventListener("click", (e) => {
  const chip = e.target.closest(".mapChip");
  if (chip) selectMap(chip.dataset.id);
});

document.getElementById("pauseBtn").addEventListener("click", () => togglePause());
document.getElementById("resumeBtn").addEventListener("click", () => togglePause(false));
document.getElementById("restartBtn").addEventListener("click", () => {
  paused = false; hidePauseMenu(); hideStart(); newRace();
});
document.getElementById("stopBtn").addEventListener("click", stopToMenu);

/* ----------------------------------------------------------
   LAUNCH — parked behind the start screen
   ---------------------------------------------------------- */
try { themeName = localStorage.getItem("f1racer.theme") || "day"; } catch (err) {}
if (THEME_ORDER.indexOf(themeName) < 0) themeName = "day";
try { mapId = localStorage.getItem("f1racer.map") || "stadium"; } catch (err) {}
if (!MAP_BY_ID[mapId]) mapId = "stadium";
loadGarage();                                  // coins + unlocks + chosen car
try { Renderer.setCarPalette(currentCar.body, currentCar.trim); } catch (err) {}
newRace();
raceState = "menu";
hideCountdown();
setPauseBtn(false);
showStart();
Renderer.setTheme(themeName);
Renderer.resize();
requestAnimationFrame(function first(now) {
  lastTime = now;
  gameFrame(now);
});
