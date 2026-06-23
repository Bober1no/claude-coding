/* ============================================================
   ai.js — Competitive AI driver/gunner.
   Each opponent runs a small behaviour state machine: RACE,
   ATTACK, RETREAT and COLLECT. It follows the track waypoints,
   steers around obstacles, aims & fires weapons, boosts on
   straights, grabs pickups and upgrades, and coordinates loose
   flanking with team-mates. Difficulty scales aim, speed & nerve.
   ============================================================ */

import * as THREE from "three";

export class AIController {
  constructor(vehicle, world, difficulty) {
    this.v = vehicle;
    this.world = world;
    this.diff = difficulty;
    this.state = "RACE";
    this.target = null;            // current combat target vehicle
    this.aimTarget = new THREE.Vector3();
    this.wpIndex = 0;              // current waypoint goal
    this.reactionTimer = 0;        // throttles decision changes
    this.fireTimer = 0;
    this.boostTimer = Math.random() * 3;
    this.personality = {
      aggression: 0.4 + Math.random() * 0.6,
      caution: 0.3 + Math.random() * 0.5,
      flank: Math.random() < 0.5 ? 1 : -1,
      // How strongly this driver prefers hunting the player over other rivals
      // (multiplies the player's perceived distance). 0.55 = keen on the player,
      // 1.0 = neutral / fights whoever's nearest. The spread means the player is
      // usually the favourite target, but a closer rival can still pull aggro —
      // so it never collapses into the whole pack dog-piling the player.
      playerBias: 0.55 + Math.random() * 0.45,
    };
    // pick nearest waypoint to start
    this.wpIndex = this._nearestWaypoint(vehicle.pos);
  }

  _nearestWaypoint(pos) {
    let best = 0, bd = Infinity;
    const wps = this.world.waypoints;
    for (let i = 0; i < wps.length; i++) {
      const d = wps[i].distanceToSquared(pos);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // Main decision tick. ctx = { vehicles, player, mode, pickups }
  think(dt, ctx) {
    this.reactionTimer -= dt;
    this.fireTimer -= dt;
    this.boostTimer -= dt;

    const v = this.v;
    const controls = { throttle: 1, steer: 0, boost: false, brake: false, shield: false, fire1: false, fire2: false, aimTarget: null };
    if (!v.alive || v.empTimer > 0) { controls.throttle = 0; return controls; }

    // --- Choose behaviour state (reassess periodically) ---
    if (this.reactionTimer <= 0) {
      this.reactionTimer = 0.25 + Math.random() * 0.3;
      this._pickState(ctx);
    }

    // --- Steering goal depends on state ---
    let goal;
    if (this.state === "RETREAT" && this.target) {
      // flee directly away from threat
      goal = v.pos.clone().add(v.pos.clone().sub(this.target.pos).setLength(40));
    } else if (this.state === "COLLECT" && this._pickupGoal) {
      goal = this._pickupGoal.mesh.position;
    } else if (this.state === "ATTACK" && this.target) {
      // intercept: aim slightly ahead, but keep moving along track for races
      const lead = this.target.pos.clone().addScaledVector(this.target.vel, 0.4);
      goal = (ctx.mode === "race")
        ? this._waypointGoal()                       // keep racing line
        : lead.addScaledVector(this._sideVec(), this.personality.flank * 6); // flank in combat
    } else {
      goal = this._waypointGoal();
    }

    // --- Obstacle avoidance (steer away from nearby props/hazards) ---
    const avoid = this._avoidVector(ctx);

    // --- Convert goal+avoid into steering ---
    const toGoal = goal.clone().sub(v.pos); toGoal.y = 0;
    const desired = toGoal.normalize().add(avoid).normalize();
    const fwd = v.forwardVec();
    const cross = fwd.x * desired.z - fwd.z * desired.x;
    const dot = fwd.dot(desired);
    controls.steer = THREE.MathUtils.clamp(cross * 2.2, -1, 1);

    // Slow into sharp corners; floor it on straights.
    const turning = Math.abs(controls.steer);
    controls.throttle = dot < -0.2 ? 1 : (turning > 0.6 ? 0.55 : 1) * this.diff.aiSpeed;
    if (dot < -0.4) controls.brake = false; // let it swing around rather than reverse

    // Boost on straightaways.
    if (this.boostTimer <= 0 && turning < 0.25 && v.boostFuel > 40) {
      controls.boost = true;
      if (v.boostFuel < 20) { controls.boost = false; this.boostTimer = 2 + Math.random() * 3; }
    }

    // --- Advance waypoint when reached ---
    const wp = this.world.waypoints[this.wpIndex];
    if (wp && v.pos.distanceTo(wp) < 16) {
      this.wpIndex = (this.wpIndex + 1) % this.world.waypoints.length;
    }

    // --- Combat: aim turret & fire ---
    if (this.target && this.target.alive && this.state !== "RETREAT") {
      const dist = v.pos.distanceTo(this.target.pos);
      if (dist < 80) {
        const lead = this.target.pos.clone().addScaledVector(this.target.vel, dist / 120);
        controls.aimTarget = lead;
        this.aimTarget.copy(lead);
        // fire if roughly facing target and skilled enough
        const toTarget = this.target.pos.clone().sub(v.pos).normalize();
        const facing = fwd.dot(toTarget);
        if (facing > 0.55 && this.fireTimer <= 0 && Math.random() < this.diff.aiAim) {
          controls.fire2 = true;
          controls.fire1 = dist < 50;
          this.fireTimer = 0.2 + (1 - this.personality.aggression) * 0.4;
        } else if (dist < 55 && Math.random() < this.diff.aiAim * 0.7) {
          controls.fire1 = true;
        }
      }
    }

    // --- Defensive shield when hurt & threatened ---
    if (v.hp01 < 0.4 && v.shield > 5 && this.target) controls.shield = true;

    return controls;
  }

  _pickState(ctx) {
    const v = this.v;
    // Retreat when badly hurt and a threat is near.
    const threat = this._nearestEnemy(ctx);
    if (v.hp01 < 0.28 * this.personality.caution + 0.12 && threat && v.pos.distanceTo(threat.pos) < 50) {
      this.state = "RETREAT"; this.target = threat; return;
    }
    // Opportunistic collect when healthy and a pickup is close.
    const pk = this._nearbyPickup(ctx, v.hp01 < 0.6 ? "repair" : null);
    if (pk && Math.random() < 0.5) { this.state = "COLLECT"; this._pickupGoal = pk; return; }
    // Attack when an enemy is in range and we feel aggressive (or it's a combat mode).
    if (threat) {
      const d = v.pos.distanceTo(threat.pos);
      const combatMode = ctx.mode !== "race" && ctx.mode !== "timetrial" && ctx.mode !== "collect";
      if (d < (combatMode ? 120 : 60) && Math.random() < this.personality.aggression + (combatMode ? 0.3 : 0)) {
        this.state = "ATTACK"; this.target = threat; return;
      }
    }
    this.state = "RACE"; this.target = threat; // keep a soft target for opportunistic shots
  }

  _waypointGoal() {
    // Look a couple of waypoints ahead for a smoother racing line.
    const wps = this.world.waypoints;
    const ahead = wps[(this.wpIndex + 1) % wps.length];
    return ahead.clone();
  }

  _sideVec() {
    const f = this.v.forwardVec();
    return new THREE.Vector3(-f.z, 0, f.x);
  }

  _nearestEnemy(ctx) {
    let best = null, bd = Infinity;
    const bias2 = this.personality.playerBias * this.personality.playerBias;
    for (const other of ctx.vehicles) {
      if (other === this.v || !other.alive) continue;
      let d = other.pos.distanceToSquared(this.v.pos);
      // Make the player feel "closer" so most drivers prefer hunting them, while a
      // genuinely nearby rival can still steal aggro (so it's never a flat 100%).
      if (other.isPlayer) d *= bias2;
      if (d < bd) { bd = d; best = other; }
    }
    return best;
  }

  _nearbyPickup(ctx, prefer) {
    if (!ctx.pickups) return null;
    let best = null, bd = 55 * 55;
    for (const pk of ctx.pickups) {
      if (!pk.alive) continue;
      if (prefer && pk.type !== prefer) continue;
      const d = pk.mesh.position.distanceToSquared(this.v.pos);
      if (d < bd) { bd = d; best = pk; }
    }
    return best;
  }

  _avoidVector(ctx) {
    const v = this.v;
    const avoid = new THREE.Vector3();
    const look = v.pos.clone().addScaledVector(v.forwardVec(), 10);
    // dodge destructible props
    for (const pr of this.world.props) {
      if (!pr.alive) continue;
      const d = pr.mesh.position.distanceTo(look);
      if (d < pr.radius + 5) {
        avoid.add(look.clone().sub(pr.mesh.position).setLength((pr.radius + 5 - d) * 0.4));
      }
    }
    // dodge hazards (avoid lava/toxic/mines; ignore ice)
    for (const h of this.world.hazards) {
      if (h.type === "ice") continue;
      const d = h.pos.distanceTo(look);
      if (d < h.radius + 6) avoid.add(look.clone().sub(h.pos).setLength((h.radius + 6 - d) * 0.5));
    }
    // separate from other vehicles to reduce pile-ups
    for (const other of ctx.vehicles) {
      if (other === v || !other.alive) continue;
      const d = other.pos.distanceTo(v.pos);
      if (d < 7) avoid.add(v.pos.clone().sub(other.pos).setLength((7 - d) * 0.6));
    }
    avoid.y = 0;
    return avoid;
  }
}
