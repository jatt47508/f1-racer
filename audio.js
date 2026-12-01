/* ============================================================
   audio.js — ENGINE + 0-60 MILESTONE
   ------------------------------------------------------------
   Browser rule: audio only starts after a user gesture
   (click/keypress). So we create the AudioContext lazily,
   in the "unlock" function called from input handlers.

   Engine = a sawtooth oscillator whose PITCH follows engine RPM
   (≈ how hard you press + how fast you're going). A lowpass filter
   keeps it from being harsh. 0-60 = a chirp when the car first
   crosses 60 mph (= 96.5 km/h) in a run.
   ============================================================ */

const Audio = (() => {
  let ctx = null;
  let osc = null, filter = null, gain = null;
  let muted = false;
  let milestoneDone = false;   // already chirped this run?

  /* -- lazily build the sound graph (called on first gesture) -- */
  function unlock() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    osc     = ctx.createOscillator();
    filter  = ctx.createBiquadFilter();
    gain    = ctx.createGain();

    osc.type      = "sawtooth";
    osc.frequency.value = 60;
    filter.type  = "lowpass";
    filter.frequency.value = 420;   // muffled engine, not a laser
    gain.gain.value = 0;

    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start();
  }

  /* -- per-frame engine update: rpm + throttle → pitch → vol.
         (rpm/throttle come from the real drivetrain model) -- */
  function engineTick(input, speedMps, dt, rpm, throttle) {
    if (!ctx || muted) return;

    const fr = Math.min(1, (rpm || 1) / (CAR.maxRpm || 9000));
    const freq = 55 + fr * 230;                       // idle→redline sweep
    osc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.03);

    const vol = 0.015 + (throttle || 0) * 0.045 + fr * 0.02;
    gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.05);

    // 0-60: first time we hit 60 mph (~96.5 km/h) this run
    const kmh = speedMps * 3.6;
    if (!milestoneDone && kmh >= 96.5) {
      milestoneDone = true;
      chirp();
    }
  }

  /* -- gear change blip: short pitch skip on up/down shift -- */
  function shiftTick(up) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime((up ? 520 : 320), t);
    o.frequency.exponentialRampToValueAtTime((up ? 880 : 560), t + 0.06);
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.1);
  }

  function chirp() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(820, t);
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.07);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.13);
  }

  /* -- brake squeal + wall scrape: built once, volumes ridden live -- */
  let squealOsc = null, squealGain = null;
  let noiseSrc = null, noiseGain = null, noiseFilter = null;
  let driftSrc = null, driftGain = null, driftFilter = null;
  let sfxReady = false;

  function ensureSfx() {
    if (!ctx || sfxReady) return;
    try {
      squealOsc = ctx.createOscillator();
      squealGain = ctx.createGain();
      squealOsc.type = "sine";
      squealOsc.frequency.value = 2400;
      squealGain.gain.value = 0;
      squealOsc.connect(squealGain).connect(ctx.destination);
      squealOsc.start();

      const len = Math.floor(ctx.sampleRate * 1);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;
      noiseSrc.loop = true;
      noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = "bandpass";
      noiseFilter.frequency.value = 900;
      noiseFilter.Q.value = 1.0;
      noiseGain = ctx.createGain();
      noiseGain.gain.value = 0;
      noiseSrc.connect(noiseFilter).connect(noiseGain).connect(ctx.destination);
      noiseSrc.start();

      // tyre rubber: a second noise band pitched like scrubbing rubber
      const dbuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const dh = dbuf.getChannelData(0);
      for (let i = 0; i < len; i++) dh[i] = Math.random() * 2 - 1;
      driftSrc = ctx.createBufferSource();
      driftSrc.buffer = dbuf;
      driftSrc.loop = true;
      driftFilter = ctx.createBiquadFilter();
      driftFilter.type = "bandpass";
      driftFilter.frequency.value = 1150;
      driftFilter.Q.value = 1.6;
      driftGain = ctx.createGain();
      driftGain.gain.value = 0;
      driftSrc.connect(driftFilter).connect(driftGain).connect(ctx.destination);
      driftSrc.start();

      sfxReady = true;
    } catch (err) { /* headless / no-audio: stay silent, never crash */ }
  }

  // brake squeal while the pedal is down at speed (pitch follows speed)
  function brakeTick(input, speed) {
    if (!ctx || muted) return;
    ensureSfx();
    if (!sfxReady) return;
    const t = ctx.currentTime;
    const on = input.brake && speed > 8;
    squealGain.gain.setTargetAtTime(on ? 0.016 : 0, t, 0.06);
    if (on) squealOsc.frequency.setTargetAtTime(2100 + speed * 28, t, 0.05);
  }

  // barrier scrape: grind = hiss, hard hit = harsh burst (rub 0/1/2)
  function scrapeTick(rub, speed) {
    if (!ctx || muted) return;
    ensureSfx();
    if (!sfxReady) return;
    const t = ctx.currentTime;
    noiseGain.gain.setTargetAtTime(rub === 2 ? 0.11 : rub === 1 ? 0.045 : 0, t, 0.05);
    noiseFilter.frequency.setTargetAtTime(700 + speed * 22, t, 0.08);
  }

  // drift: tyres scrubbing rubber while the slide hangs (intensity 0..1)
  function driftTick(intensity) {
    if (!ctx || muted) return;
    ensureSfx();
    if (!sfxReady) return;
    const t = ctx.currentTime;
    driftGain.gain.setTargetAtTime(intensity > 0.02 ? 0.028 + intensity * 0.10 : 0, t, 0.05);
    driftFilter.frequency.setTargetAtTime(950 + intensity * 750, t, 0.04);
  }

  function resetMilestone() { milestoneDone = false; }

  function toggleMute() {
    muted = !muted;
    if (gain) gain.gain.setTargetAtTime(muted ? 0 : 0.03, ctx ? ctx.currentTime : 0, 0.03);
    return muted;
  }

  return { unlock, engineTick, shiftTick, brakeTick, scrapeTick, driftTick, resetMilestone, toggleMute };
})();

/* -- unlock audio on ALL possible first gestures, keyboard included -- */
["pointerdown", "keydown", "touchstart"].forEach((ev) => {
  window.addEventListener(ev, () => Audio.unlock(), { once: false });
});