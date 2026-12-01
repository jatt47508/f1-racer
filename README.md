<div align="center">

<img src="assets/banner.svg" alt="F1 Racer — a 3D browser racing game" width="100%">

<br>

**A real 3D circuit racer in one browser tab.**<br>
Six tracks. Five cars. A garage full of things you cannot afford yet. One lap to prove you deserve them.

[![Play now](https://img.shields.io/badge/▶_PLAY_NOW-jatt47508.github.io%2Ff1--racer-ff4b2b?style=for-the-badge)](https://jatt47508.github.io/f1-racer/)
[![WebGL](https://img.shields.io/badge/WebGL-Three.js-2ea44f?style=flat-square)](https://threejs.org/)
[![Tracks](https://img.shields.io/badge/tracks-6-ffb02c?style=flat-square)](#-the-tracks)
[![Cars](https://img.shields.io/badge/cars-5-1c4f9c?style=flat-square)](#-the-garage)
[![Mobile ready](https://img.shields.io/badge/mobile-touch%20controls-purple?style=flat-square)](#-controls)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow?style=flat-square)](LICENSE)

</div>

---

## 🏁 The pitch

https://jatt47508.github.io/f1-racer/

You start with a **BAGGER** — slow, honest, and completely unbothered by your
ambitions. Finish races, bank coins, unlock the **WOLF**, the **STRIKE**, the
**GHOST**, and eventually the **TITAN**. Every car changes how the car behaves,
not just how it looks.

The physics are 2D. The world is real 3D. That is the trick: a tight, readable
handling model underneath, and a Three.js circuit on top with kerbs, pit
buildings, grandstands, tyre walls, and a sky that changes with `T`.

> **No build step. No npm. No server required.** The whole game is nine source
> files and a bundled copy of Three.js. Open `index.html` and drive.

```text
███████╗ ██╗   ██████╗  █████╗  ██████╗███████╗██████╗ 
██╔════╝███║   ██╔══██╗██╔══██╗██╔════╝██╔════╝██╔══██╗
█████╗  ╚██║   ██████╔╝███████║██║     █████╗  ██████╔╝
██╔══╝   ██║   ██╔══██╗██╔══██║██║     ██╔══╝  ██╔══██╗
██║      ██║   ██║  ██║██║  ██║╚██████╗███████╗██║  ██║
╚═╝      ╚═╝   ╚═╝  ╚═╝╚═╝  ╚═╝ ╚═════╝╚══════╝╚═╝  ╚═╝
```

---

## 📸 Screenshots

<div align="center">

| The garage | On track |
|---|---|
| <img src="assets/menu.jpg" alt="F1 Racer garage and car selection" width="420"> | <img src="assets/race.jpg" alt="F1 Racer 3D gameplay" width="420"> |
| Pick a car. Pick a track. | Commit to the corner. |

</div>

---

## 🎮 Controls

### Keyboard

| Key | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / reverse |
| `A` / `D` / `←` / `→` | Steer |
| `Space` | Handbrake — real drift, not a magic button |
| `T` | Theme: **day → sunset → night** |
| `R` | Restart the race |
| `M` | Mute / unmute |
| `Esc` | Pause / resume |

### Touch

A thumb-friendly overlay appears on phones and tablets:

- **Left thumb** — steer
- **Right thumb** — throttle, brake, handbrake
- Pinch-zoom, pull-to-refresh, long-press menus, and text selection are disabled
  while racing.

---

## 🏎️ The garage

| Car | Price | Personality |
|---|---|---|
| **BAGGER** | Free | Slow, forgiving, lots of grip margin. The honest starter. |
| **WOLF** | 1,200 | Grip and braking king. Wins on corner exit, loses on straights. |
| **STRIKE** | 3,500 | Big straight-line pace, less forgiving. Brake early. |
| **GHOST** | 6,500 | Fast everywhere. Corners arrive much sooner than you expect. |
| **TITAN** | 10,000 | Insane performance, zero free lunch. Mistakes happen faster than you can react. |

**Coins** are earned by finishing races — **150** for a finish, **350** for a new
best. Unlocks and coins persist in `localStorage`, so progress survives a reload.

There is also a small **admin** button on the garage screen that unlocks
everything. It is a development shortcut, not a secret ending.

---

## 🗺️ The tracks

| Track | Character |
|---|---|
| **STADIUM** | The classic: long straights, two big sweepers, pit building and grandstand. |
| **OVAL** | Short high-speed bowl. Flat-out, side by side, nowhere to hide. |
| **FIGURE-8** | A true self-crossing lemniscate. You drive over the other arm at the crossover. |
| **TWIST** | A winding three-lobe clover. Apex after apex after apex. |
| **STUNT** | A tight twisty loop with tyre-stack obstacles. Brake and swerve. |
| **AIRPORT** | Wide runways, ramps, and the drift arena. This is where the **DRIFT** score lives. |

### Drift competition

On the **AIRPORT** track, a slide past **10°** starts scoring. Hold a clean drift
for a second to chain the multiplier — up to **×9**. Grind a wall or spin, and the
chain dies. Your best drift score is saved per map.

---

## ✨ What's in the box

| | Feature |
|---|---|
| 🏎️ | **Five cars with real handling differences** — speed, grip, brakes, steering, stability. |
| 🗺️ | **Six circuits** built from one shared centreline model, including a figure-8 and an obstacle slalom. |
| 🧠 | **Honest physics** — progressive grip falloff, slip angle, handbrake drift, deep-slide recovery, wall collisions. |
| 👻 | **Ghost replay** — your best lap is recorded at 20 Hz and replayed beside you, per track. |
| 🌇 | **Three worlds** — day, sunset, and night lighting and palettes. |
| 🏁 | **Race flow** — garage → countdown → racing → finish → restart. |
| ⏸️ | **Pause menu** — resume, restart, stop, mute. |
| 🪙 | **Coins and unlocks** — finish races to afford the next car. |
| 📱 | **Touch controls** — pointer events, multi-touch, no sticky buttons. |
| 🔊 | **Synthesized audio** — engine note, tyre scrub, countdown chirps, finish sting. No audio files. |
| 🛟 | **WebGL fallback** — if 3D cannot start, the HUD and timers still run instead of crashing. |
| 💾 | **Local only** — best times, drift scores, coins, car choice, and theme in `localStorage`. No accounts, no telemetry. |

---

## 🚀 Run it locally

```bash
git clone https://github.com/jatt47508/f1-racer.git
cd f1-racer
```

**Option A — double-click `index.html`.** Done.

**Option B — serve it (recommended for phones on your LAN):**

```bash
python -m http.server 8080
```

Open <http://localhost:8080>. On your phone, open
`http://<your-computer-ip>:8080` while on the same Wi-Fi.

> Three.js is bundled as `three.min.js`. There is nothing to install and nothing
> to compile.

---

## 🔧 Under the hood

```text
f1-racer/
├─ index.html      # shell: canvas, garage, HUD, pause menu, touch pad
├─ style.css       # layout, garage, HUD, pause overlay, mobile lockdown
├─ game.js         # conductor: fixed 20 Hz logic, race flow, garage, drift
├─ car.js          # car physics: grip, slip, steering, handbrake, collisions
├─ cars.js         # five car definitions, coins, unlocks, persistence
├─ map.js          # six circuits, kerbs, walls, scenery, obstacles
├─ renderer.js     # Three.js renderer: meshes, camera, sky, lights, themes
├─ input.js        # keyboard + pointer events → one InputState object
├─ audio.js        # WebAudio engine note, tyre scrub, countdown, finish
└─ three.min.js    # bundled Three.js runtime
```

### The three ideas that make it work

1. **2D physics, 3D presentation.** `car.js`, `map.js`, and `game.js` know nothing
   about meshes. `renderer.js` turns their world into GPU geometry. The handling
   stays readable; the view gets to be dramatic.
2. **One input object.** Keyboard and touch both write to the same `InputState`.
   The car never knows which one you used.
3. **One world object.** Every track is a sampled centreline. Collision, lap
   progress, kerbs, and rendering all read the same geometry, so a new map is
   just a new centreline.

<details>
<summary><strong>🤓 Nerdy details (open if you like numbers)</strong></summary>

- Physics runs at a fixed **20 Hz**; rendering runs at display refresh rate.
- Each centreline is resampled to evenly spaced points; sample 0 is rotated to a
  sensible start/finish straight.
- Collision uses the distance to the centreline against `halfW`; walls push the
  car back instead of teleporting it.
- The STUNT map adds tyre-stack obstacles queried by `hitsObstacles()`.
- The AIRPORT map widens the road to 44 m for the drift arena.
- The camera is a low chase cam with lag, so slides visibly swing the car before
  the lens catches up.
- Ghost samples are `[x, y, heading]` at 20 Hz, stored per map.
- The renderer maps world `(x, y, height)` to Three.js `(x, height, -y)`.

</details>

---

## 🛠️ Roadmap

The game is playable and content-rich, but it is still growing:

- [ ] **Real rooms** — the garage has a "Create Room" button, currently a
      placeholder. Online multiplayer is the next big feature.
- [ ] **More tracks** — city, coastal, and night-rain layouts
- [ ] **Weather** — rain, wet grip, spray, and wipers
- [ ] **Car tuning** — gearing, downforce, tyre pressure
- [ ] **Sector timing** — splits and delta to your best
- [ ] **Replay export** — share a lap as a file or clip
- [ ] **Leaderboards** — optional, privacy-friendly, no accounts
- [ ] **Gamepad support** — because triggers feel better than keys
- [ ] **Accessibility** — colour-blind palettes and remappable controls
- [ ] **Better audio** — layered engine, wind, richer tyre model

Have an idea? Open an issue with the `enhancement` label.

---

## 🧪 Known quirks

- The **admin** button unlocks every car. It is intentional.
- The **Create Room** button is a placeholder and currently shows a toast.
- `localStorage` must be enabled for coins, best times, ghosts, and drift scores
  to persist.
- WebGL is required for the 3D view. The game falls back to a stub renderer, but
  you will want a real GPU for the full experience.
- The handbrake is intentionally slidey. That is the point.

---

## 🤝 Contributing

This is a personal project, but pull requests are welcome. Keep the spirit:

- **No build step.** If it needs a bundler, it belongs in a different repo.
- **No new install dependencies.** The browser and bundled Three.js are enough.
- **Readable over clever.** The code is heavily commented on purpose.
- **Test on a phone.** Touch controls are a first-class citizen.

If you change handling, include a before/after lap time or a short clip.

---

## 📜 License

MIT © 2026 [Jatin Kumar Mallick](https://github.com/jatt47508).

See [LICENSE](LICENSE). Three.js is distributed under its own MIT license.

---

<div align="center">

**Lights out and away we go.** 🏁

<sub>Built with a canvas, a keyboard, and an unreasonable love for kerbs.</sub>

</div>
