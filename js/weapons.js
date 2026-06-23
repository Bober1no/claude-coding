/* ============================================================
   weapons.js — Projectile & weapon-resolution system.
   Owns all in-flight projectiles, mines and bombs; resolves
   firing (ammo / cooldown / reload), movement, homing, and
   collision against vehicles and destructible props. Emits a
   list of combat events the game layer turns into score/XP/FX.
   ============================================================ */

import * as THREE from "three";

const VEHICLE_RADIUS = 2.6;
// Projectile launch speed = def.speed * PROJ_SPEED (world units/sec). Cars top out
// around 38-51 u/s, so this keeps every round comfortably faster than its targets.
const PROJ_SPEED = 0.45;
// AI shots that land on other AI are heavily reduced so rivals stop wiping each
// other out — the player still takes (and deals) full damage.
const AI_FRIENDLY_FIRE = 0.35;

export class WeaponSystem {
  constructor(scene, world, effects, audio) {
    this.scene = scene;
    this.world = world;
    this.effects = effects;
    this.audio = audio;
    this.projectiles = [];
    this._extraEvents = []; // events generated outside update() (e.g. EMP at fire time)
  }

  // Attempt to fire `vehicle`'s weapon in `slot`. Returns true if a shot left the barrel.
  fire(vehicle, slot, targets) {
    if (!vehicle.alive || vehicle.empTimer > 0) return false;
    const w = vehicle.weapons[slot];
    if (!w || w.cooldown > 0 || w.reloading > 0) return false;
    if (w.ammo <= 0) { w.reloading = w.def.reload; return false; }

    const def = w.def;
    w.ammo--;
    w.cooldown = def.cooldown * vehicle.weaponCdMult;
    if (w.ammo <= 0) w.reloading = def.reload;

    const dmg = def.dmg * vehicle.weaponDmgMult;
    const origin = vehicle.barrelWorldTip();
    const fwd = vehicle.barrelDir();

    this.audio.shoot(def.type);

    switch (def.type) {
      case "emp": this._fireEMP(vehicle, origin, dmg, targets); break;
      case "mine": this._dropMine(vehicle, dmg); break;
      case "bomb": this._dropBomb(vehicle, dmg); break;
      case "homing": this._spawnProjectile(vehicle, origin, fwd, def, dmg, this._nearestTarget(vehicle, targets)); break;
      default: this._spawnProjectile(vehicle, origin, fwd, def, dmg, null);
    }
    return true;
  }

  _nearestTarget(vehicle, targets) {
    let best = null, bestD = Infinity;
    for (const t of targets) {
      if (t === vehicle || !t.alive) continue;
      const d = t.pos.distanceToSquared(vehicle.pos);
      if (d < bestD && d < 90 * 90) { bestD = d; best = t; }
    }
    return best;
  }

  _spawnProjectile(vehicle, origin, fwd, def, dmg, homing) {
    const dir = fwd.clone();
    if (def.spread) {
      dir.x += (Math.random() - 0.5) * def.spread * 2;
      dir.z += (Math.random() - 0.5) * def.spread * 2;
      dir.normalize();
    }
    // Inherit a little of the shooter's velocity for feel.
    const speed = def.speed * PROJ_SPEED;
    const vel = dir.multiplyScalar(speed).addScaledVector(vehicle.vel, 0.15);

    let mesh;
    if (def.type === "bullet") {
      mesh = null; // bullets render as tracers only (perf)
    } else {
      const geo = def.type === "shell"
        ? new THREE.SphereGeometry(0.35, 8, 8)
        : new THREE.CylinderGeometry(0.18, 0.18, 1.2, 8);
      const mat = new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 1 });
      mesh = new THREE.Mesh(geo, mat);
      if (def.type !== "shell") mesh.rotation.x = Math.PI / 2;
      mesh.position.copy(origin);
      this.scene.add(mesh);
    }

    this.projectiles.push({
      mesh, pos: origin.clone(), vel, dir, def, dmg,
      owner: vehicle, life: def.type === "bullet" ? 0.8 : 5.0,
      type: def.type, radius: def.type === "rocket" || def.type === "shell" ? 1.0 : 0.6,
      homing, splash: def.type === "rocket" ? 7 : def.type === "shell" ? 4 : def.type === "homing" ? 6 : 0,
      prevPos: origin.clone(),
    });
  }

  _dropMine(vehicle, dmg) {
    const pos = vehicle.pos.clone().addScaledVector(vehicle.forwardVec(), -4);
    pos.y = 0.4;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.8, 0.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff0000, emissiveIntensity: 0.4, metalness: 0.7 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, pos, vel: new THREE.Vector3(), def: { color: 0xff0000 }, dmg, owner: vehicle, life: 18, type: "mine", radius: 3, splash: 6, arm: 0.8, blink: 0 });
  }

  _dropBomb(vehicle, dmg) {
    const pos = vehicle.pos.clone().addScaledVector(vehicle.forwardVec(), -4);
    pos.y = 0.8;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6 }));
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, pos, vel: new THREE.Vector3(), def: { color: 0xff5522 }, dmg, owner: vehicle, life: 3.0, type: "bomb", radius: 3.5, splash: 8, fuse: 2.0, blink: 0 });
  }

  _fireEMP(vehicle, origin, dmg, targets) {
    this.effects.shockwave(vehicle.pos.clone(), 0x00e5ff, 22);
    this.effects.shake(0.4);
    for (const t of targets) {
      if (t === vehicle || !t.alive) continue;
      if (t.pos.distanceTo(vehicle.pos) < 22) {
        t.empTimer = Math.max(t.empTimer, 2.2);
        const dealt = dmg * this._ffMult(vehicle, t);
        const killed = t.takeDamage(dealt, this.effects, vehicle);
        this._extraEvents.push({ type: killed ? "kill" : "hit", target: t, owner: vehicle, dmg: dealt, pos: t.pos.clone(), killed });
      }
    }
  }

  // AI shots hitting other AI deal heavily reduced damage; everything else is full.
  _ffMult(owner, target) {
    return (owner && !owner.isPlayer && target && !target.isPlayer) ? AI_FRIENDLY_FIRE : 1;
  }

  // Resolve a blast at `pos` affecting all vehicles & props in radius.
  _blast(pos, radius, dmg, owner, vehicles, big = false) {
    this.effects.explosion(pos, big ? 1.4 : 1.0, 0xff5522, big);
    if (owner && owner.isPlayer) this.effects.shake(big ? 0.32 : 0.2);
    for (const v of vehicles) {
      if (!v.alive) continue;
      const d = v.pos.distanceTo(pos);
      if (d < radius + VEHICLE_RADIUS) {
        const falloff = 1 - d / (radius + VEHICLE_RADIUS);
        const applied = dmg * (0.4 + 0.6 * falloff) * this._ffMult(owner, v);
        // Shove the target away from the blast for weighty explosions.
        const push = v.pos.clone().sub(pos); push.y = 0;
        if (push.lengthSq() > 1e-4) v.vel.addScaledVector(push.normalize(), Math.min(10, applied * 0.22));
        const killed = v.takeDamage(applied, this.effects, owner);
        this._pendingEvents.push({ type: killed ? "kill" : "hit", target: v, owner, dmg: applied, pos: v.pos.clone(), killed });
      }
    }
    for (const p of this.world.props) {
      if (!p.alive) continue;
      if (p.mesh.position.distanceTo(pos) < radius + p.radius) this.world.damageProp(p, dmg);
    }
  }

  // ---------- Per-frame update ----------
  update(dt, vehicles) {
    this._pendingEvents = this._extraEvents;
    this._extraEvents = [];
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      let remove = false;

      if (p.type === "mine") {
        if (p.arm > 0) p.arm -= dt;
        p.blink += dt;
        p.mesh.material.emissiveIntensity = 0.3 + Math.abs(Math.sin(p.blink * 6)) * 0.6;
        // proximity trigger
        if (p.arm <= 0) {
          for (const v of vehicles) {
            if (v === p.owner || !v.alive) continue;
            if (v.pos.distanceTo(p.pos) < p.radius) { remove = true; break; }
          }
        }
        if (remove || p.life <= 0) { this._blast(p.pos, p.splash, p.dmg, p.owner, vehicles); this._kill(p, i); continue; }
        continue;
      }

      if (p.type === "bomb") {
        p.fuse -= dt; p.blink += dt;
        p.vel.y -= 9 * dt; p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < 0.6) { p.pos.y = 0.6; p.vel.set(0,0,0); }
        p.mesh.position.copy(p.pos);
        p.mesh.material.emissive = new THREE.Color(0xff0000);
        p.mesh.material.emissiveIntensity = Math.abs(Math.sin(p.blink * 8)) * 0.8;
        // contact or fuse
        let contact = false;
        for (const v of vehicles) { if (v !== p.owner && v.alive && v.pos.distanceTo(p.pos) < p.radius) { contact = true; break; } }
        if (contact || p.fuse <= 0 || p.life <= 0) { this._blast(p.pos, p.splash, p.dmg, p.owner, vehicles, true); this._kill(p, i); }
        continue;
      }

      // Moving projectiles (bullet/shell/rocket/homing)
      p.prevPos.copy(p.pos);
      if (p.homing && p.homing.alive && (p.type === "homing")) {
        // Lead the target a little and turn hard so missiles actually connect.
        const aim = p.homing.pos.clone().addScaledVector(p.homing.vel, 0.25);
        const toT = aim.sub(p.pos).normalize();
        p.dir.lerp(toT, Math.min(1, dt * 4.5)).normalize();
        const sp = p.def.speed * PROJ_SPEED;
        p.vel.copy(p.dir).multiplyScalar(sp);
        // wobbly smoke trail
        this.effects.smoke(p.pos.clone(), 0.4, 0x666666);
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.mesh) {
        p.mesh.position.copy(p.pos);
        if (p.type === "rocket" || p.type === "homing") {
          this.effects.exhaust(p.pos.clone().addScaledVector(p.dir, -0.8), p.def.color);
          p.mesh.lookAt(p.pos.clone().add(p.vel));
        }
      }

      // Bullets draw a tracer between previous & current position.
      if (p.type === "bullet") this.effects.tracer(p.prevPos, p.pos, p.def.color);

      // ---- Collision (segment vs spheres) ----
      // Generous hit radius (extra slack for the player) so shots feel like they connect.
      const hitR = VEHICLE_RADIUS + (p.radius || 0) + (p.owner.isPlayer ? 1.8 : 0.4);
      let hit = null;
      for (const v of vehicles) {
        if (v === p.owner || !v.alive) continue;
        if (this._segHit(p.prevPos, p.pos, v.pos, hitR)) { hit = v; break; }
      }
      let hitProp = null;
      if (!hit) {
        for (const pr of this.world.props) {
          if (!pr.alive) continue;
          if (this._segHit(p.prevPos, p.pos, pr.mesh.position, pr.radius)) { hitProp = pr; break; }
        }
      }

      if (hit) {
        if (p.splash > 0) {
          this._blast(p.pos.clone(), p.splash, p.dmg, p.owner, vehicles, p.type === "rocket");
        } else {
          const dealt = p.dmg * this._ffMult(p.owner, hit);
          const killed = hit.takeDamage(dealt, this.effects, p.owner);
          // Punchy feedback: knockback + spark burst scaled to the hit.
          hit.vel.addScaledVector(p.dir, Math.min(7, dealt * 0.16));
          this.effects.sparks(p.pos.clone(), 0xffcc66, 10 + Math.min(16, dealt * 0.4), 7);
          if (hit.isPlayer || p.owner.isPlayer) this.effects.shake(Math.min(0.35, 0.06 + dealt * 0.004));
          this.audio.hit();
          this._pendingEvents.push({ type: killed ? "kill" : "hit", target: hit, owner: p.owner, dmg: dealt, pos: hit.pos.clone(), killed });
        }
        this._kill(p, i); continue;
      }
      if (hitProp) {
        const res = this.world.damageProp(hitProp, p.dmg);
        if (p.splash > 0) this._blast(p.pos.clone(), p.splash, p.dmg, p.owner, vehicles);
        else this.effects.sparks(p.pos.clone(), 0xffaa44, 6, 5);
        // chain damage from exploding barrels
        if (res && res.splash) this._blast(res.pos, res.splash, res.dmg, p.owner, vehicles);
        this._kill(p, i); continue;
      }

      // Ground impact for arcing weapons / lifetime expiry.
      if (p.pos.y < 0.2 && (p.type === "rocket" || p.type === "shell")) {
        if (p.splash > 0) this._blast(p.pos.clone(), p.splash, p.dmg, p.owner, vehicles, p.type === "rocket");
        this._kill(p, i); continue;
      }
      if (p.life <= 0) { this._kill(p, i); }
    }
    return this._pendingEvents;
  }

  // Distance from point C to segment AB < r ?
  _segHit(a, b, c, r) {
    const ab = b.clone().sub(a);
    const len2 = ab.lengthSq() || 1e-6;
    let t = c.clone().sub(a).dot(ab) / len2;
    t = Math.max(0, Math.min(1, t));
    const closest = a.clone().addScaledVector(ab, t);
    return closest.distanceToSquared(c) < r * r;
  }

  _kill(p, i) {
    if (p.mesh) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
    this.projectiles.splice(i, 1);
  }

  clear() {
    for (const p of this.projectiles) if (p.mesh) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
    this.projectiles = [];
  }
}
