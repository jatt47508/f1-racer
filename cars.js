/* ============================================================
   cars.js — THE GARAGE: 5 cars, coins, unlocks.
   ------------------------------------------------------------
   · currentCar drives the handling (car.js reads its `phys`
     tier overrides — see car.js for what each param means).
   · carUnlocked / coins persist in localStorage, so progress
     survives a reload.
   · BAGGER is the free starter: slow, forgiving, lots of grip
     margin to learn mistakes on. Earn coins to unlock the rest.
   ============================================================ */

const CAR_TYPES = [
  {
    id: "bagger", name: "BAGGER", tag: "slow, but predictable", price: 0,
    body: "#6a6966", trim: "#33322f",
    desc: "No pace, but honest and willing — clean lines still win races. It simply cannot generate the speed of the better cars.",
    stats: { spd: 1, acc: 2, grip: 3, brk: 2, steer: 3 },
    phys: {
      maxSpeed: 66, accel: 9.8, brakeForce: 30,
      grip: 14.5, steerRate: 8.5, steerGain: 1.00,
      stability: 0.45, steerRackRef: 5.5, maxSteer: 0.66,
    },
  },
  {
    id: "wolf", name: "WOLF", tag: "great control, lacks speed", price: 1200,
    body: "#eef0f2", trim: "#d42a2a",
    desc: "The control king — superb grip and braking, predictable cornering. Slower on straights; it wins on corner exit and clean lines.",
    stats: { spd: 2, acc: 3, grip: 5, brk: 4, steer: 4 },
    phys: {
      maxSpeed: 71, accel: 10.8, brakeForce: 35,
      grip: 17.0, steerRate: 9.0, steerGain: 1.00,
      stability: 0.30, steerRackRef: 5.5, maxSteer: 0.64,
    },
  },
  {
    id: "strike", name: "STRIKE", tag: "fast & powerful, respect it", price: 3500,
    body: "#1c4f9c", trim: "#e8e8e8",
    desc: "Big straight-line pace, but less forgiving than WOLF. Brake early, roll the throttle: carry too much speed in and it slides wide.",
    stats: { spd: 4, acc: 4, grip: 3, brk: 3, steer: 3 },
    phys: {
      maxSpeed: 76, accel: 13.0, brakeForce: 32,
      grip: 15.2, steerRate: 7.6, steerGain: 0.92,
      stability: 0.24, steerRackRef: 5.0, maxSteer: 0.60,
    },
  },
  {
    id: "ghost", name: "GHOST", tag: "fast + capable, demands precision", price: 6500,
    body: "#131418", trim: "#2ee65a",
    desc: "Genuinely fast in every measure. Corners arrive much sooner, so braking points and racing lines must be right — overshoot here and you lose it.",
    stats: { spd: 4, acc: 4, grip: 4, brk: 4, steer: 4 },
    phys: {
      maxSpeed: 79, accel: 13.6, brakeForce: 37,
      grip: 16.8, steerRate: 7.8, steerGain: 0.95,
      stability: 0.20, steerRackRef: 4.8, maxSteer: 0.62,
    },
  },
  {
    id: "titan", name: "TITAN", tag: "insane performance, no free lunch", price: 10000,
    body: "#c89813", trim: "#16161c",
    desc: "The ultimate reward — huge grip, huge brakes, huge speed. But every mistake happens faster: at its operating speed there is simply no time to react.",
    stats: { spd: 5, acc: 5, grip: 5, brk: 5, steer: 4 },
    phys: {
      maxSpeed: 82, accel: 14.6, brakeForce: 39,
      grip: 17.6, steerRate: 8.2, steerGain: 1.00,
      stability: 0.16, steerRackRef: 4.6, maxSteer: 0.60,
    },
  },
];

/* ----- progression state (persisted) ----- */
let currentCar = null;      // a CAR_TYPES entry
let carUnlocked = {};       // id -> true
let coins = 0;

function loadGarage() {
  try {
    const raw = localStorage.getItem("f1racer.garage");
    if (raw) {
      const g = JSON.parse(raw);
      if (g && typeof g === "object") {
        if (g.carUnlocked) carUnlocked = g.carUnlocked;
        if (isFinite(g.coins) && g.coins >= 0) coins = Math.floor(g.coins);
      }
    }
    const saved = localStorage.getItem("f1racer.car");
    currentCar = CAR_TYPES.find((c) => c.id === saved) || CAR_TYPES[0];
    carUnlocked[CAR_TYPES[0].id] = true;          // the starter is always yours
  } catch (err) {
    carUnlocked = {}; carUnlocked[CAR_TYPES[0].id] = true; coins = 0; currentCar = CAR_TYPES[0];
  }
}

function saveGarage() {
  try { localStorage.setItem("f1racer.garage", JSON.stringify({ carUnlocked, coins })); } catch (err) {}
  try { localStorage.setItem("f1racer.car", currentCar.id); } catch (err) {}
}

function addCoins(n) { coins += Math.max(0, Math.floor(n)); saveGarage(); }
function spendCoins(n) { coins -= Math.min(coins, Math.max(0, Math.floor(n))); saveGarage(); }
function unlockCar(id) { carUnlocked[id] = true; saveGarage(); }
function isUnlocked(c) { return !!carUnlocked[c.id]; }

/* dev bypass: unlock everything without earning it */
function adminUnlock() {
  for (const c of CAR_TYPES) carUnlocked[c.id] = true;
  saveGarage();
}

/* the starter car, always available fresh */
function ensureStarter() { carUnlocked[CAR_TYPES[0].id] = true; }