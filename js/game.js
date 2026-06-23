/* ============================================================
   game.js — Match orchestration & main loop.
   Owns the Three.js renderer/scene/camera, builds a match for the
   chosen mode + biome + difficulty, spawns the player and AI,
   drives physics/combat/objectives each frame, resolves win/lose,
   and hands out rewards, XP and achievements.
   ============================================================ */

import * as THREE from "three";
import { BIOMES, MODES, DIFFICULTIES, VEHICLES, WEAPONS } from "./data.js";
import { Save } from "./save.js";
import { Audio } from "./audio.js";
import { Input } from "./input.js";
import { World } from "./world.js";
import { Vehicle } from "./vehicle.js";
import { AIController } from "./ai.js";
import { WeaponSystem } from "./weapons.js";
import { Effects } from "./effects.js";
import { UI } from "./ui.js";

const AI_NAMES = ["Razor", "Vandal", "Cobra", "Havoc", "Wraith", "Tusk", "Blitz", "Scorch", "Reaper", "Onyx"];

export class Game {
  constructor() {
    this.canvas = document.getElementById("game-canvas");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 1200);
    this.clock = new THREE.Clock();

    this.ui = new UI();
    this.scene = null;
    this.world = null;
    this.effects = null;
    this.weapons = null;
    this.player = null;
    this.ai = [];          // AIController instances
    this.vehicles = [];    // all vehicles (player + ai)
    this.running = false;
    this.paused = false;
    this.state = "menu";

    window.__shakeEnabled = Save.data.settings.shake;
    window.addEventListener("resize", () => this._onResize());
  }

  // ---------- Boot ----------
  async init() {
    Input.attach();
    Input.on("escape", () => { if (this.running) this.togglePause(); });
    Input.on("p", () => { if (this.running) this.togglePause(); });

    // UI callbacks.
    this.ui.onStart = (mode, biome, diff) => this.startMatch(mode, biome, diff);
    this.ui.onAbort = () => this.abort();
    this.ui.onResume = () => this.resume();
    this.ui.onRestart = () => this.restart();
    this.ui.init();

    await this._loadingSequence();
    this.ui.show("main-menu");
    this.ui.refreshWallet();
    this._idleScene();
    this._renderLoop();
  }

  _loadingSequence() {
    const fill = document.getElementById("loader-fill");
    const text = document.getElementById("loader-text");
    const steps = ["Booting combat systems…","Forging battle arenas…","Calibrating weapons…","Spinning up AI opponents…","Ready for war."];
    return new Promise(res => {
      let p = 0;
      const tick = () => {
        p += 6 + Math.random() * 14;
        fill.style.width = Math.min(100, p) + "%";
        text.textContent = steps[Math.min(steps.length - 1, Math.floor(p / 22))];
        if (p < 100) setTimeout(tick, 120);
        else setTimeout(res, 250);
      };
      tick();
    });
  }

  // A slowly rotating idle backdrop behind the menus.
  _idleScene() {
    this.scene = new THREE.Scene();
    const biome = BIOMES[0];
    this.effects = new Effects(this.scene, this.camera);
    this.world = new World(this.scene, biome, this.effects);
    this.camera.position.set(0, 40, 120);
    this.camera.lookAt(0, 0, 0);
    this.idle = true;
  }

  // ============================================================
  //  Match setup
  // ============================================================
  startMatch(modeId, biomeId, diffId) {
    this._teardown();
    this.mode = MODES.find(m => m.id === modeId);
    this.biome = BIOMES.find(b => b.id === biomeId);
    this.difficulty = DIFFICULTIES.find(d => d.id === diffId);
    if (this.biome.boss && modeId !== "boss") this.mode = MODES.find(m => m.id === "boss");
    window.__dmgTaken = this.difficulty.dmgTaken;
    window.__shakeEnabled = Save.data.settings.shake;

    this._applyQuality();

    this.scene = new THREE.Scene();
    this.effects = new Effects(this.scene, this.camera);
    this.world = new World(this.scene, this.biome, this.effects);
    this.weapons = new WeaponSystem(this.scene, this.world, this.effects, Audio);

    this._spawnVehicles();
    this._initModeState();

    Audio.init(); Audio.resume(); Audio.startEngine();
    if (Save.data.settings.music) Audio.startMusic();

    Save.stat("missionsPlayed", 1);
    Save.markBiomePlayed(this.biome.id);
    if (Save.data.stats.biomesPlayed.length >= 5) this._award("biome_explorer");

    this.ui.showHUD(true);
    this.ui.show("loading-screen"); // brief flash hidden immediately
    this.ui.screens["loading-screen"].style.display = "none";
    this.idle = false;
    this.running = true;
    this.paused = false;
    this.state = "playing";
    this.matchTime = 0;
    this.clock.getDelta(); // reset dt
  }

  _spawnVehicles() {
    this.vehicles = [];
    this.ai = [];

    const isBoss = this.mode.id === "boss";
    const isSolo = this.mode.id === "timetrial";
    let aiCount = isSolo ? 0 : (this.mode.id === "survival" ? 4 : this.mode.id === "race" ? 5 : 4);
    if (isBoss) aiCount = 3; // boss + 2 escorts handled below

    const grid = this.world.startGrid(aiCount + 1 + (isBoss ? 1 : 0));

    // Player
    const vdef = VEHICLES.find(v => v.id === Save.data.selectedVehicle);
    const wdef = WEAPONS.find(w => w.id === Save.data.selectedWeapon) || WEAPONS[1];
    this.player = new Vehicle(this.scene, { def: vdef, weaponDef: wdef, isPlayer: true, biome: this.biome, name: "YOU" });
    this.player.spawn(grid[0].pos, grid[0].heading);
    this.vehicles.push(this.player);

    // AI opponents
    const usedNames = [];
    for (let i = 0; i < aiCount; i++) {
      const adef = VEHICLES[Math.floor(Math.random() * Math.min(VEHICLES.length, 4))];
      const eligible = WEAPONS.filter(w => w.slot === 1 && w.unlockLevel <= 4);
      const aw = eligible[i % eligible.length] || WEAPONS[1];
      const name = AI_NAMES[(i + Math.floor(Math.random()*3)) % AI_NAMES.length] + "-" + (i+1);
      usedNames.push(name);
      const v = new Vehicle(this.scene, {
        def: adef, weaponDef: aw, biome: this.biome, name,
        color: [0x3f51b5, 0x9c27b0, 0x009688, 0xe91e63, 0xff9800][i % 5],
        aiSkill: { easy: 0.4, medium: 0.7, hard: 1.0, insane: 1.3 }[this.difficulty.id],
        hpMult: this.difficulty.aiHp,
      });
      const g = grid[i + 1];
      v.spawn(g.pos, g.heading);
      this.vehicles.push(v);
      this.ai.push(new AIController(v, this.world, this.difficulty));
    }

    // Boss
    if (isBoss) {
      const bdef = { ...VEHICLES[1], name: "WARLORD", color: 0xff1744, accent: 0x330000, speed: 200, armor: 900, body: "apc", weaponBonus: 1.6, handling: 0.7 };
      const boss = new Vehicle(this.scene, { def: bdef, weaponDef: WEAPONS.find(w=>w.id==="rocket"), biome: this.biome, name: "⚠ WARLORD", color: 0xff1744, aiSkill: 1.4, hpMult: this.difficulty.aiHp });
      boss.group.scale.setScalar(1.8);
      boss.maxHp = 900 * this.difficulty.aiHp; boss.hp = boss.maxHp;
      const g = grid[grid.length - 1];
      boss.spawn(g.pos, g.heading);
      boss.isBoss = true;
      this.vehicles.push(boss);
      this.ai.push(new AIController(boss, this.world, this.difficulty));
      this.boss = boss;
    }
  }

  _initModeState() {
    this.runCoins = 0; this.runCrystals = 0; this.runXP = 0; this.runKills = 0;
    this.startHP = this.player.maxHp;
    this.tookDamage = false;
    this.ms = { wave: 0, waveTimer: 3, capture: { player: 0, enemy: 0 }, target: 0 };
    this.spawnTimers = { hazard: 2, survival: 0 };
    this.objectiveText = "";

    switch (this.mode.id) {
      case "race": this.objectiveText = `Race · Lap 1 / ${this.mode.laps}`; break;
      case "elimination": this.objectiveText = `Destroy all ${this.ai.length} rivals`; break;
      case "survival": this.objectiveText = "Survive the onslaught"; this.ms.wave = 1; break;
      case "capture": this.ms.target = 100; this.objectiveText = "Hold zones to 100 pts"; this._spawnCaptureZones(); break;
      case "collect": this.ms.target = 8; this.objectiveText = `Collect ${this.ms.target} energy crystals`; break;
      case "timetrial": this.ms.target = 90; this.objectiveText = `Finish 2 laps under ${this.ms.target}s`; this.mode = { ...this.mode, laps: 2 }; break;
      case "boss": this.objectiveText = "Destroy the WARLORD"; break;
    }
  }

  _spawnCaptureZones() {
    this.zones = [];
    for (let i = 0; i < 3; i++) {
      const p = this.world.pointAt(i / 3).clone();
      const geo = new THREE.CylinderGeometry(10, 10, 0.5, 24);
      const mat = new THREE.MeshStandardMaterial({ color: 0x888888, emissive: 0x444444, transparent: true, opacity: 0.5 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, 0.3, p.z);
      this.scene.add(mesh);
      this.zones.push({ mesh, pos: mesh.position.clone(), radius: 10, owner: null, progress: 0 });
    }
  }

  // ============================================================
  //  Main loop
  // ============================================================
  _renderLoop() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.time = (this.time || 0) + dt;

      if (this.idle) {
        this.camera.position.x = Math.sin(this.time * 0.1) * 130;
        this.camera.position.z = Math.cos(this.time * 0.1) * 130;
        this.camera.position.y = 45;
        this.camera.lookAt(0, 0, 0);
        this.world && this.world.update(dt, this.time);
        this.effects && this.effects.update(dt);
      } else if (this.running && !this.paused) {
        this.update(dt);
      }
      this.renderer.render(this.scene, this.camera);
      Input.endFrame();
    };
    loop();
  }

  update(dt) {
    this.matchTime += dt;
    Save.data.stats.playtime += dt;

    // ---- Player control ----
    this._controlPlayer(dt);

    // ---- AI control ----
    for (const ctrl of this.ai) {
      const controls = ctrl.think(dt, { vehicles: this.vehicles, player: this.player, mode: this.mode.id, pickups: this.world.pickups });
      const v = ctrl.v;
      if (controls.aimTarget) v.aimTurretAt(controls.aimTarget, dt);
      const grip = this._environment(v, dt);
      v.drive(controls, dt, grip);
      if (controls.fire1) this.weapons.fire(v, 0, this.vehicles);
      if (controls.fire2) this.weapons.fire(v, 1, this.vehicles);
    }

    // ---- Weapons & combat events ----
    const events = this.weapons.update(dt, this.vehicles);
    this._processEvents(events);

    // ---- Vehicle-vs-vehicle ramming ----
    this._collisions(dt);

    // ---- Vehicle visuals ----
    for (const v of this.vehicles) v.syncVisual(dt);

    // ---- Pickups ----
    this._checkPickups();

    // ---- Mode logic ----
    this._updateMode(dt);

    // ---- Dynamic hazards (mortar/debris/traffic) ----
    this._dynamicHazards(dt);

    // ---- World / effects ----
    this.world.update(dt, this.time);
    this.effects.update(dt);

    // ---- Camera ----
    this._updateCamera(dt);

    // ---- Engine audio ----
    Audio.updateEngine(Math.min(1, this.player.speedKmh / 260));

    // ---- HUD ----
    this._updateHUD();

    // ---- Stats ----
    Save.setStatMax("topSpeed", this.player.speedKmh);
    if (this.player.speedKmh >= 250) this._award("speed_demon");
    Save.data.stats.distance += this.player.vel.length() * dt;
  }

  _controlPlayer(dt) {
    const p = this.player;
    if (!p.alive) return;
    const controls = {
      throttle: Input.forward ? 1 : Input.back ? -1 : 0,
      steer: Input.left ? -1 : Input.right ? 1 : 0,
      boost: Input.boost,
      drift: Input.drift,
      shield: Input.shieldKey,
    };
    const boosting = controls.boost && p.boost01 > 0.02 && controls.throttle > 0;
    if (boosting) {
      this.ui.vignette("boost");
      if (!this._wasBoosting) Audio.boost();
    }
    this._wasBoosting = boosting;

    // Auto-aim turret at nearest enemy in front, else straight ahead.
    const target = this._nearestEnemyInFront(p);
    const aimPoint = target ? target.pos.clone().addScaledVector(target.vel, p.pos.distanceTo(target.pos) / 140)
                            : p.pos.clone().addScaledVector(p.forwardVec(), 50);
    p.aimTurretAt(aimPoint, dt);

    const grip = this._environment(p, dt);
    p.drive(controls, dt, grip);

    // Tire smoke kicked up while drifting.
    if (p.drifting && Math.abs(p.speed) > 4) {
      const rear = p.pos.clone().addScaledVector(p.forwardVec(), -2.4).setY(0.4);
      this.effects.smoke(rear, 0.5, 0xcfcfcf);
    }

    if (Input.fire1) this.weapons.fire(p, 0, this.vehicles);
    if (Input.fire2) this.weapons.fire(p, 1, this.vehicles);
  }

  _nearestEnemyInFront(p) {
    let best = null, bd = 90 * 90;
    const fwd = p.forwardVec();
    for (const v of this.vehicles) {
      if (v === p || !v.alive) continue;
      const to = v.pos.clone().sub(p.pos);
      const d = to.lengthSq();
      if (d < bd && fwd.dot(to.normalize()) > 0.2) { bd = d; best = v; }
    }
    return best;
  }

  // ---------- Environment grip + hazard damage per vehicle ----------
  _environment(v, dt) {
    let grip = this.biome.grip;
    if (v.ignoreGrip) return 0.95;
    for (const h of this.world.hazards) {
      const d = v.pos.distanceTo(h.pos);
      if (d > h.radius + 1.5) continue;
      if (h.type === "ice") { grip = Math.min(grip, 0.28); }
      else if (h.type === "lava") {
        if (v.alive) { const killed = v.takeDamage(16 * dt, this.effects); this.effects.fire(v.pos.clone()); if (killed) this._onKill(null, v); }
        grip = Math.min(grip, 0.7);
      }
      else if (h.type === "toxic") {
        if (v.alive) { v.takeDamage(5 * dt, this.effects); }
        v.speed *= Math.pow(0.7, dt); grip = Math.min(grip, 0.6);
        if (Math.random() < 0.3) this.effects.smoke(v.pos.clone(), 0.5, 0x99cc33);
      }
      else if (h.type === "mines" && h.armed && d < h.radius) {
        h.armed = false; h.mesh.visible = false;
        this.effects.explosion(h.pos.clone(), 1.0, 0xffaa33, true);
        const killed = v.takeDamage(28, this.effects); if (killed) this._onKill(null, v);
      }
    }
    return grip;
  }

  // ---------- Combat event processing ----------
  _processEvents(events) {
    for (const e of events) {
      const dmgColor = e.target === this.player ? "#ff5566" : "#ffd54f";
      this.effects.floatingNumber(e.pos.clone().add(new THREE.Vector3(0, 3, 0)), "-" + Math.round(e.dmg), dmgColor);
      if (e.target === this.player) { this.ui.vignette("hurt"); this.tookDamage = true; }
      if (e.killed) {
        if (e.owner === this.player) this._onKill(this.player, e.target);
        else this._onKill(e.owner, e.target);
      }
    }
  }

  _onKill(killer, victim) {
    if (victim._dead) return;
    victim._dead = true;
    this.effects.explosion(victim.pos.clone(), victim.isBoss ? 2.2 : 1.5, 0xff6622, true);
    Audio.explosion(true);
    // smoking wreck stays a moment then removed
    victim.alive = false;
    // leave a brief burning wreck, then clean up
    this.effects.smoke(victim.pos.clone().setY(2), 1.4);
    setTimeout(() => { if (victim.group) victim.destroy(); }, 1500);

    if (killer === this.player) {
      this.runKills++;
      Save.stat("kills", 1);
      const reward = victim.isBoss ? 800 : 60;
      this.runCoins += reward; this.runXP += victim.isBoss ? 500 : 40;
      this.ui.eventLine(`💥 Destroyed ${victim.name}  +${reward}🪙`, "#ff5722");
      this._award("first_blood");
      if (Save.data.stats.kills >= 25) this._award("demolition");
      if (victim.isBoss) { Save.stat("bossKills", 1); this._award("boss_slayer"); }
    } else if (victim === this.player) {
      Save.stat("deaths", 1);
      this.ui.eventLine(`☠ You were destroyed by ${killer ? killer.name : "the arena"}`, "#ff1744");
    } else {
      this.ui.eventLine(`💀 ${victim.name} was destroyed`, "#888");
    }
  }

  // ---------- Ramming collisions between vehicles ----------
  _collisions(dt) {
    const MIN = 4.4;
    for (const v of this.vehicles) if (v._ramCd > 0) v._ramCd -= dt;
    for (let i = 0; i < this.vehicles.length; i++) {
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const a = this.vehicles[i], b = this.vehicles[j];
        if (!a.alive || !b.alive) continue;
        const delta = a.pos.clone().sub(b.pos); delta.y = 0;
        const d = delta.length();
        if (d < MIN && d > 0.001) {
          const push = delta.normalize().multiplyScalar((MIN - d) * 0.5);
          a.pos.add(push); b.pos.sub(push);
          // Ramming damage only on a genuine high-speed impact (heavier/faster wins),
          // rate-limited so a sustained scrape can't stack damage every frame.
          const closing = a.vel.clone().sub(b.vel).length();
          if (closing > 16 && (a._ramCd || 0) <= 0 && (b._ramCd || 0) <= 0) {
            a._ramCd = b._ramCd = 0.4;
            const aRam = a.def.mass * a.speedKmh, bRam = b.def.mass * b.speedKmh;
            const dmg = Math.min(14, closing * 0.35);
            if (aRam > bRam) { if (b.takeDamage(dmg, this.effects)) this._onKill(a === this.player ? a : null, b); }
            else { if (a.takeDamage(dmg, this.effects)) this._onKill(b === this.player ? b : null, a); }
            this.effects.sparks(a.pos.clone().lerp(b.pos, 0.5).setY(1.5), 0xffcc66, 6, 5);
            if (a === this.player || b === this.player) this.effects.shake(0.2);
          }
        }
      }
    }
  }

  // ---------- Pickups ----------
  _checkPickups() {
    for (const pk of this.world.pickups) {
      if (!pk.alive) continue;
      for (const v of this.vehicles) {
        if (!v.alive) continue;
        if (v.pos.distanceTo(pk.mesh.position) < pk.radius + 2) {
          this._collectPickup(pk, v);
          break;
        }
      }
    }
  }

  _collectPickup(pk, v) {
    this.world.removePickup(pk);
    this.effects.sparks(pk.mesh.position.clone(), pk.type === "crystal" ? 0x00e5ff : 0x88ff88, 14, 6);
    Audio.pickup();
    if (pk.type === "repair") { v.repair(30); v.rechargeShield(20); if (v === this.player) this.ui.eventLine("🔧 +30 Hull / +20 Shield", "#4caf50"); }
    else if (pk.type === "ammo") { v.weapons.forEach(w => { w.ammo = w.def.mag; w.reloading = 0; }); if (v === this.player) this.ui.eventLine("📦 Ammo replenished", "#ffd54f"); }
    else if (pk.type === "crystal") {
      if (v === this.player) {
        this.runCrystals++; this.runXP += 15;
        Save.stat("crystalsCollected", 1);
        if (Save.data.stats.crystalsCollected >= 50) this._award("collector");
        this.ui.eventLine("💎 Energy crystal +1", "#00e5ff");
      } else if (v._aiCrystals !== undefined) v._aiCrystals++;
      else v._aiCrystals = 1;
    }
    // periodically respawn pickups to keep the arena lively
    setTimeout(() => {
      if (!this.running) return;
      const W = World.ARENA;
      this.world.spawnPickup(pk.type, new THREE.Vector3((Math.random()-0.5)*W*1.4, 1.4, (Math.random()-0.5)*W*1.4));
    }, 6000);
  }

  // ---------- Dynamic hazards ----------
  _dynamicHazards(dt) {
    const h = this.biome.hazard;
    if (!["mortar", "debris", "traffic"].includes(h)) return;
    if (this.matchTime < 5) return; // grace window at the start of a mission
    this.spawnTimers.hazard -= dt;
    if (this.spawnTimers.hazard <= 0) {
      this.spawnTimers.hazard = 2.6 + Math.random() * 2.4;
      // Bias strikes toward AI so the player isn't relentlessly shelled.
      let tgt = this.vehicles[Math.floor(Math.random() * this.vehicles.length)];
      if (tgt === this.player && Math.random() < 0.6) {
        const others = this.vehicles.filter(v => v !== this.player && v.alive);
        if (others.length) tgt = others[Math.floor(Math.random() * others.length)];
      }
      if (!tgt) return;
      const pos = this.world.randomStrikeNear(tgt.pos, 30);
      Audio.alarm();
      // Telegraph the strike with a warning marker, then impact.
      this.effects.shockwave(new THREE.Vector3(pos.x, 0.3, pos.z), 0xffaa22, 7);
      setTimeout(() => {
        if (!this.running) return;
        this.effects.explosion(new THREE.Vector3(pos.x, 0.5, pos.z), 1.6, h === "traffic" ? 0x00e5ff : 0xffaa22, true);
        for (const v of this.vehicles) {
          if (!v.alive) continue;
          if (v.pos.distanceTo(new THREE.Vector3(pos.x, 0, pos.z)) < 7) {
            const killed = v.takeDamage(26, this.effects);
            if (v === this.player) this.ui.vignette("hurt");
            if (killed) this._onKill(null, v);
          }
        }
      }, 1100);
    }
  }

  // ---------- Mode update / win-lose ----------
  _updateMode(dt) {
    // progress tracking for racing-style modes
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      const pr = this.world.progressOf(v.pos);
      if (v.lastProgress > 0.75 && pr < 0.25) { v.lap++; if (v === this.player && (this.mode.id === "race" || this.mode.id === "timetrial")) Audio.pickup(); }
      v.lastProgress = pr; v.progress = pr;
    }

    const id = this.mode.id;
    if (id === "race" || id === "timetrial") {
      // standings
      const ranked = [...this.vehicles].filter(v => v.alive || v.finished).sort((a, b) => (b.lap + b.progress) - (a.lap + a.progress));
      this.player.place = ranked.indexOf(this.player) + 1;
      this.objectiveText = `Lap ${Math.min(this.mode.laps, this.player.lap + 1)} / ${this.mode.laps}`;
      if (this.player.lap >= this.mode.laps && !this.player.finished) {
        this.player.finished = true;
        const won = this.player.place === 1;
        if (id === "timetrial") this._endMatch(this.matchTime <= this.ms.target, this.matchTime <= this.ms.target ? "TIME BEATEN" : "TOO SLOW");
        else this._endMatch(won, won ? "RACE WON" : `FINISHED ${this._ordinal(this.player.place)}`);
      }
    }
    else if (id === "elimination" || id === "boss") {
      const aliveEnemies = this.vehicles.filter(v => v !== this.player && v.alive).length;
      this.objectiveText = id === "boss"
        ? `WARLORD HULL: ${this.boss ? Math.max(0, Math.round(this.boss.hp01 * 100)) : 0}%`
        : `Rivals remaining: ${aliveEnemies}`;
      if (id === "boss" && this.boss && !this.boss.alive) this._endMatch(true, "WARLORD DESTROYED");
      else if (id === "elimination" && aliveEnemies === 0) this._endMatch(true, "ARENA CLEARED");
    }
    else if (id === "survival") {
      this.ms.waveTimer -= dt;
      const enemies = this.vehicles.filter(v => v !== this.player && v.alive).length;
      this.objectiveText = `Wave ${this.ms.wave} · Enemies: ${enemies}`;
      if (enemies === 0 && this.ms.waveTimer <= 0) this._nextWave();
      else if (enemies === 0) this.objectiveText = `Wave ${this.ms.wave + 1} incoming…`;
    }
    else if (id === "capture") {
      this._updateCapture(dt);
      this.objectiveText = `Zones · You ${Math.floor(this.ms.capture.player)} — ${Math.floor(this.ms.capture.enemy)} Enemy (to ${this.ms.target})`;
      if (this.ms.capture.player >= this.ms.target) this._endMatch(true, "ZONES SECURED");
      else if (this.ms.capture.enemy >= this.ms.target) this._endMatch(false, "ZONES LOST");
    }
    else if (id === "collect") {
      this.objectiveText = `Crystals: ${this.runCrystals} / ${this.ms.target}`;
      const aiLead = Math.max(0, ...this.vehicles.filter(v => v !== this.player).map(v => v._aiCrystals || 0));
      if (this.runCrystals >= this.ms.target) this._endMatch(true, "QUOTA FILLED");
      else if (aiLead >= this.ms.target) this._endMatch(false, "OUTSCAVENGED");
    }

    // Universal lose condition (player destroyed) for combat modes.
    if (!this.player.alive && !this._ending) {
      if (id === "survival") this._endMatch(true, "LAST STAND", true);
      else this._endMatch(false, "VEHICLE DESTROYED");
    }
  }

  _updateCapture(dt) {
    for (const z of this.zones) {
      let pIn = this.player.alive && this.player.pos.distanceTo(z.pos) < z.radius;
      let eIn = this.vehicles.some(v => v !== this.player && v.alive && v.pos.distanceTo(z.pos) < z.radius);
      if (pIn && !eIn) { z.owner = "player"; this.ms.capture.player += dt * 4; z.mesh.material.color.setHex(0x00e5ff); z.mesh.material.emissive.setHex(0x004455); }
      else if (eIn && !pIn) { z.owner = "enemy"; this.ms.capture.enemy += dt * 3; z.mesh.material.color.setHex(0xff1744); z.mesh.material.emissive.setHex(0x440011); }
      else { z.mesh.material.color.setHex(0x888888); z.mesh.material.emissive.setHex(0x333333); }
      z.mesh.material.opacity = 0.4 + Math.abs(Math.sin(this.time * 3)) * 0.25;
    }
  }

  _nextWave() {
    if (this.ms.wave >= 5) this._award("survivor");
    this.ms.wave++;
    this.ms.waveTimer = 3;
    const count = 2 + this.ms.wave;
    const grid = this.world.startGrid(count);
    for (let i = 0; i < count; i++) {
      const adef = VEHICLES[Math.floor(Math.random() * 4)];
      const aw = WEAPONS.filter(w => w.slot === 1)[Math.floor(Math.random()*4)];
      const v = new Vehicle(this.scene, { def: adef, weaponDef: aw, biome: this.biome, name: AI_NAMES[i % AI_NAMES.length] + "·W" + this.ms.wave,
        color: 0xff5722, aiSkill: 0.7 + this.ms.wave * 0.1, hpMult: this.difficulty.aiHp * (1 + this.ms.wave * 0.15) });
      // spawn at arena edge around player
      const ang = Math.random() * Math.PI * 2;
      v.spawn(new THREE.Vector3(this.player.pos.x + Math.cos(ang) * 80, 0.6, this.player.pos.z + Math.sin(ang) * 80), ang);
      this.vehicles.push(v);
      this.ai.push(new AIController(v, this.world, this.difficulty));
    }
    this.ui.eventLine(`⚠ WAVE ${this.ms.wave} INCOMING`, "#ff5722");
    Audio.alarm();
  }

  // ---------- Camera ----------
  _updateCamera(dt) {
    const p = this.player;
    const fwd = p.forwardVec();
    const back = p.boostActive ? 13 : 11;
    const height = 6.5;
    const desired = p.pos.clone().addScaledVector(fwd, -back).add(new THREE.Vector3(0, height, 0));
    this.camera.position.lerp(desired, Math.min(1, dt * 6));
    const look = p.pos.clone().addScaledVector(fwd, 8).add(new THREE.Vector3(0, 1.5, 0));
    this.camera.lookAt(look);

    // FOV kick on boost.
    const targetFov = p.boostActive ? 72 : 62;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 5);
    this.camera.updateProjectionMatrix();

    // Screen shake.
    const off = this.effects.shakeOffset();
    if (off) this.camera.position.add(off);
  }

  // ---------- HUD ----------
  _updateHUD() {
    const id = this.mode.id;
    let placeText = "—", placeSub = "";
    if (id === "race" || id === "timetrial") { placeText = this._ordinal(this.player.place); placeSub = "/ " + this.vehicles.length; }
    else if (id === "survival") { placeText = "W" + this.ms.wave; placeSub = "wave"; }
    else { const alive = this.vehicles.filter(v => v.alive && v !== this.player).length; placeText = alive; placeSub = "foes"; }

    let timerText;
    if (id === "timetrial") { const left = Math.max(0, this.ms.target - this.matchTime); timerText = left.toFixed(1) + "s"; }
    else timerText = this._fmtTime(this.matchTime);

    this.ui.updateHUD(this.player, {
      runCoins: this.runCoins, runCrystals: this.runCrystals, runXP: this.runXP,
      placeText, placeSub, timerText, objective: this.objectiveText,
    });
    this.ui.drawMinimap(this.world, this.vehicles, this.player, this.world.pickups);
  }

  // ============================================================
  //  End of match / rewards
  // ============================================================
  _endMatch(win, title, survivalMode = false) {
    if (this._ending) return;
    this._ending = true;
    this.running = false;
    Audio.stopEngine();

    // Reward calculation.
    const mult = this.difficulty.reward;
    let coins = Math.round((this.runCoins + (win ? 200 : 60) + this.runKills * 20) * mult);
    let xp = Math.round((this.runXP + (win ? 150 : 50) + this.runKills * 25) * mult);
    let scrap = Math.round((this.runKills * 2 + (win ? 8 : 3)) * mult);
    if (survivalMode) { coins += this.ms.wave * 60; xp += this.ms.wave * 50; }

    Save.addCoins(coins);
    Save.addScrap(scrap);
    Save.addCrystals(this.runCrystals);
    const levelsGained = Save.addXP(xp);

    if (win) {
      Save.stat("missionsWon", 1);
      if (this.mode.id === "race" && this.player.place === 1) { Save.stat("racesWon", 1); this._award("master_racer"); }
      if (Save.data.stats.missionsWon >= 5) this._award("road_warrior");
      if (!this.tookDamage && (this.mode.id === "race" || this.mode.id === "elimination" || this.mode.id === "boss")) this._award("untouchable");
    }
    if (Save.data.coins >= 10000) this._award("rich");

    if (levelsGained > 0) {
      this.ui.toast("⭐", `LEVEL UP → ${Save.data.level}`, "New content may be unlocked!");
      // unlock content gated by level
      for (const b of BIOMES) if (Save.data.level >= b.unlockLevel) Save.unlockBiome(b.id);
    }

    const lines = [
      ["Result", win ? "VICTORY" : "DEFEAT"],
      ["Kills", this.runKills],
      ["Crystals", this.runCrystals],
      ["Coins Earned", "+" + coins + " 🪙"],
      ["Scrap Earned", "+" + scrap + " 🔩"],
      ["XP Earned", "+" + xp + " ⭐"],
      ["Time", this._fmtTime(this.matchTime)],
    ];
    if (survivalMode) lines.splice(1, 0, ["Waves Survived", this.ms.wave]);

    setTimeout(() => {
      this.ui.showHUD(false);
      this.ui.showResult(win, title, lines);
      Audio.stopMusic();
      if (win) Audio.achievement(); else Audio.explosion(true);
    }, 900);
  }

  _award(id) {
    const def = Save.unlockAchievement(id);
    if (def) this.ui.toast(def.icon, "ACHIEVEMENT UNLOCKED", `${def.name}  +${def.reward}🪙`);
  }

  // ---------- Control surface ----------
  togglePause() { this.paused ? this.resume() : this.pause(); }
  pause() { if (!this.running) return; this.paused = true; this.ui.showOverlay("pause-menu"); Audio.stopEngine(); }
  resume() { if (!this.running) return; this.paused = false; this.ui.hideOverlay("pause-menu"); Audio.startEngine(); this.clock.getDelta(); }
  restart() {
    this.ui.hideOverlay("pause-menu"); this.ui.hideOverlay("result-screen");
    this.startMatch(this.mode.id, this.biome.id, this.difficulty.id);
  }
  abort() {
    this.ui.hideOverlay("pause-menu"); this.ui.hideOverlay("result-screen");
    this._teardown();
    this.ui.showHUD(false);
    this.ui.show("main-menu"); this.ui.refreshWallet();
    this._idleScene();
    Audio.stopEngine(); Audio.stopMusic();
  }

  _teardown() {
    this.running = false; this.paused = false; this._ending = false; this.idle = false;
    if (this.weapons) this.weapons.clear();
    if (this.scene) {
      this.scene.traverse(o => { if (o.geometry) o.geometry.dispose && o.geometry.dispose(); });
      while (this.scene.children.length) this.scene.remove(this.scene.children[0]);
    }
    this.vehicles = []; this.ai = []; this.player = null; this.boss = null; this.zones = null;
    this.camera.fov = 62; this.camera.updateProjectionMatrix();
  }

  // ---------- Utils ----------
  _ordinal(n) { const s = ["th","st","nd","rd"], v = n % 100; return n + (s[(v-20)%10] || s[v] || s[0]); }
  _fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`; }

  // Apply the persisted graphics-quality preference to the renderer.
  _applyQuality() {
    const q = Save.data.settings.quality || "high";
    const cap = q === "low" ? 1 : q === "medium" ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cap));
    this.renderer.shadowMap.enabled = q !== "low";
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
