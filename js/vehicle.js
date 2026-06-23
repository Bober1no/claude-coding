/* ============================================================
   vehicle.js — Combat vehicle entity (player & AI share this).
   Builds the 3D model per body type, runs arcade driving physics
   with grip/drift + suspension visuals, and manages hull/shield,
   boost fuel, and the primary/secondary weapon state machine.
   ============================================================ */

import * as THREE from "three";
import { Save } from "./save.js";
import { WEAPONS } from "./data.js";

export class Vehicle {
  constructor(scene, opts) {
    this.scene = scene;
    this.def = opts.def;             // vehicle definition
    this.weaponDef = opts.weaponDef; // secondary weapon definition
    this.isPlayer = !!opts.isPlayer;
    this.biome = opts.biome;
    this.name = opts.name || this.def.name;
    this.color = opts.color != null ? opts.color : this.def.color;
    this.aiSkill = opts.aiSkill || 1; // scales stats for AI by difficulty

    this._computeStats(opts);

    // Kinematic state (XZ plane driving)
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;        // yaw radians
    this.speed = 0;          // signed forward speed
    this.angVel = 0;         // for body roll visuals
    this.boostActive = false;
    this.boostFuel = 100;
    this.shieldActive = false;

    // Combat state
    this.hp = this.maxHp;
    this.shield = 0;
    this.maxShield = this.shieldCap;
    this.alive = true;
    this.empTimer = 0;       // disabled by EMP
    this.invuln = 0;
    this.flashTimer = 0;
    this.drifting = false;

    // Weapon state: [primary mg, secondary]
    this.weapons = [
      this._weaponState(WEAPONS.find(w => w.id === "mg")),
      this._weaponState(this.weaponDef),
    ];
    this.activeWeapon = 1;

    // Race state
    this.lap = 0;
    this.progress = 0;
    this.lastProgress = 0;
    this.waypointIndex = 0;
    this.place = 1;
    this.finished = false;
    this.distanceTravelled = 0;

    this._build();
  }

  _computeStats(opts) {
    const d = this.def;
    if (this.isPlayer) {
      this.topSpeed = d.speed * Save.upgradeMult("speed");
      this.accelRate = d.accel * Save.upgradeMult("accel");
      this.maxHp = d.armor * Save.upgradeMult("armor");
      this.handling = Math.min(0.99, d.handling * Save.upgradeMult("handling"));
      this.weaponDmgMult = (d.weaponBonus || 1) * Save.upgradeMult("wdamage");
      this.weaponCdMult = Save.upgradeMult("wcooldown");
      this.shieldCap = 60 * Save.upgradeMult("shield");
      this.boostMax = 100 * Save.upgradeMult("fuel");
    } else {
      const s = this.aiSkill;
      this.topSpeed = d.speed * (0.9 + 0.15 * s);
      this.accelRate = d.accel * (0.9 + 0.15 * s);
      this.maxHp = d.armor * (opts.hpMult || 1);
      this.handling = Math.min(0.97, d.handling);
      this.weaponDmgMult = (d.weaponBonus || 1) * (0.8 + 0.3 * s);
      this.weaponCdMult = 1;
      this.shieldCap = 40;
      this.boostMax = 100;
    }
    this.ignoreGrip = !!d.ignoreGrip;
  }

  _weaponState(def) {
    return { def, ammo: def.mag, cooldown: 0, reloading: 0 };
  }

  // ---------- Model construction ----------
  _build() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: this.color, metalness: 0.55, roughness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: this.def.accent, metalness: 0.6, roughness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x113344, metalness: 0.9, roughness: 0.1, emissive: 0x002233, emissiveIntensity: 0.4 });

    // Chassis depends on body type.
    const body = this.def.body;
    let chassis;
    if (body === "truck" || body === "apc") {
      chassis = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 5.4), bodyMat);
      chassis.position.y = 1.1;
    } else if (body === "racer") {
      chassis = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 5.2), bodyMat);
      chassis.position.y = 0.7;
    } else if (body === "hover") {
      chassis = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 1.1, 6), bodyMat);
      chassis.rotation.x = Math.PI / 2; chassis.position.y = 1.1;
    } else { // buggy
      chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 4.6), bodyMat);
      chassis.position.y = 0.9;
    }
    chassis.castShadow = true; g.add(chassis);

    // Cabin / cockpit.
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 0.9, 2), glassMat);
    cabin.position.set(0, body === "truck" ? 2.1 : 1.5, body === "racer" ? -0.4 : 0.2);
    cabin.castShadow = true; g.add(cabin);

    // Front armor wedge.
    const wedge = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.6, 1.2), darkMat);
    wedge.position.set(0, 0.7, 2.6); wedge.rotation.x = -0.3;
    g.add(wedge);

    // Turret with gun barrel (rotates toward aim).
    const turret = new THREE.Group();
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.5, 10), darkMat);
    turret.add(turretBase);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.4, 8), darkMat);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.1, 1.2);
    turret.add(barrel);
    turret.position.set(0, body === "truck" ? 2.0 : 1.5, -0.2);
    g.add(turret);
    this.turret = turret;
    this.barrelTip = new THREE.Object3D();
    this.barrelTip.position.set(0, 0.1, 2.4);
    turret.add(this.barrelTip);

    // Wheels (or hover pads).
    this.wheels = [];
    if (body === "hover") {
      for (const [x, z] of [[-1.4,-1.6],[1.4,-1.6],[-1.4,1.6],[1.4,1.6]]) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.4, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x0088aa, emissiveIntensity: 1 }));
        pad.position.set(x, 0.3, z); g.add(pad); this.wheels.push(pad);
      }
    } else {
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
      const wr = body === "truck" || body === "apc" ? 0.7 : 0.55;
      for (const [x, z] of [[-1.4,-1.6],[1.4,-1.6],[-1.4,1.6],[1.4,1.6]]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(wr, wr, 0.5, 12), wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(x, wr, z);
        w.castShadow = true;
        g.add(w); this.wheels.push(w);
      }
    }

    // Shield bubble (hidden until active).
    const shieldGeo = new THREE.SphereGeometry(4, 16, 12);
    const shieldMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.shieldMesh.position.y = 1.5;
    g.add(this.shieldMesh);

    // Headlights for atmosphere.
    const light = new THREE.PointLight(0xfff0cc, 0.6, 24);
    light.position.set(0, 1.4, 3.2);
    g.add(light);

    // Name billboard for AI.
    if (!this.isPlayer) {
      this.label = this._makeLabel(this.name);
      this.label.position.y = 4.2;
      g.add(this.label);
    }

    this.group = g;
    this.bodyMat = bodyMat;
    this.scene.add(g);

    // suspension reference heights
    this.wheelBaseY = this.wheels.map(w => w.position.y);
  }

  _makeLabel(text) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const ctx = c.getContext("2d");
    ctx.font = "bold 30px Segoe UI"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(0,0,256,64);
    ctx.fillStyle = "#ff5722"; ctx.fillText(text, 128, 32);
    const tex = new THREE.CanvasTexture(c);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.scale.set(6, 1.5, 1);
    return spr;
  }

  spawn(pos, heading) {
    this.pos.copy(pos);
    this.heading = heading;
    this.group.position.copy(pos);
    this.group.rotation.y = heading;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    // Brief spawn protection so the start-line scrum / hazards can't insta-kill.
    this.invuln = 3.0;
  }

  forwardVec() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  // ---------- Driving physics ----------
  // controls: { throttle:-1..1, steer:-1..1, boost:bool, brake:bool }
  drive(controls, dt, grip) {
    if (!this.alive) return;
    const disabled = this.empTimer > 0;
    let throttle = disabled ? 0 : controls.throttle;
    let steer = disabled ? 0 : controls.steer;

    // Boost handling.
    this.boostActive = controls.boost && this.boostFuel > 1 && throttle > 0 && !disabled;
    if (this.boostActive) { this.boostFuel = Math.max(0, this.boostFuel - 28 * dt); }
    else { this.boostFuel = Math.min(this.boostMax, this.boostFuel + 12 * dt); }
    const boostMul = this.boostActive ? 1.55 : 1;

    // Acceleration along heading. SPEED_SCALE converts the km/h-style stat into
    // world units/sec (the km/h readout divides back out by the same scale).
    const maxSpd = this.topSpeed * Vehicle.SPEED_SCALE * boostMul; // world units/s
    // Arcade acceleration: punchier from a standstill, easing off near top speed.
    const speed01 = Math.min(1, Math.abs(this.speed) / Math.max(1, maxSpd));
    const accel = this.accelRate * Vehicle.ACCEL_SCALE * (1.4 - 0.5 * speed01) * boostMul;

    // Handbrake drift: hold while moving to break rear grip and swing the tail out.
    // Scrubs a little speed and sharpens the turn; releasing snaps grip back so you
    // rocket out of the slide in the new direction.
    const drifting = controls.drift && Math.abs(this.speed) > maxSpd * 0.18 && !disabled;
    this.drifting = drifting;

    if (controls.brake) {
      this.speed *= Math.pow(0.04, dt); // hard brake (AI)
    } else if (throttle !== 0) {
      this.speed += accel * throttle * dt;
    } else {
      this.speed *= Math.pow(0.78, dt); // gentle coasting so you keep momentum
    }
    if (drifting) this.speed *= Math.pow(0.72, dt); // bleed some speed mid-slide
    // clamp
    const revMax = maxSpd * 0.4;
    this.speed = Math.max(-revMax, Math.min(maxSpd, this.speed));

    // Steering scales with speed (less effective at crawl & very high speed).
    const speedFactor = Math.min(1, Math.abs(this.speed) / (maxSpd * 0.25));
    const turnRate = (1.6 * this.handling) * speedFactor * (drifting ? 1.7 : 1) * Math.sign(this.speed || 1);
    this.angVel = steer * turnRate;
    this.heading -= this.angVel * dt;

    // Build velocity from forward direction, blended with previous velocity for drift.
    const fwd = this.forwardVec();
    const desired = fwd.clone().multiplyScalar(this.speed);
    let effGrip = this.ignoreGrip ? 0.95 : grip;
    if (drifting) effGrip *= 0.25; // rear steps out — velocity lags behind facing
    // grip = how quickly velocity aligns to facing. Low grip → drift.
    const align = 1 - Math.pow(1 - effGrip, dt * 60);
    this.vel.lerp(desired, align);

    // Integrate.
    const move = this.vel.clone().multiplyScalar(dt);
    this.pos.add(move);
    this.distanceTravelled += move.length();

    // Arena bounds (soft wall).
    const limit = 380;
    if (Math.abs(this.pos.x) > limit) { this.pos.x = Math.sign(this.pos.x) * limit; this.vel.x *= -0.4; this.speed *= 0.6; }
    if (Math.abs(this.pos.z) > limit) { this.pos.z = Math.sign(this.pos.z) * limit; this.vel.z *= -0.4; this.speed *= 0.6; }

    if (this.empTimer > 0) this.empTimer -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.flashTimer > 0) { this.flashTimer -= dt; }

    // Shield regen / decay.
    this.shieldActive = controls.shield && this.shield > 0 && !disabled;
    if (!this.shieldActive && this.shield < this.maxShield) this.shield = Math.min(this.maxShield, this.shield + 4 * dt);

    // Weapon timers.
    for (const w of this.weapons) {
      if (w.cooldown > 0) w.cooldown -= dt;
      if (w.reloading > 0) { w.reloading -= dt; if (w.reloading <= 0) w.ammo = w.def.mag; }
    }
  }

  // ---------- Visual sync (suspension, roll, wheels, flash) ----------
  syncVisual(dt) {
    this.group.position.copy(this.pos);
    this.group.position.y = this.def.body === "hover" ? 1.2 + Math.sin(performance.now()*0.004)*0.25 : this.pos.y;
    // Body roll based on angular velocity, pitch based on accel.
    const targetRoll = -this.angVel * 0.4;
    const targetPitch = -this.speed * 0.0; // subtle
    this.group.rotation.y = this.heading;
    this.group.rotation.z += (targetRoll - this.group.rotation.z) * Math.min(1, dt * 8);
    // Suspension bounce
    const bounce = Math.sin(performance.now() * 0.02) * Math.min(0.06, Math.abs(this.speed) * 0.004);
    this.group.position.y += bounce;
    // Wheel spin
    if (this.def.body !== "hover") {
      for (const w of this.wheels) w.rotation.x -= this.speed * dt * 0.6;
    }
    // Hit flash
    if (this.flashTimer > 0) {
      this.bodyMat.emissive.setHex(0xff3322);
      this.bodyMat.emissiveIntensity = this.flashTimer * 3;
    } else {
      this.bodyMat.emissiveIntensity = 0;
    }
    // Shield bubble opacity
    const targetOp = this.shieldActive ? 0.35 : (this.shield > 0 ? 0.12 : 0);
    this.shieldMesh.material.opacity += (targetOp - this.shieldMesh.material.opacity) * Math.min(1, dt * 6);
    this.shieldMesh.rotation.y += dt * 0.5;
    // Billboard labels always face up-vector (sprites auto-face camera)
  }

  aimTurretAt(worldPoint, dt) {
    const local = this.group.worldToLocal(worldPoint.clone());
    const angle = Math.atan2(local.x, local.z);
    let cur = this.turret.rotation.y;
    let diff = angle - cur;
    while (diff > Math.PI) diff -= Math.PI*2;
    while (diff < -Math.PI) diff += Math.PI*2;
    this.turret.rotation.y += diff * Math.min(1, dt * 8);
  }

  barrelWorldTip() {
    return this.barrelTip.getWorldPosition(new THREE.Vector3());
  }

  // World-space direction the gun barrel is pointing (drives projectile aim).
  barrelDir() {
    const tip = this.barrelTip.getWorldPosition(new THREE.Vector3());
    const base = this.turret.getWorldPosition(new THREE.Vector3());
    const d = tip.sub(base); d.y = 0;
    return d.lengthSq() < 1e-5 ? this.forwardVec() : d.normalize();
  }

  // ---------- Combat ----------
  takeDamage(amount, fx, source = null) {
    if (!this.alive || this.invuln > 0) return false;
    amount *= this.isPlayer ? (window.__dmgTaken || 1) : 1;
    if (this.shieldActive && this.shield > 0) amount *= 0.25; // active shield greatly reduces
    // Drain shield first.
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed; amount -= absorbed;
    }
    this.hp -= amount;
    this.flashTimer = 0.18;
    if (this.hp <= 0) { this.hp = 0; this.alive = false; return true; } // destroyed
    return false;
  }

  rechargeShield(amount) { this.shield = Math.min(this.maxShield, this.shield + amount); }
  repair(amount) { this.hp = Math.min(this.maxHp, this.hp + amount); }

  destroy() {
    this.scene.remove(this.group);
  }

  get speedKmh() { return Math.abs(this.speed) / Vehicle.SPEED_SCALE; }
  get hp01() { return this.hp / this.maxHp; }
  get shield01() { return this.maxShield ? this.shield / this.maxShield : 0; }
  get boost01() { return this.boostFuel / this.boostMax; }
}

// Tuning constants for the arcade driving model.
Vehicle.SPEED_SCALE = 0.16;  // world units/sec per km/h stat (bigger = faster movement)
Vehicle.ACCEL_SCALE = 0.34;  // base acceleration multiplier
