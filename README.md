# Gravity Visualizer Pro

Interactive 3D/2D N-body gravitational dynamics, General Relativity (1PN Schwarzschild precession & time dilation), Lorentz-boosted Minkowski spacetime diagrams, and real-time energy telemetry — built with vanilla ES6 modules and Three.js.

**Live Demo:** https://wrinck.github.io/gravity-visualizer/

![Status](https://img.shields.io/badge/Status-Active-34d399)
![License](https://img.shields.io/badge/License-GPL--3.0-38bdf8)
![Stack](https://img.shields.io/badge/Three.js-0.160-818cf8)

## Features

- **6 Synchronized Viewports (2×3 Grid with Maximize / Restore `1–6`):**
  1. **3D Side View** — Three.js WebGL with orbit controls, starfield, glowing stars, animated shader Black Hole accretion disks, and vertex-faded orbital trails.
  2. **3D Isometric View** — independent synchronized camera, independent raycasting, and smooth camera-follow mode (`F`).
  3. **2D Top-Down (`X–Z` orbital plane)** — radial potential wells, dynamically warped spacetime grid, pan/wheel zoom, and interactive **Slingshot Spawn**.
  4. **2D Side View (`X–Y`)** — reference grid, velocity vectors (`v`), and gravitational acceleration vectors (`a`).
  5. **Minkowski Spacetime Diagram (`ct'` vs `x'`)** — true Lorentz-boosted coordinates centered on the chosen reference body, scrolling time axis, exact 45° light cones, and future worldline tangents.
  6. **Live Telemetry & Energy Chart** — real-time plot of Kinetic (`K`), Potential (`U`), and Total Energy (`E = K + U`), energy drift (`ΔE / E₀`), max `β = v/c`, max Lorentz `γ`, time, and FPS.

- **Physics Engine (`src/physics.js`):**
  - **2nd-order Symplectic Velocity Verlet** integrator with substepping (`4` substeps/frame) for tight long-term energy conservation.
  - **General Relativity (toggleable `ОТО`):** true 1PN Schwarzschild precession correction $\Delta \mathbf{a}_{\text{GR}} = \frac{3 G M L^2}{c^2 r^5}\hat{\mathbf{r}}$, Lorentz factor $\gamma$, gravitational redshift / time dilation, Schwarzschild radius $r_s$, and accumulated proper time $\tau$.
  - **4 Fixed Collision Modes:** `merge`, `elastic` (mass-weighted separation, `e = 0.98`), `fragment` (momentum-conserving), and `bh` (collapse into Black Hole or merge fallback).
  - **Full Rewind History Buffer** restoring positions, velocities, masses, and even bodies destroyed in collisions.

- **6 Curated Scene Presets:**
  - *Planetary System* (`solar`), *Binary Star* (`binary`), *Figure-8 Choreography* (`figure8`), *Relativistic Orbit Precession* (`precession`), *Binary Black Hole Merger* (`bh_merger`), and *Accretion Ring* (`ring`).

- **Ergonomics & Data Tools:**
  - **Dark / Light Observatory Theme** synchronized across CSS, all 2D canvases, and both 3D WebGL scenes.
  - **Live Inspector Drawer (`Сцена`, `Объекты`, `Система`):** in-place editing of selected body's name, mass, density, velocity, and Black Hole flag; quick orbital spawn; adjustable `c`, softening `ε`, and trail length.
  - **Export / Import:** JSON (backwards-compatible with legacy SI exports), CSV, event logs `.txt`, and **all 6 viewports as a single ZIP**.

## Running Locally

Because the app uses native ES Modules and an `importmap`, serve it over HTTP:

```bash
python -m http.server 8000
```

Then open http://localhost:8000 in your browser.

## Controls

| Action | Control |
|---|---|
| Orbit 3D / Pan 2D | Drag with mouse |
| Zoom | Mouse wheel |
| Select body | Click on any 3D or 2D viewport |
| Slingshot spawn | Toggle `+ Бросок` (`S`) or `Shift + Drag` on 2D Top/Side |
| Play / Pause | `Space` |
| Reset cameras | `R` |
| Follow selected | `F` |
| Delete selected | `Delete` / `Backspace` |
| Maximize viewport | `1`–`6` (or `⤢` button) |
| Restore / Close | `Esc` |

## Architecture

```text
├── index.html          # Shell layout, importmap, 2×3 viewports, drawer & info card
├── styles/
│   └── main.css        # Observatory design system (Dark / Light themes)
└── src/
    ├── config.js       # Constants, display units, visual scaling & 6 scene presets
    ├── physics.js      # Pure ES6 Velocity Verlet + 1PN GR + collisions + rewind
    ├── renderer3d.js   # Dual independent Three.js scenes + BH accretion shader
    ├── renderer2d.js   # HiDPI 2D curvature, vectors, Minkowski & Telemetry charts
    └── main.js         # UI controller, live editor, hotkeys & export/import
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
