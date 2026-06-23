/* ============================================================
   effects.js — Particle & visual FX manager.
   Pools point-sprite particles for explosions, fire, smoke,
   sparks and bullet tracers, plus screen-space helpers for
   shake and floating damage numbers.
   ============================================================ */

import * as THREE from "three";

// Soft radial sprite texture generated once and reused by all particles.
function makeParticleTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.85)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.tex = makeParticleTexture();
    this.particles = [];     // active particle meshes
    this.tracers = [];       // active tracer line segments
    this.pool = [];          // recycled sprite meshes
    this.shakeAmount = 0;
    this.shakeDecay = 6;
    this._baseCamOffset = new THREE.Vector3();
    this.floatingLayer = document.getElementById("floating-layer");
  }

  // ---------- Particle helpers ----------
  _acquire(color, size) {
    let mesh = this.pool.pop();
    if (!mesh) {
      const mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      mesh = new THREE.Sprite(mat);
      this.scene.add(mesh);
    }
    mesh.visible = true;
    mesh.material.color.setHex(color);
    mesh.material.opacity = 1;
    mesh.material.blending = THREE.AdditiveBlending;
    mesh.scale.setScalar(size);
    return mesh;
  }
  _release(mesh) { mesh.visible = false; this.pool.push(mesh); }

  spawnParticle(pos, vel, opts = {}) {
    const {
      color = 0xffaa33, size = 1, life = 0.7, grav = -4,
      drag = 0.92, fade = true, grow = 0, blending = "add",
    } = opts;
    const m = this._acquire(color, size);
    m.position.copy(pos);
    if (blending === "normal") m.material.blending = THREE.NormalBlending;
    this.particles.push({ m, vel: vel.clone(), life, maxLife: life, grav, drag, fade, grow, size });
  }

  // ---------- Composite FX ----------
  explosion(pos, scale = 1, color = 0xff6622, big = false) {
    const n = Math.floor((big ? 36 : 18) * scale);
    // fireball core
    for (let i = 0; i < n; i++) {
      const dir = new THREE.Vector3((Math.random()-0.5), Math.random()*0.9, (Math.random()-0.5)).normalize();
      const sp = (3 + Math.random() * 7) * scale;
      this.spawnParticle(pos, dir.multiplyScalar(sp), {
        color: i % 3 === 0 ? 0xffdd55 : color, size: (1.2 + Math.random()*1.6) * scale,
        life: 0.4 + Math.random()*0.5, grav: 2, drag: 0.88, grow: 1.5,
      });
    }
    // smoke puffs
    for (let i = 0; i < n * 0.6; i++) {
      const dir = new THREE.Vector3((Math.random()-0.5), Math.random()*0.6+0.2, (Math.random()-0.5)).normalize();
      this.spawnParticle(pos, dir.multiplyScalar((1+Math.random()*3)*scale), {
        color: 0x444444, size: (1.6+Math.random()*2)*scale, life: 0.9+Math.random()*0.8,
        grav: 1.2, drag: 0.9, grow: 2.4, blending: "normal",
      });
    }
    // sparks
    this.sparks(pos, 0xffcc66, Math.floor(14*scale), 9*scale);
    this.shake(big ? 0.9 : 0.45);
  }

  sparks(pos, color = 0xffdd66, count = 10, speed = 7) {
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3((Math.random()-0.5), Math.random()*0.8+0.1, (Math.random()-0.5)).normalize();
      this.spawnParticle(pos, dir.multiplyScalar(speed*(0.5+Math.random())), {
        color, size: 0.25+Math.random()*0.3, life: 0.3+Math.random()*0.3, grav: -10, drag: 0.96, fade: true,
      });
    }
  }

  fire(pos, scale = 1) {
    for (let i = 0; i < 3; i++) {
      const dir = new THREE.Vector3((Math.random()-0.5)*0.4, 1, (Math.random()-0.5)*0.4);
      this.spawnParticle(pos, dir.multiplyScalar(2.4*scale), {
        color: i === 0 ? 0xff3300 : 0xffaa22, size: (0.8+Math.random()*0.6)*scale,
        life: 0.4+Math.random()*0.3, grav: 2, drag: 0.9, grow: 1.2,
      });
    }
  }

  smoke(pos, scale = 1, color = 0x333333) {
    this.spawnParticle(pos, new THREE.Vector3((Math.random()-0.5)*0.6, 1.4, (Math.random()-0.5)*0.6), {
      color, size: (1+Math.random())*scale, life: 1.0+Math.random()*0.6,
      grav: 0.6, drag: 0.92, grow: 2.2, blending: "normal",
    });
  }

  exhaust(pos, color = 0x88ccff) {
    this.spawnParticle(pos, new THREE.Vector3((Math.random()-0.5)*0.5, 0.3, (Math.random()-0.5)*0.5), {
      color, size: 0.4+Math.random()*0.4, life: 0.35, grav: 1, drag: 0.9, grow: 1.4,
    });
  }

  // Bullet tracer: short bright line that fades quickly.
  tracer(from, to, color = 0xffee88) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.08, maxLife: 0.08 });
  }

  // Expanding ring shockwave (EMP / big blasts).
  shockwave(pos, color = 0x00e5ff, maxR = 14) {
    const geo = new THREE.RingGeometry(0.4, 0.7, 32);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(pos); ring.position.y += 0.5;
    this.scene.add(ring);
    this.particles.push({ ring, maxR, life: 0.6, maxLife: 0.6, isRing: true });
  }

  // ---------- Screen shake ----------
  shake(amount) {
    if (!window.__shakeEnabled) return;
    this.shakeAmount = Math.min(1.4, this.shakeAmount + amount);
  }

  // ---------- Floating damage numbers (DOM, projected) ----------
  floatingNumber(worldPos, text, color = "#ffd54f") {
    const v = worldPos.clone().project(this.camera);
    if (v.z > 1) return; // behind camera
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const el = document.createElement("div");
    el.className = "float-text";
    el.textContent = text;
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.style.color = color;
    this.floatingLayer.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  // ---------- Per-frame update ----------
  update(dt) {
    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.isRing) {
        const t = 1 - p.life / p.maxLife;
        const r = 0.5 + t * p.maxR;
        p.ring.scale.setScalar(r);
        p.ring.material.opacity = 0.8 * (1 - t);
        if (p.life <= 0) { this.scene.remove(p.ring); p.ring.geometry.dispose(); p.ring.material.dispose(); this.particles.splice(i, 1); }
        continue;
      }
      if (p.life <= 0) { this._release(p.m); this.particles.splice(i, 1); continue; }
      p.vel.y += p.grav * dt;
      p.vel.multiplyScalar(p.drag);
      p.m.position.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      if (p.fade) p.m.material.opacity = t;
      if (p.grow) p.m.scale.setScalar(p.size * (1 + (1 - t) * p.grow));
    }
    // tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line); tr.line.geometry.dispose(); tr.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.line.material.opacity = (tr.life / tr.maxLife) * 0.9;
      }
    }
    // shake decay handled by game camera using this.shakeAmount
    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * dt * this.shakeAmount);
      if (this.shakeAmount < 0.001) this.shakeAmount = 0;
    }
  }

  // Returns a small random offset vector for the camera based on shake.
  shakeOffset() {
    if (this.shakeAmount <= 0) return null;
    const a = this.shakeAmount;
    return new THREE.Vector3(
      (Math.random() - 0.5) * a * 2,
      (Math.random() - 0.5) * a * 2,
      (Math.random() - 0.5) * a * 1.2
    );
  }
}
