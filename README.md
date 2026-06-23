# 🏎️💥 WAR RACING ARENA

A polished single-page **3D browser game**: drive a heavily-armed combat
vehicle through eight hazardous battle zones, race and destroy AI rivals,
collect upgrades and crystals, and take down the Warlord boss.

Built with **HTML + CSS + vanilla JavaScript** on top of [Three.js](https://threejs.org)
(loaded via CDN import-map — no build step, no bundler).

## ▶ Play

Open `index.html` in any modern desktop browser (Chrome, Edge, Firefox).
An internet connection is required the first time so the browser can fetch
the Three.js module from the CDN.

> Tip: some browsers block ES-module imports on the `file://` protocol.
> If the screen stays on the loader, serve the folder locally instead:
> ```bash
> python3 -m http.server 8000   # then visit http://localhost:8000
> ```

## 🎮 Controls

| Action | Keys |
| --- | --- |
| Drive / Reverse | `W` `S` or `↑` `↓` |
| Steer | `A` `D` or `←` `→` |
| Boost | `Shift` |
| Brake / Drift | `Space` |
| Machine gun | `J` / `Ctrl` |
| Secondary weapon | `K` / `F` |
| Shield | `L` / `E` |
| Pause | `Esc` / `P` |

## ✨ Features

- **8 biomes** — Desert, Arctic, Volcano, Toxic Swamp, Cyberpunk City,
  Military Warzone, Ruined City and the Final Boss Arena, each with unique
  lighting, fog, terrain grip and hazards (mines, ice, lava, toxic sludge,
  mortar strikes, …).
- **7 game modes** — Race, Elimination, Survival waves, Capture Points,
  Resource Run, Time Trial and Boss Battle.
- **Vehicular combat** — machine guns, auto-cannons, rockets, homing
  missiles, drop-bombs, land-mines and an EMP burst, all with ammo,
  reloads, cooldowns and full FX.
- **Advanced AI** — competitive racing line following, obstacle avoidance,
  strategic weapon use, chasing, retreating, resource collection and
  flanking, scaling across Easy → Insane difficulty.
- **Progression** — XP & levels, three currencies (coins / scrap / crystals),
  8 upgrade tracks, unlockable vehicles, weapons and biomes.
- **12 achievements**, full statistics, and a complete **localStorage** save
  system (progress, unlocks, upgrades, settings, achievements, stats).
- **Modern presentation** — dynamic lighting & shadows, depth fog, animated
  shader skyboxes, particle explosions / fire / smoke / sparks / tracers,
  screen shake, floating damage numbers, glowing pickups, suspension &
  boost camera effects, mini-map, animated HUD and menus.
- Procedural WebAudio engine (engine drone, weapon SFX, music bed) — zero
  audio assets, instant load.

## 🧩 Project structure

```
index.html        markup + screens + import-map
css/style.css     full UI / HUD styling & animations
js/
  main.js         bootstrap
  data.js         all content & balance definitions
  save.js         localStorage persistence + progression
  audio.js        procedural WebAudio sound engine
  input.js        keyboard input manager
  effects.js      particle / FX / screen-shake system
  world.js        biome + circuit + hazards + pickups generation
  vehicle.js      player & AI vehicle entity + driving physics
  ai.js           competitive AI driver/gunner state machine
  weapons.js      projectile & weapon-resolution system
  ui.js           menus, HUD, minimap, toasts
  game.js         match orchestration & main loop
```

A multiplayer layer is intentionally left as a clean seam (the entity/event
model in `game.js` and `weapons.js` is authoritative and serialisable) but
single-player is fully self-contained and requires no networking.
