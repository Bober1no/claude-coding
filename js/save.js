/* ============================================================
   save.js — Persistent state via localStorage.
   Wraps a single save object and provides typed helpers used
   across menus, progression and the achievement system.
   ============================================================ */

import { freshSave, xpForLevel, UPGRADES, UPGRADE_MAX, ACHIEVEMENTS } from "./data.js";

const KEY = "war_racing_arena_save_v1";

export const Save = {
  data: null,

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      this.data = raw ? { ...freshSave(), ...JSON.parse(raw) } : freshSave();
      // ensure nested defaults exist after a version bump
      const f = freshSave();
      this.data.settings = { ...f.settings, ...(this.data.settings || {}) };
      this.data.stats = { ...f.stats, ...(this.data.stats || {}) };
      this.data.upgrades = this.data.upgrades || {};
      this.data.achievements = this.data.achievements || {};
    } catch (e) {
      console.warn("Save load failed, starting fresh.", e);
      this.data = freshSave();
    }
    return this.data;
  },

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); }
    catch (e) { console.warn("Save write failed", e); }
  },

  reset() { this.data = freshSave(); this.save(); },

  // ---------- Currency ----------
  addCoins(n) { this.data.coins = Math.max(0, Math.round(this.data.coins + n)); this.save(); },
  addScrap(n) { this.data.scrap = Math.max(0, Math.round(this.data.scrap + n)); this.save(); },
  addCrystals(n) { this.data.crystals = Math.max(0, Math.round(this.data.crystals + n)); this.save(); },
  spend(coins = 0, scrap = 0, crystals = 0) {
    if (this.data.coins < coins || this.data.scrap < scrap || this.data.crystals < crystals) return false;
    this.data.coins -= coins; this.data.scrap -= scrap; this.data.crystals -= crystals;
    this.save();
    return true;
  },

  // ---------- XP / level ----------
  // returns number of levels gained
  addXP(n) {
    this.data.xp += Math.round(n);
    let gained = 0;
    while (this.data.xp >= xpForLevel(this.data.level)) {
      this.data.xp -= xpForLevel(this.data.level);
      this.data.level++;
      gained++;
    }
    this.save();
    return gained;
  },

  // ---------- Upgrades ----------
  upgradeLevel(stat, vehicleId = this.data.selectedVehicle) {
    return (this.data.upgrades[vehicleId] && this.data.upgrades[vehicleId][stat]) || 0;
  },
  upgradeCost(stat, vehicleId = this.data.selectedVehicle) {
    const def = UPGRADES.find(u => u.stat === stat);
    const lvl = this.upgradeLevel(stat, vehicleId);
    return Math.round(def.baseCost * Math.pow(1.6, lvl));
  },
  buyUpgrade(stat, vehicleId = this.data.selectedVehicle) {
    const lvl = this.upgradeLevel(stat, vehicleId);
    if (lvl >= UPGRADE_MAX) return false;
    const cost = this.upgradeCost(stat, vehicleId);
    if (!this.spend(cost)) return false;
    this.data.upgrades[vehicleId] = this.data.upgrades[vehicleId] || {};
    this.data.upgrades[vehicleId][stat] = lvl + 1;
    this.save();
    return true;
  },
  // aggregate multiplier for a stat on the active vehicle
  upgradeMult(stat) {
    const def = UPGRADES.find(u => u.stat === stat);
    if (!def) return 1;
    const lvl = this.upgradeLevel(stat);
    if (stat === "wcooldown") return 1 - def.per * lvl; // reduction
    return 1 + def.per * lvl;
  },

  // ---------- Unlocks ----------
  isVehicleUnlocked(id) { return this.data.unlockedVehicles.includes(id); },
  isWeaponUnlocked(id) { return this.data.unlockedWeapons.includes(id); },
  isBiomeUnlocked(id) { return this.data.unlockedBiomes.includes(id); },
  unlockVehicle(id) { if (!this.isVehicleUnlocked(id)) { this.data.unlockedVehicles.push(id); this.save(); } },
  unlockWeapon(id) { if (!this.isWeaponUnlocked(id)) { this.data.unlockedWeapons.push(id); this.save(); } },
  unlockBiome(id) { if (!this.isBiomeUnlocked(id)) { this.data.unlockedBiomes.push(id); this.save(); } },

  // ---------- Achievements ----------
  hasAchievement(id) { return !!this.data.achievements[id]; },
  // returns the achievement def if it was newly unlocked, else null
  unlockAchievement(id) {
    if (this.hasAchievement(id)) return null;
    const def = ACHIEVEMENTS.find(a => a.id === id);
    if (!def) return null;
    this.data.achievements[id] = true;
    this.addCoins(def.reward);
    this.save();
    return def;
  },

  // ---------- Stats ----------
  stat(key, delta) { this.data.stats[key] = (this.data.stats[key] || 0) + delta; this.save(); },
  setStatMax(key, value) { if (value > (this.data.stats[key] || 0)) { this.data.stats[key] = value; this.save(); } },
  markBiomePlayed(id) {
    if (!this.data.stats.biomesPlayed.includes(id)) { this.data.stats.biomesPlayed.push(id); this.save(); }
  },
};
