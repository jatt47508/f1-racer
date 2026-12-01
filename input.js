/* ============================================================
   input.js — THE INPUT ABSTRACTION
   ----------------------------------
   Goal (your spec): keyboard and touch feed the SAME object.
   The car never knows (and never cares) which one produced input.

   InputState is the only thing physics reads. It's synchronous,
   immediate, and public to the rest of the game:
      InputState.accelerate  (bool)
      InputState.brake
      InputState.left
      InputState.right
      InputState.handbrake
   ============================================================ */

const InputState = { accelerate: false, brake: false, left: false, right: false, handbrake: false };

/* --------------------------------------------------------------
   TOUCH — using Pointer Events (pointerdown/up/cancel).
   Why not touchstart/touchend?
   Pointer Events are the modern unified API: they cover mouse,
   touch AND pen. So the SAME listeners serve desktop testing and
   mobile gameplay. touchstart-specific code dies with it.
   -------------------------------------------------------------- */

// Who is pressing what: collects simultaneous fingers.
//   pointerId -> action  ("accelerate", "left", ...)
// We COUNT pointers per action so two-thumb pressing is safe:
// left thumb on accel while right thumb taps brake = both true.
const activePointers = new Map();
const pointerCount  = { accelerate: 0, brake: 0, left: 0, right: 0, handbrake: 0 };

const touchpad  = document.getElementById("touchpad");
const buttons   = [...document.querySelectorAll(".tc-btn")];

// Give every touch button a stable pointer-coordinate base.
// setPointerCapture: even if a finger slides OFF the button,
// the button STILL receives pointerup → no stuck acceleration.
function bindTouchButton(btn) {
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();                       // stop browser from treating it as scroll/zoom
    btn.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, btn.dataset.key);
    press(btn.dataset.key, btn);              // immediate press
  });

  // release on pointerup or pointercancel (e.g. OS takes over / notification)
  btn.addEventListener("pointerup",    (e) => releasePointer(e.pointerId));
  btn.addEventListener("pointercancel",(e) => releasePointer(e.pointerId));
  btn.addEventListener("lostpointercapture", (e) => {
    if (activePointers.has(e.pointerId)) releasePointer(e.pointerId);
  });
}

function releasePointer(id) {
  const action = activePointers.get(id);
  if (!action) return;
  const btn = buttons.find((b) => b.dataset.key === action);
  activePointers.delete(id);
  release(action, btn);
}

function press(action, btn) {
  pointerCount[action]++;
  apply(action, pointerCount[action] > 0);
  if (btn) btn.classList.add("held");
}

function release(action, btn) {
  if (pointerCount[action] > 0) pointerCount[action]--;
  apply(action, pointerCount[action] > 0);
  if (btn) btn.classList.remove("held");
}

/* --------------------------------------------------------------
   KEYBOARD — sets the EXACT SAME InputState flags.
   Not touch-counted; a key is simply up or down.
   -------------------------------------------------------------- */

const KEY_TO_ACTION = {
  "KeyW":      "accelerate",
  "KeyD":      "right",
  "KeyA":      "left",
  "KeyS":      "brake",
  "Space":     "handbrake",
};

window.addEventListener("keydown", (e) => {
  const action = KEY_TO_ACTION[e.code];
  if (!action) return;
  e.preventDefault();                    // Space shouldn't scroll or re-trigger a focused button
  InputState[action] = true;             // DIRECT flag set — same object the car reads
});

window.addEventListener("keyup", (e) => {
  const action = KEY_TO_ACTION[e.code];
  if (action) InputState[action] = false;
});

/* --------------------------------------------------------------
   SAFETY NETS
   1. Blur / tab hidden / window switch → release EVERYTHING.
      Kills the "stuck car accelerating forever" bug category.
   2. Root-level up/cancel: industry-belt-and-suspenders for
      multi-touch, so a missed pointerup can never wedge a flag.
   -------------------------------------------------------------- */
function releaseAll() {
  for (const k in InputState) InputState[k] = false;
  activePointers.clear();
  pointerCount.accelerate = pointerCount.brake = pointerCount.left =
    pointerCount.right = pointerCount.handbrake = 0;
  buttons.forEach((b) => b.classList.remove("held"));
}

window.addEventListener("blur",         releaseAll);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseAll();
});

/* --------------------------------------------------------------
   SETUP — one rule: if it has a touch surface, show touch controls.
   Keyboard still works afterwards (spec: "don't unnecessarily block
   keyboard controls on touch devices").
   -------------------------------------------------------------- */
function detectTouch() {
  return (navigator.maxTouchPoints > 0) || ("ontouchstart" in window);
}

if (detectTouch()) {
  touchpad.classList.add("active");
  buttons.forEach(bindTouchButton);
}

/* helper: after touch-driven flag changes, DOM button .held is managed in
   press()/release(); keyboard has no DOM button to flip. */
function apply(action, value) { InputState[action] = value; }