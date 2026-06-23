/* ============================================================
   world.js — Procedural arena & biome construction.
   Builds lighting, fog, animated sky, terrain, the racing
   circuit (with waypoints used by AI + lap logic), destructible
   props, biome hazards and collectible pickups.
   ============================================================ */

import * as THREE from "three";

const ARENA = 320; // half-extent of the playable square

export class World {
  constructor(scene, biome, effects) {
    this.scene = scene;
    this.biome = biome;
    this.effects = effects;
    this.props = [];       // destructible objects { mesh, hp, radius, alive }
    this.hazards = [];      // { mesh, type, radius, pos, ... }
    this.pickups = [];      // { mesh, type, radius, value, alive }
    this.waypoints = [];    // THREE.Vector3 loop for racing/AI
    this.decorations = [];
    this.skyMat = null;
    this.time = 0;
    this._build();
  }

  _build() {
    this._lighting();
    this._sky();
    this._ground();
    this._track();
    this._props();
    this._hazards();
    this._pickups();
  }

  // ---------- Lighting ----------
  _lighting() {
    const b = this.biome;
    this.scene.fog = new THREE.FogExp2(b.fog, b.fogDensity);

    this.ambient = new THREE.AmbientLight(b.ambient, b.ambientIntensity);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight(b.sun, b.sunIntensity);
    this.sun.position.set(80, 140, 60);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = 180;
    this.sun.shadow.camera.left = -s; this.sun.shadow.camera.right = s;
    this.sun.shadow.camera.top = s; this.sun.shadow.camera.bottom = -s;
    this.sun.shadow.camera.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun);

    // Hemisphere fill for nicer ambient gradient.
    this.hemi = new THREE.HemisphereLight(b.sky[0], b.ground, 0.35);
    this.scene.add(this.hemi);

    // Neon point lights for cyber biome.
    if (b.neon) {
      for (let i = 0; i < 6; i++) {
        const col = [0xff2bd6, 0x00e5ff, 0x7c4dff][i % 3];
        const pl = new THREE.PointLight(col, 2.2, 90);
        pl.position.set((Math.random()-0.5)*ARENA, 14 + Math.random()*30, (Math.random()-0.5)*ARENA);
        this.scene.add(pl);
        this.decorations.push({ light: pl, baseI: 2.2, flicker: true });
      }
    }
  }

  // ---------- Animated sky dome ----------
  _sky() {
    const b = this.biome;
    const geo = new THREE.SphereGeometry(600, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        top: { value: new THREE.Color(b.sky[0]) },
        bottom: { value: new THREE.Color(b.sky[1]) },
        time: { value: 0 },
      },
      vertexShader: `varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 bottom; uniform float time; varying vec3 vp;
        // cheap value noise for moving clouds/aurora bands
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5); }
        void main(){
          float h = clamp((normalize(vp).y*0.5+0.5), 0.0, 1.0);
          vec3 col = mix(bottom, top, pow(h, 0.8));
          float band = sin(vp.x*0.01 + time*0.3) * sin(vp.z*0.012 - time*0.2);
          col += 0.06 * band * vec3(1.0,0.8,1.0);
          float n = hash(floor(vp.xz*0.02 + time*0.05));
          col += smoothstep(0.95,1.0,n) * 0.15;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.skyMat = mat;
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  // ---------- Ground ----------
  _ground() {
    const b = this.biome;
    const geo = new THREE.PlaneGeometry(ARENA * 2.4, ARENA * 2.4, 64, 64);
    geo.rotateX(-Math.PI / 2);
    // gentle undulation for terrain variety (kept low so racing stays fair)
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const d = Math.sqrt(x*x + z*z);
      const h = Math.sin(x*0.02)*Math.cos(z*0.02)*2.2 + Math.sin(d*0.03)*1.2;
      pos.setY(i, d > 120 ? h + (d-120)*0.05 : h * 0.3); // raise outer ring like a bowl wall
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: b.ground, roughness: 0.95, metalness: b.neon ? 0.3 : 0.05, flatShading: false });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.ground = ground;

    // scatter ground detail tiles (darker patches) for texture
    const tileGeo = new THREE.PlaneGeometry(10, 10);
    tileGeo.rotateX(-Math.PI/2);
    const tileMat = new THREE.MeshStandardMaterial({ color: b.ground2, roughness: 1, transparent: true, opacity: 0.55 });
    const tiles = new THREE.InstancedMesh(tileGeo, tileMat, 200);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 200; i++) {
      dummy.position.set((Math.random()-0.5)*ARENA*1.8, 0.06, (Math.random()-0.5)*ARENA*1.8);
      dummy.rotation.y = Math.random()*Math.PI;
      const sc = 0.5 + Math.random()*2;
      dummy.scale.set(sc, 1, sc);
      dummy.updateMatrix();
      tiles.setMatrixAt(i, dummy.matrix);
    }
    tiles.instanceMatrix.needsUpdate = true;
    tiles.receiveShadow = true;
    this.scene.add(tiles);
  }

  // ---------- Racing circuit + waypoints ----------
  _track() {
    // Rounded-rectangle loop described by a parametric curve.
    const rx = 150, rz = 110, corner = 0.55;
    const pts = [];
    const N = 48;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      // superellipse-ish shape for a chunky circuit
      const cx = Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), corner) * rx;
      const cz = Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), corner) * rz;
      pts.push(new THREE.Vector3(cx, 0, cz));
    }
    this.waypoints = pts;
    this.trackLength = 0;
    this._cum = [0];
    for (let i = 1; i <= pts.length; i++) {
      const a = pts[i - 1], bnode = pts[i % pts.length];
      this.trackLength += a.distanceTo(bnode);
      this._cum.push(this.trackLength);
    }

    // Visual road ribbon using a tube along a closed Catmull-Rom curve.
    const curve = new THREE.CatmullRomCurve3(pts, true, "catmullrom", 0.5);
    const roadGeo = new THREE.TubeGeometry(curve, 200, 9, 4, true);
    // flatten the tube into a ribbon by squashing Y
    const rp = roadGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) rp.setY(i, Math.min(rp.getY(i), 0.35));
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.8, metalness: 0.2 });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = true;
    road.position.y = 0.25;
    this.scene.add(road);

    // Start/finish line marker.
    const lineGeo = new THREE.PlaneGeometry(20, 4);
    lineGeo.rotateX(-Math.PI / 2);
    const lineCanvas = document.createElement("canvas");
    lineCanvas.width = 128; lineCanvas.height = 32;
    const lg = lineCanvas.getContext("2d");
    for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { lg.fillStyle = (x + y) % 2 ? "#fff" : "#111"; lg.fillRect(x*8, y*8, 8, 8); }
    const lineMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(lineCanvas) });
    const startLine = new THREE.Mesh(lineGeo, lineMat);
    startLine.position.copy(pts[0]); startLine.position.y = 0.4;
    this.scene.add(startLine);
    this.startPos = pts[0].clone();

    // Edge pylons with biome accent colour & glow.
    const pylonGeo = new THREE.CylinderGeometry(0.4, 0.6, 3, 6);
    const pylonMat = new THREE.MeshStandardMaterial({ color: this.biome.accent, emissive: this.biome.accent, emissiveIntensity: 0.6 });
    const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, pts.length * 2);
    const d = new THREE.Object3D();
    let pi = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], bnode = pts[(i + 1) % pts.length];
      const dir = bnode.clone().sub(a).normalize();
      const normal = new THREE.Vector3(-dir.z, 0, dir.x);
      for (const side of [-1, 1]) {
        d.position.copy(a).addScaledVector(normal, side * 11);
        d.position.y = 1.5; d.updateMatrix();
        pylons.setMatrixAt(pi++, d.matrix);
      }
    }
    pylons.instanceMatrix.needsUpdate = true;
    pylons.castShadow = true;
    this.scene.add(pylons);
  }

  // Returns a point and forward direction at a normalised lap progress [0,1).
  pointAt(t) {
    t = ((t % 1) + 1) % 1;
    const dist = t * this.trackLength;
    let i = 0;
    while (i < this._cum.length - 1 && this._cum[i + 1] < dist) i++;
    const segT = (dist - this._cum[i]) / (this._cum[i + 1] - this._cum[i] || 1);
    const a = this.waypoints[i], bnode = this.waypoints[(i + 1) % this.waypoints.length];
    return a.clone().lerp(bnode, segT);
  }

  // Map a world position to its nearest progress value along the loop [0,1).
  progressOf(pos) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < this.waypoints.length; i++) {
      const d = this.waypoints[i].distanceToSquared(pos);
      if (d < bestD) { bestD = d; best = i; }
    }
    return this._cum[best] / this.trackLength;
  }

  // Spawn positions arranged on the start grid.
  startGrid(n) {
    const out = [];
    const fwd = this.waypoints[1].clone().sub(this.waypoints[0]).normalize();
    const normal = new THREE.Vector3(-fwd.z, 0, fwd.x);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 2), col = (i % 2) ? 1 : -1;
      const p = this.startPos.clone()
        .addScaledVector(fwd, -row * 8 - 2)
        .addScaledVector(normal, col * 4);
      p.y = 0.6;
      out.push({ pos: p, heading: Math.atan2(fwd.x, fwd.z) });
    }
    return out;
  }

  // ---------- Destructible props ----------
  _props() {
    const b = this.biome;
    const types = [
      { geo: new THREE.CylinderGeometry(1.1, 1.1, 2.4, 10), hp: 30, y: 1.2, color: 0xcc4422, radius: 1.4, kind: "barrel", explosive: true },
      { geo: new THREE.BoxGeometry(2.2, 2.2, 2.2), hp: 45, y: 1.1, color: b.propColor, radius: 1.6, kind: "crate" },
      { geo: new THREE.BoxGeometry(5, 3, 1.4), hp: 90, y: 1.5, color: b.propColor, radius: 2.6, kind: "wall" },
    ];
    for (let i = 0; i < 70; i++) {
      const t = types[Math.floor(Math.random() * types.length)];
      const mat = new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.8, metalness: 0.3, emissive: t.explosive ? 0x551100 : 0x000000, emissiveIntensity: t.explosive ? 0.3 : 0 });
      const mesh = new THREE.Mesh(t.geo, mat);
      // Props act as cover lining the track but never block the racing line itself.
      const p = this._spot(t.radius + 6);
      mesh.position.set(p.x, t.y, p.z);
      mesh.rotation.y = Math.random() * Math.PI;
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.props.push({ mesh, hp: t.hp, maxHp: t.hp, radius: t.radius, alive: true, kind: t.kind, explosive: !!t.explosive });
    }
  }

  _nearTrack(p, margin) {
    for (const w of this.waypoints) if (w.distanceTo(p) < margin) return true;
    return false;
  }

  // Find a ground position that is clear of the racing line and the start grid.
  _spot(minTrack) {
    for (let k = 0; k < 30; k++) {
      const p = new THREE.Vector3((Math.random()-0.5)*ARENA*1.7, 0, (Math.random()-0.5)*ARENA*1.7);
      if (this.startPos && p.distanceTo(this.startPos) < 30) continue;
      if (!this._nearTrack(p, minTrack)) return p;
    }
    // fallback: shove it into a far corner well away from everything
    return new THREE.Vector3((Math.random()<0.5?-1:1)*ARENA*1.3, 0, (Math.random()<0.5?-1:1)*ARENA*1.3);
  }

  // ---------- Biome hazards ----------
  _hazards() {
    const b = this.biome;
    const count = b.hazard === "mortar" || b.hazard === "debris" || b.hazard === "traffic" ? 0 : 14;
    for (let i = 0; i < count; i++) {
      let mesh, radius = 5;
      // Hazards can threaten the mid-track but never the start grid.
      const p = this._spot(9);
      if (b.hazard === "lava") {
        const geo = new THREE.CircleGeometry(5 + Math.random()*3, 16); geo.rotateX(-Math.PI/2);
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xff3300, emissive: 0xff5500, emissiveIntensity: 1.2, roughness: 0.4 }));
        mesh.position.set(p.x, 0.15, p.z); radius = geo.parameters.radius;
      } else if (b.hazard === "ice") {
        const geo = new THREE.CircleGeometry(6 + Math.random()*4, 16); geo.rotateX(-Math.PI/2);
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xaaddff, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.7 }));
        mesh.position.set(p.x, 0.12, p.z); radius = geo.parameters.radius;
      } else if (b.hazard === "toxic") {
        const geo = new THREE.CircleGeometry(6 + Math.random()*3, 16); geo.rotateX(-Math.PI/2);
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x88ff22, emissive: 0x223300, roughness: 0.6, transparent: true, opacity: 0.8 }));
        mesh.position.set(p.x, 0.12, p.z); radius = geo.parameters.radius;
      } else { // mines (desert)
        const geo = new THREE.CylinderGeometry(0.5, 0.6, 0.3, 8);
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.7 }));
        mesh.position.set(p.x, 0.2, p.z); radius = 1.6;
      }
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.hazards.push({ mesh, type: b.hazard, radius, pos: mesh.position.clone(), armed: true });
    }
  }

  // ---------- Pickups (crystals / repair / ammo) ----------
  _pickups() {
    for (let i = 0; i < 18; i++) {
      const r = Math.random();
      const type = r < 0.6 ? "crystal" : r < 0.82 ? "repair" : "ammo";
      this.spawnPickup(type, new THREE.Vector3((Math.random()-0.5)*ARENA*1.4, 1.4, (Math.random()-0.5)*ARENA*1.4));
    }
  }

  spawnPickup(type, pos) {
    let color, geo;
    if (type === "crystal") { color = 0x00e5ff; geo = new THREE.OctahedronGeometry(1.0); }
    else if (type === "repair") { color = 0x4caf50; geo = new THREE.BoxGeometry(1.4, 1.4, 1.4); }
    else { color = 0xffd54f; geo = new THREE.TetrahedronGeometry(1.1); }
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, metalness: 0.4, roughness: 0.3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.castShadow = true;
    // glow halo
    const halo = new THREE.PointLight(color, 1.4, 12);
    mesh.add(halo);
    this.scene.add(mesh);
    const pk = { mesh, type, radius: 2.2, alive: true, value: type === "crystal" ? 1 : type === "repair" ? 30 : 1, spin: Math.random() * Math.PI };
    this.pickups.push(pk);
    return pk;
  }

  // ---------- Mortar / debris dynamic hazards (called by game) ----------
  // returns a strike position near a target, used for warzone/ruins biomes
  randomStrikeNear(pos, spread = 30) {
    return new THREE.Vector3(pos.x + (Math.random()-0.5)*spread, 0, pos.z + (Math.random()-0.5)*spread);
  }

  damageProp(prop, dmg) {
    prop.hp -= dmg;
    if (prop.hp <= 0 && prop.alive) {
      prop.alive = false;
      const p = prop.mesh.position.clone();
      this.scene.remove(prop.mesh);
      prop.mesh.geometry.dispose(); prop.mesh.material.dispose();
      this.effects.explosion(p, prop.explosive ? 1.4 : 0.8, prop.explosive ? 0xff5522 : 0x886644, prop.explosive);
      // drop a chance of scrap pickup
      if (Math.random() < 0.3) this.spawnPickup("ammo", new THREE.Vector3(p.x, 1.4, p.z));
      return prop.explosive ? { splash: 8, dmg: 30, pos: p } : null;
    }
    return null;
  }

  update(dt, time) {
    this.time = time;
    if (this.skyMat) this.skyMat.uniforms.time.value = time;
    // spin & bob pickups
    for (const pk of this.pickups) {
      if (!pk.alive) continue;
      pk.spin += dt * 1.6;
      pk.mesh.rotation.y = pk.spin;
      pk.mesh.position.y = 1.4 + Math.sin(time * 2 + pk.spin) * 0.3;
    }
    // flicker neon lights
    for (const dec of this.decorations) {
      if (dec.flicker) dec.light.intensity = dec.baseI * (0.7 + Math.random() * 0.5);
    }
    // pulse lava glow
    for (const h of this.hazards) {
      if (h.type === "lava") h.mesh.material.emissiveIntensity = 1.0 + Math.sin(time * 3 + h.pos.x) * 0.4;
    }
  }

  removePickup(pk) {
    pk.alive = false;
    this.scene.remove(pk.mesh);
    pk.mesh.geometry.dispose(); pk.mesh.material.dispose();
  }

  static get ARENA() { return ARENA; }
}
