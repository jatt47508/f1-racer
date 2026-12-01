/* ============================================================
   car.js — LIGHTWEIGHT ARCADE × SIMCADE HANDLING  (SI: m, s)
   ------------------------------------------------------------
   PGR / Forza / GRID-style feel, tiny and tunable:

     steering  → constant lateral-g "intent" (predictable radii,
                 never twitchy at speed, easy at low speed)
     grip      → velocity is pulled toward the heading, capped
                 by a grip limit that FADES progressively with
                 slip angle (no binary 100% → 0% → spin)
     slip      → over-driving a corner builds slip smoothly;
                 counter-steer flips the yaw moment directly
     stability → a gentle self-aligning torque only while
                 sliding — mistakes recover, counter-steer wins
     brake     → strong, and hard braking while turning sheds
                 a little grip (trail-braking matters)
     handbrake → rear grip cut + mild scrub = intentional drift
                 that snaps back when you release
     physics   → F = m·a on velocity, heading integrated from
                 steering; no tire temp/wear, no suspension,
                 no differential, no aero maps. Nothing opaque.

   Tuning = a handful of per-car params (cars.js `phys`):
     maxSpeed  — top speed (m/s; also scales drag)
     accel     — flat-out thrust (m/s²)
     brakeForce— brake decel (m/s²)
     grip      — lateral-g limit (m/s²); higher = more corner speed
     steerRate — how fast the wheel reaches full lock (/s)
     steerGain — steering authority vs grip (0.85–1.05)
     stability — slide auto-alignment (0 = raw, 0.5 = cushioned)
   ============================================================ */

const PHYSICS_TICK = 1 / 20;

class Car {
  constructor(x, y, heading = 0) {
    this.x = x;
    this.y = y;
    this.heading = heading;    // radians → world
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;            // m/s (|velocity|)
    this.wheelSpin = 0;        // radians, visual only

    /* --- vehicle state (shown by the ?dev telemetry panel) --- */
    this.rpm = CAR.idleRpm;
    this.gear = 1;             // 1..6 (display: R when reversing)
    this._lastGear = 1;
    this.throttle = 0;         // 0..1 ramped
    this.pedal = 0;            // 0..1 brake pedal ramped
    this.steerAngle = 0;       // rad, front wheels (0.5 * lock ≈ ~40°)
    this.yawRate = 0;          // rad/s
    this.reversing = false;
    this.shiftUp = false; this.shiftDown = false;   // one-shot flags (audio)

    /* --- telemetry snapshot (dev panel only; honest numbers) --- */
    this.engineTorque = 0; this.driveForce = 0;
    this.FxF = 0; this.FxR = 0; this.FyF = 0; this.FyR = 0;
    this.downforce = 0; this.FzF = 0; this.FzR = 0;
    this.ax = 0; this.ay = 0; this.slipLong = 0;

    /* --- FX / HUD contract (unchanged consumers) --- */
    this.slip = 0;             // rad slide angle (drift tag, smoke, sound)
    this.wallCd = 0;
    this.wallRub = 0;
    this.wallNX = 0; this.wallNY = 0;
    this.puffCd = 0;

    /* --- handbrake press edge (tail-kick seeding) --- */
    this._hbOld = false;          // was the brake held last tick?
    this._kick = 0;               // lateral kick being applied for this press
    this._kPar = false;           // alternates dead-straight pull direction
    this._kBur = 0;               // remaining yaw-burst time for a pull

    /* --- hard-brake press edge (high-speed "skate" for fast tiers) --- */
    this._brOld = false;          // was hard braking active last tick?
    this._brPar = false;          // alternates dead-straight brake-dart side
  }

  update(dt, input) {
    const T = (typeof currentCar === 'object' && currentCar && currentCar.phys) ? currentCar.phys : null;
    const P = (k) => (T && T[k] != null ? T[k] : CAR[k]);

    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const u = this.vx * fx + this.vy * fy;      // body-forward speed
    const v = -this.vx * fy + this.vy * fx;     // body-lateral speed
    const vRef = Math.max(0.001, Math.abs(u));

    /* ---------------- 1 · pedals (ramped taps) ---------------- */
    const thrRef = input.accelerate ? 1 : 0;
    const brkRef = input.brake ? 1 : 0;
    this.throttle += (thrRef - this.throttle) * Math.min(1, dt * (thrRef > this.throttle ? 8 : 14));
    this.pedal += (brkRef - this.pedal) * Math.min(1, dt * (brkRef > this.pedal ? 9 : 16));

    /* ---------------- 2 · steering (angle, eased) ---------------- */
    let steerIn = (input.left ? 1 : 0) + (input.right ? -1 : 0);
    if (this.reversing) steerIn = -steerIn;
    const maxSteer = P('maxSteer');
    const target = this.speed > CAR.steerMinSpeed ? steerIn * maxSteer : 0;
    this.steerAngle += (target - this.steerAngle) * Math.min(1, dt * P('steerRate'));
    const steerN = clamp(this.steerAngle / maxSteer, -1, 1);
    const rackFrac = Math.min(1, vRef / P('steerRackRef'));

    /* ---------------- 3 · longitudinal intent ---------------- */
    let uAcc = 0;                       // thrust
    let uB = 0;                         // brake / engine / drag decel
    const atRest = Math.abs(u) < CAR.reverseLock;   // near-stopped band
    if (this.reversing && brkRef > 0) {
      // already drifting backward: the brake pedal keeps you reversing
      uAcc = -P('revAccel');
    } else if (!this.reversing && atRest && brkRef > 0) {
      // holding the brake from a standstill rolls into REVERSE
      uAcc = -P('revAccel');
    } else {
      uAcc = this.throttle * P('accel');
      if (u > 0.6 && this.pedal > 0.02) {
        // bite, don't stomp through zero: cap the per-tick brake step so
        // the car eases to a stop instead of flicking into reverse
        uB = -Math.min(this.pedal * P('brakeForce'), u * 0.6 / dt);
      } else if (u > 0.0 && this.pedal > 0.02) {
        // last wall-never-zero creep: carry the brake ALL the way down to
        // a true rest (drop the stick-at-1 km/h dead zone that previously
        // kept the car on a rolling crawl and out of reach of REVERSE)
        uB = -Math.min(this.pedal * P('brakeForce'), u / dt);
      } else if (thrRef === 0 && brkRef === 0 && Math.abs(u) > 0.03) {
        // coasting rolls gently to a halt in EITHER direction (engine brake)
        const roll = Math.min(P('engineBrake'), Math.abs(u) / dt);
        uB = u < 0 ? roll : -roll;
      }
    }
    // aero/rolling drag (quadratic → scales with maxSpeed, sharp plateau)
    const k2 = P('accel') / (P('maxSpeed') * P('maxSpeed'));
    const drag = -(k2 * vRef * vRef + 0.015 * vRef) * (u < 0 ? -1 : 1);

    // longitudinal slip for telemetry: thrust over ~grip = wheel-spin,
    // brake demand over ~grip = lock-up
    const longGrip = P('grip') * 0.95;
    this.slipLong = Math.max(0, Math.max(Math.abs(uAcc), Math.abs(uB)) / longGrip - 1);

    /* ---------------- 4 · lateral grip (progressive loss) ---------------- */
    const alpha = Math.atan2(v, vRef);                 // slide angle (rad)
    const hb = input.handbrake && vRef > CUR_HB;       // handbrake hold

    // HANDBRAKE "EDRIFT": pressing it is a REAL handbrake — a fresh pull
    // kicks the tail out (seeded lateral impulse, sized by speed and the
    // direction you were steering; dead-straight pulls alternate sides so
    // you can still start a slide and catch it), the rear grip cut then
    // holds the slide, and releasing snaps the grip back → clean catch.
    let kick = 0, yawBurst = 0, kickSign = 0;
    if (hb && !this._hbOld) {
      let s = steerIn > 0.05 ? 1 : steerIn < -0.05 ? -1
        : (this.steerAngle > 0.04 ? 1 : this.steerAngle < -0.04 ? -1 : 0);
      if (s === 0 && Math.abs(v) > 0.25) s = v > 0 ? 1 : -1;   // deepen any tiny slide
      if (s === 0) { this._kPar = !this._kPar; s = this._kPar ? 1 : -1; }
      kickSign = s;
      kick = s * Math.min(2.1, 0.9 + vRef * 0.035);
      this._kBur = 0.12;   // yaw authority burst → the kick becomes a slide, not a twitch
    }
    this._hbOld = hb;
    if (this._kBur > 0 && hb) {
      yawBurst = -kickSign * Math.min(0.55, this._kBur * 6);
      this._kBur -= dt;
    } else {
      this._kBur = 0;
    }

    // HIGH-SPEED BRAKE SLIDE (fast tiers only): these cars are quick enough
    // that heavy braking unloads the rear — the chassis "skates" on the
    // tarmac as a result. Steamrollered by tier = car's top speed (bagger
    // stays rock-solid, the mid-high cars get it gently, ghost/titan get it
    // full) and by pace (braking under ~115 km/h is still dead clean).
    const skidTier = clamp((P('maxSpeed') - CAR.skidTierMin) / 6, 0, 1);
    const skidPace = clamp((vRef - CAR.skidOn) / CAR.skidRamp, 0, 1);
    const brK = skidTier * skidPace * this.pedal;

    // straight-line braking at pace: a one-shot skate-dart (a real F1 "dart
    // under brakes") — a small lateral step the instant the brakes bite
    // hard, so even a pure brake press feels the car fight back a little.
    let brakeKick = 0;
    const brHard = this.pedal > 0.55 && vRef > CAR.skidOn && skidTier > 0.05;
    if (brHard && !this._brOld && Math.abs(v) < 1.2) {
      let bs = steerIn > 0.05 ? -1 : steerIn < -0.05 ? 1
        : (this.steerAngle > 0.04 ? -1 : this.steerAngle < -0.04 ? 1 : 0);
      if (bs === 0) { this._brPar = !this._brPar; bs = this._brPar ? 1 : -1; }
      brakeKick = bs * Math.min(2.2, 0.9 + vRef * 0.022);
    }
    this._brOld = brHard;

    // GRIP-BOUNDED yaw: the wheels can only turn the car as hard as the
    // tires allow. Over-commit and the nose simply stops following —
    // that is a clean understeer, not a snap spin.
    const gripAvail = P('grip') * gripFall(alpha, P('gripFall'))
                    * (1 - CAR.brakeGripPen * this.pedal - 0.14 * brK);
    let aLatInt = steerN * gripAvail * P('steerGain');
    aLatInt *= rackFrac;
    let yawRate = aLatInt / Math.max(vRef, 1.2);
    yawRate = clamp(yawRate + yawBurst, -P('maxYaw'), P('maxYaw'));   // rad/s safety cap

    // HANDBRAKE: the demand stays full while only the velocity-correction
    // cap is cut — heading keeps turning, the tail stops following → a
    // real drift angle. Release and the grip cap returns → clean catch.
    // DEEP-SLIDE RECOVERY (no handbrake, slip past ~17°): correction runs
    // hotter than normal so mistakes bleed off into a straight car.
    const cap = hb ? gripAvail * CAR.handGripK
                   : (Math.abs(alpha) > 0.30 ? P('grip') * CAR.recoverK : gripAvail);
    // velocity→heading alignment: stiff while slow (small, tidy slip); the
    // faster the car the more the velocity is allowed to CARRY — so the
    // chassis visibly slides across the asphalt and you have to manage it,
    // instead of the nose snapping wherever you point (that point-and-shoot
    // "instant turn" feel). Above ~86 km/h the slide ramps up smoothly;
    // on top of that a HARD steering demand at speed loosens the tail a
    // little more. Handbrake cuts it in half so a pull really hangs out.
    let latKv = P('latK') * Math.max(1, CAR.latRef / Math.max(vRef, 4));
    const hiFrac = clamp((vRef - CAR.driftOn) / CAR.driftRamp, 0, 1);
    latKv *= 1 - CAR.driftMax * hiFrac;
    if (vRef > 22) latKv /= 1 + Math.min(4, Math.abs(yawRate)) * 0.9;
    if (brK > 0) latKv /= 1 + 1.5 * brK;   // braking at pace → tail lags → braked turns step out
    if (hb) latKv *= 0.55;
    const vCorr = clamp(-v * latKv, -cap, cap);

    // handbrake scrubs a little speed (drift keeps most momentum)
    if (hb) uB -= CAR.handDrag;

    /* ---------------- 5 · heading + integration ---------------- */
    // gentle slide-only self-alignment; releases when the tail straightens
    const slid = clamp((Math.abs(alpha) - 0.12) / 0.5, 0, 1);
    const dHead = (yawRate - P('stability') * clamp(alpha, -1.2, 1.2) * slid) * dt;

    const u1 = u + (uAcc + uB + drag) * dt + this.yawRate * v * dt;   // +ω·v: frame rotation
    const v1 = v + vCorr * dt - this.yawRate * u * dt + kick + brakeKick;   // −ω·u: slip source
    this.yawRate = dHead / dt;
    this.heading += dHead;
    const cn = Math.cos(this.heading), sn = Math.sin(this.heading);
    this.vx = u1 * cn - v1 * sn;
    this.vy = u1 * sn + v1 * cn;
    this.speed = Math.hypot(this.vx, this.vy);
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this.ax = (u1 - u) / dt;
    this.ay = (v1 - v) / dt;
    this.slip = Math.abs(alpha);

    /* ---------------- 6 · reverse state ---------------- */
    if (u1 < -CAR.reverseLock) this.reversing = true;
    else if (u1 > CAR.reverseLock) this.reversing = false;

    /* ---------------- 7 · fake driveline (display + audio) ---------------- */
    this.gearCycle(P('maxSpeed'));
    this.telemetry(P, uAcc, uB, vCorr);
  }

  /* simple speed→gear + rising/falling RPM bands for the HUD + engine pitch */
  gearCycle(maxSpeed) {
    const u = this.vx * Math.cos(this.heading) + this.vy * Math.sin(this.heading);
    const frac = clamp(Math.abs(u) / (maxSpeed || 1), 0, 0.985);
    const gears = 6, band = 1 / gears;
    const g = Math.min(gears, 1 + Math.floor(frac / band + 1e-9));
    this.shiftUp = this.shiftDown = false;
    if (g !== this._lastGear) { this.shiftUp = g > this._lastGear; this.shiftDown = g < this._lastGear; this._lastGear = g; }
    this.gear = g;
    if (Math.abs(u) < 1.6) {
      this.rpm = Math.min(this.rpm + CAR.revRate * STEP_RATE * (0.35 + 0.65 * this.throttle), CAR.maxRpm * (0.6 + 0.35 * this.throttle));
    } else {
      const bandFrac = clamp((frac % band) / band, 0, 1);
      this.rpm = CAR.idleRpm + (CAR.maxRpm - CAR.idleRpm) * (0.5 + 0.5 * bandFrac);
    }
  }

  /* plausible numbers for the ?dev overlay (not part of the model) */
  telemetry(P, uAcc, uB, vCorr) {
    const m = P('mass');
    const driveU = uAcc > 0 ? uAcc : 0;
    this.driveForce = m * driveU;
    const Rg = this.gear > 0 ? CAR.gearbox.final * CAR.gearbox.ratios[Math.min(CAR.gearbox.ratios.length - 1, this.gear - 1)] : 1;
    this.engineTorque = this.driveForce ? this.driveForce * CAR.tireRadius / Rg : 0;

    const longT = m * (uAcc + uB);
    this.FxF = longT * 0.45; this.FxR = longT * 0.55;
    const latN = m * vCorr;
    this.FyF = latN * 0.55; this.FyR = latN * 0.45;

    const v = this.speed;
    this.downforce = 0.5 * CAR.airDensity * (P('downClA') || CAR.downClA) * v * v;
    const W = m * CAR.g;
    const frF = CAR.b / CAR.L;
    this.FzF = Math.max(W * 0.05, W * frF - m * this.ax * CAR.hCoG / CAR.L + this.downforce * (1 - CAR.aeroBal));
    this.FzR = Math.max(W * 0.05, W * (1 - frF) + m * this.ax * CAR.hCoG / CAR.L + this.downforce * CAR.aeroBal);
  }
}

/* --- progressive grip falloff: 1 at tiny slip, smooth decay beyond ~8° --- */
function gripFall(alpha, k) {
  return 1 / (1 + k * alpha * alpha);
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/* ============================================================
   TUNING — baseline stock vehicle; per-car overrides in cars.js
   ============================================================ */
const CAR = {
  maxSpeed: 73,           // m/s (≈263 km/h) — also sets top via aero drag
  accel: 11.5,            // m/s² flat-out thrust
  brakeForce: 34,         // m/s² brake decel
  grip: 16.2,             // lateral-g limit (corner speed = √(grip·R))
  steerRate: 8.0,         // /s eases the wheel to full lock
  steerGain: 0.95,        // steering authority as a fraction of grip
  stability: 0.30,        // slide self-alignment (0 = raw, 0.5 = cushioned)
  steerRackRef: 5.5,      // m/s below which steering softens (parking ease)
  maxYaw: 3.2,            // rad/s steering/yaw ceiling (no teleport-spins)
  maxSteer: 0.64,         // rad full lock (display/steering scale)
  steerMinSpeed: 1.2,

  gripFall: 6.0,          // slip-angle falloff steepness (progressive loss)
  latK: 5.8,              // /s velocity→heading alignment rate. LOW on purpose:
                          //   velocity may NOT instantly snap to the heading —
                          //   it keeps flowing where it was for a beat, grip
                          //   progressively persuades it back (car has mass).
  latRef: 12,             // m/s: below this the alignment is stiff (slow corners
                          //   stay planted); above it the car "gets long" and
                          //   the natural slip grows with speed.
  driftOn: 24,            // m/s (≈86 km/h): from here a slide starts building
                          //   on the asphalt — the faster the car, the more the
                          //   whole chassis slides and needs managing.
  driftRamp: 26,          // m/s: speed span over which that slide ramps to full
  driftMax: 0.45,         // max extra looseness at top speed (0 = none, 1 = very)
  recoverK: 1.9,          // ×grip lateral correction once deeply slid
  brakeGripPen: 0.12,     // fraction of grip lost while hard-braking (small:
                          //   braking settles a slide via speed, not magic)
  skidTierMin: 68,        // m/s top-speed gate for brake-driven sliding: cars
                          //   slower than ~245 km/h (bagger) stay rock-solid
                          //   under brakes; wolf is gently live; strike/ghost/
                          //   titan skate full — all "due to insane speed".
  skidOn: 32,             // m/s (≈115 km/h): braking above this starts the slide
  skidRamp: 22,           // m/s: pace span; full brake-slide by ~194 km/h
  handGripK: 0.30,        // handbrake rear grip cut (intentional drift)
  handDrag: 2.6,          // m/s² extra scrub while handbraking

  engineBrake: 3.0,       // m/s² coasting decel
  revAccel: 3.0,          // m/s² reverse thrust
  reverseLock: 0.45,      // m/s: below this the brake rolls the car into reverse
  maxRpm: 9000, idleRpm: 1100, revRate: 5200,

  gearbox: { final: 3.4, ratios: [3.20, 2.42, 1.90, 1.52, 1.24, 1.00] },
  tireRadius: 0.33,
  mass: 820, g: 9.81, L: 3.6, a: 1.98, b: 1.62, hCoG: 0.30,
  trackW: 1.4,
  downClA: 2.0, aeroBal: 0.54, airDensity: 1.2,
};

/* -- handbrake engage speed -- */
const CUR_HB = 5.5;

/* -- car's half-width (metres), used by keepOnRoad. -- */
const CAR_R = 1.2;

/* -- physics step used by gearCycle RPM spool -- */
const STEP_RATE = PHYSICS_TICK;