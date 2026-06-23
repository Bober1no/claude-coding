/* ============================================================
   ui.js — All DOM-driven interface: menus, HUD, minimap,
   toasts, transitions. Reads/writes save state and signals the
   game layer through a small callback surface.
   ============================================================ */

import { BIOMES, MODES, DIFFICULTIES, VEHICLES, WEAPONS, UPGRADES, UPGRADE_MAX, ACHIEVEMENTS, xpForLevel } from "./data.js";
import { Save } from "./save.js";
import { Audio } from "./audio.js";

export class UI {
  constructor() {
    this.screens = {};
    ["loading-screen","main-menu","mode-select","garage","upgrades","achievements","stats","settings","pause-menu","result-screen"]
      .forEach(id => this.screens[id] = document.getElementById(id));
    this.hud = document.getElementById("hud");
    this.current = "loading-screen";

    // Selection state for mission launch.
    this.sel = { mode: "race", biome: "desert", difficulty: Save.data.settings.difficulty };

    // HUD element cache.
    this.el = {
      health: document.getElementById("bar-health"),
      shield: document.getElementById("bar-shield"),
      boost: document.getElementById("bar-boost"),
      speed: document.getElementById("speed-num"),
      gear: document.getElementById("gear-ind"),
      place: document.getElementById("hud-place"),
      placeSub: document.getElementById("hud-place-sub"),
      timer: document.getElementById("hud-timer"),
      objective: document.getElementById("hud-objective"),
      weapons: document.getElementById("hud-weapons"),
      wallet: document.getElementById("hud-wallet"),
      eventFeed: document.getElementById("event-feed"),
      vignette: document.getElementById("vignette"),
      minimap: document.getElementById("minimap"),
    };
    this.mmCtx = this.el.minimap.getContext("2d");
    this.onStart = null; // set by game
    this.onAbort = null;
    this.onResume = null;
    this.onRestart = null;
  }

  // ---------- Screen management ----------
  show(id) {
    for (const k in this.screens) this.screens[k].classList.remove("active");
    Object.values(this.screens).forEach(s => { if (!s.classList.contains("overlay-screen")) s.style.display = "none"; });
    const s = this.screens[id];
    if (s) { s.style.display = "flex"; s.classList.add("active"); }
    this.current = id;
    if (id !== "loading-screen") Audio.ui();
  }
  hideOverlay(id) { this.screens[id].classList.add("hidden"); this.screens[id].style.display = "none"; }
  showOverlay(id) { this.screens[id].classList.remove("hidden"); this.screens[id].style.display = "flex"; }
  showHUD(v) { this.hud.classList.toggle("hidden", !v); }

  // ---------- Wire up all buttons / menus ----------
  init() {
    document.body.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      this._action(btn.dataset.action, btn);
    });
    this.buildMenus();
  }

  _action(action, btn) {
    Audio.init(); Audio.resume();
    switch (action) {
      case "play": this.show("mode-select"); this.buildMissionSelect(); break;
      case "garage": this.show("garage"); this.buildGarage(); break;
      case "upgrades": this.show("upgrades"); this.buildUpgrades(); break;
      case "achievements": this.show("achievements"); this.buildAchievements(); break;
      case "stats": this.show("stats"); this.buildStats(); break;
      case "settings": this.show("settings"); this.buildSettings(); break;
      case "back-menu": this.show("main-menu"); this.refreshWallet(); break;
      case "launch": this.onStart && this.onStart(this.sel.mode, this.sel.biome, this.sel.difficulty); break;
      case "resume": this.onResume && this.onResume(); break;
      case "restart": this.onRestart && this.onRestart(); break;
      case "abort": this.onAbort && this.onAbort(); break;
      case "reset-save": if (confirm("Erase ALL progress, unlocks and achievements?")) { Save.reset(); this.show("main-menu"); this.buildMenus(); } break;
    }
  }

  buildMenus() { this.refreshWallet(); }

  refreshWallet() {
    const d = Save.data;
    const html = `
      <div class="wallet-item coin"><span class="ico">🪙</span>${d.coins.toLocaleString()}</div>
      <div class="wallet-item scrap"><span class="ico">🔩</span>${d.scrap}</div>
      <div class="wallet-item crystal"><span class="ico">💎</span>${d.crystals}</div>
      <div class="wallet-item"><span class="ico">⭐</span>Lv ${d.level}</div>`;
    document.getElementById("menu-wallet").innerHTML = html;
    const uw = document.getElementById("upgrade-wallet"); if (uw) uw.innerHTML = html;
  }

  // ---------- Mission select ----------
  buildMissionSelect() {
    const modeList = document.getElementById("mode-list");
    modeList.innerHTML = "";
    MODES.forEach(m => {
      const card = this._card(`${m.icon} ${m.name}`, m.desc, [], false);
      if (m.id === this.sel.mode) card.classList.add("selected");
      card.onclick = () => { this.sel.mode = m.id; this.buildMissionSelect(); Audio.ui(); };
      modeList.appendChild(card);
    });

    const biomeList = document.getElementById("biome-list");
    biomeList.innerHTML = "";
    BIOMES.forEach(b => {
      const unlocked = Save.isBiomeUnlocked(b.id) || Save.data.level >= b.unlockLevel;
      if (unlocked) Save.unlockBiome(b.id);
      const stats = [b.hazardDesc];
      const card = this._card(`${b.icon} ${b.name}`, b.desc, stats, !unlocked,
        unlocked ? null : `🔒 Reach Level ${b.unlockLevel}`);
      if (b.id === this.sel.biome && unlocked) card.classList.add("selected");
      if (unlocked) card.onclick = () => { this.sel.biome = b.id; this.buildMissionSelect(); Audio.ui(); };
      biomeList.appendChild(card);
    });

    const diffList = document.getElementById("difficulty-list");
    diffList.innerHTML = "";
    DIFFICULTIES.forEach(d => {
      const card = this._card(d.name, d.desc, [], false);
      if (d.id === this.sel.difficulty) card.classList.add("selected");
      card.onclick = () => { this.sel.difficulty = d.id; Save.data.settings.difficulty = d.id; Save.save(); this.buildMissionSelect(); Audio.ui(); };
      diffList.appendChild(card);
    });
  }

  // ---------- Garage ----------
  buildGarage() {
    const vl = document.getElementById("vehicle-list"); vl.innerHTML = "";
    VEHICLES.forEach(v => {
      const owned = Save.isVehicleUnlocked(v.id);
      const canBuy = !owned && Save.data.coins >= v.price && Save.data.level >= v.unlockLevel;
      const stats = [`SPD ${v.speed}`, `ARM ${v.armor}`, `HND ${Math.round(v.handling*100)}`, `ACC ${v.accel}`];
      let sub = null;
      if (!owned) sub = Save.data.level < v.unlockLevel ? `🔒 Level ${v.unlockLevel}` : `🪙 ${v.price.toLocaleString()}`;
      const card = this._card(`${v.icon} ${v.name}`, v.desc, stats, !owned && !canBuy, sub);
      if (v.id === Save.data.selectedVehicle) card.classList.add("selected");
      card.onclick = () => {
        if (owned) { Save.data.selectedVehicle = v.id; Save.save(); }
        else if (canBuy) {
          if (Save.spend(v.price)) { Save.unlockVehicle(v.id); Save.data.selectedVehicle = v.id; Save.save(); this.toast("🚗","Vehicle Unlocked", v.name); }
        } else { return; }
        this.buildGarage(); this.refreshWallet(); Audio.ui();
      };
      vl.appendChild(card);
    });

    const wl = document.getElementById("weapon-list"); wl.innerHTML = "";
    WEAPONS.filter(w => w.slot === 1).forEach(w => {
      const owned = Save.isWeaponUnlocked(w.id);
      const canBuy = !owned && Save.data.coins >= w.price && Save.data.level >= w.unlockLevel;
      const stats = [`DMG ${w.dmg}`, `MAG ${w.mag}`, w.type.toUpperCase()];
      let sub = null;
      if (!owned) sub = Save.data.level < w.unlockLevel ? `🔒 Level ${w.unlockLevel}` : `🪙 ${w.price.toLocaleString()}`;
      const card = this._card(`${w.icon} ${w.name}`, w.desc, stats, !owned && !canBuy, sub);
      if (w.id === Save.data.selectedWeapon) card.classList.add("selected");
      card.onclick = () => {
        if (owned) { Save.data.selectedWeapon = w.id; Save.save(); }
        else if (canBuy) {
          if (Save.spend(w.price)) { Save.unlockWeapon(w.id); Save.data.selectedWeapon = w.id; Save.save(); this.toast("🔫","Weapon Unlocked", w.name); }
        } else { return; }
        this.buildGarage(); this.refreshWallet(); Audio.ui();
      };
      wl.appendChild(card);
    });
  }

  // ---------- Upgrades ----------
  buildUpgrades() {
    this.refreshWallet();
    const grid = document.getElementById("upgrade-grid"); grid.innerHTML = "";
    const veh = VEHICLES.find(v => v.id === Save.data.selectedVehicle);
    UPGRADES.forEach(u => {
      const lvl = Save.upgradeLevel(u.stat);
      const max = lvl >= UPGRADE_MAX;
      const cost = Save.upgradeCost(u.stat);
      const card = document.createElement("div");
      card.className = "upgrade-card";
      const pips = Array.from({length: UPGRADE_MAX}, (_, i) => `<div class="pip ${i < lvl ? "on" : ""}"></div>`).join("");
      card.innerHTML = `
        <div class="upgrade-head"><span class="upgrade-name">${u.icon} ${u.name}</span><span class="upgrade-level">Lv ${lvl}/${UPGRADE_MAX}</span></div>
        <div class="card-desc">${u.desc}</div>
        <div class="pips">${pips}</div>
        <div class="upgrade-foot">
          <span class="price-tag coin">${max ? "MAXED" : "🪙 " + cost.toLocaleString()}</span>
          <button class="btn ${max || Save.data.coins < cost ? "disabled" : ""}">${max ? "✓" : "UPGRADE"}</button>
        </div>`;
      const btn = card.querySelector("button");
      btn.onclick = () => {
        if (Save.buyUpgrade(u.stat)) {
          this.buildUpgrades();
          if (Save.upgradeLevel(u.stat) >= UPGRADE_MAX) {
            const def = Save.unlockAchievement("war_machine");
            if (def) this.toast(def.icon, "Achievement", def.name + ` (+${def.reward}🪙)`);
          }
          Audio.pickup();
        } else Audio.ui();
      };
      grid.appendChild(card);
    });
    const title = document.querySelector("#upgrades .panel-title");
    title.textContent = `UPGRADES · ${veh.icon} ${veh.name}`;
  }

  // ---------- Achievements ----------
  buildAchievements() {
    const grid = document.getElementById("achievement-grid"); grid.innerHTML = "";
    ACHIEVEMENTS.forEach(a => {
      const unlocked = Save.hasAchievement(a.id);
      const card = document.createElement("div");
      card.className = "ach-card" + (unlocked ? " unlocked" : "");
      card.innerHTML = `
        <div class="ach-icon">${a.icon}</div>
        <div>
          <div class="ach-name">${a.name} ${unlocked ? "✓" : ""}</div>
          <div class="ach-desc">${a.desc}</div>
          <div class="ach-reward">Reward: ${a.reward} 🪙</div>
        </div>`;
      grid.appendChild(card);
    });
  }

  // ---------- Statistics ----------
  buildStats() {
    const s = Save.data.stats;
    const grid = document.getElementById("stats-grid");
    const rows = [
      ["Missions Played", s.missionsPlayed], ["Missions Won", s.missionsWon],
      ["Races Won", s.racesWon], ["Total Kills", s.kills],
      ["Times Destroyed", s.deaths], ["Top Speed", Math.round(s.topSpeed) + " km/h"],
      ["Distance Driven", Math.round(s.distance) + " m"], ["Crystals Collected", s.crystalsCollected],
      ["Biomes Explored", s.biomesPlayed.length + " / " + BIOMES.length], ["Boss Kills", s.bossKills],
      ["Player Level", Save.data.level], ["XP", `${Save.data.xp} / ${xpForLevel(Save.data.level)}`],
    ];
    grid.innerHTML = rows.map(([k, v]) => `<div class="stat-row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join("");
  }

  // ---------- Settings ----------
  buildSettings() {
    const list = document.getElementById("settings-list");
    const s = Save.data.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(o => `<button data-set="${key}" data-val="${o.v}" class="${s[key]===o.v?"on":""}">${o.l}</button>`).join("")}</div>`;
    list.innerHTML = `
      <div class="setting-row"><label>Sound FX</label>${seg("sound",[{v:true,l:"ON"},{v:false,l:"OFF"}])}</div>
      <div class="setting-row"><label>Music</label>${seg("music",[{v:true,l:"ON"},{v:false,l:"OFF"}])}</div>
      <div class="setting-row"><label>Screen Shake</label>${seg("shake",[{v:true,l:"ON"},{v:false,l:"OFF"}])}</div>
      <div class="setting-row"><label>Graphics Quality</label>${seg("quality",[{v:"low",l:"LOW"},{v:"medium",l:"MED"},{v:"high",l:"HIGH"}])}</div>
      <div class="setting-row"><label>Default Difficulty</label>${seg("difficulty",DIFFICULTIES.map(d=>({v:d.id,l:d.name.slice(0,4).toUpperCase()})))}</div>`;
    list.querySelectorAll("button[data-set]").forEach(b => {
      b.onclick = () => {
        let val = b.dataset.val;
        if (val === "true") val = true; else if (val === "false") val = false;
        s[b.dataset.set] = val;
        if (b.dataset.set === "shake") window.__shakeEnabled = val;
        if (b.dataset.set === "music") { val ? Audio.startMusic() : Audio.stopMusic(); }
        Save.save(); this.buildSettings(); Audio.ui();
      };
    });
  }

  _card(title, desc, stats = [], locked = false, sub = null) {
    const card = document.createElement("div");
    card.className = "card" + (locked ? " locked" : "");
    card.innerHTML = `
      <div class="card-title"><span>${title}</span>${sub ? `<span class="lock-tag">${sub}</span>` : ""}</div>
      ${desc ? `<div class="card-desc">${desc}</div>` : ""}
      ${stats.length ? `<div class="card-stats">${stats.map(s => `<span class="stat-chip">${s}</span>`).join("")}</div>` : ""}`;
    return card;
  }

  // ============================================================
  //  HUD
  // ============================================================
  updateHUD(player, ctx) {
    this.el.health.style.width = (player.hp01 * 100) + "%";
    this.el.shield.style.width = (player.shield01 * 100) + "%";
    this.el.boost.style.width = (player.boost01 * 100) + "%";
    this.el.speed.textContent = Math.round(player.speedKmh);
    this.el.gear.textContent = player.speed < -0.2 ? "R" : player.boostActive ? "⚡" : "D";

    // Wallet / XP
    const d = Save.data;
    this.el.wallet.innerHTML = `
      <div class="wallet-item coin"><span class="ico">🪙</span>${Math.round(ctx.runCoins)}</div>
      <div class="wallet-item crystal"><span class="ico">💎</span>${ctx.runCrystals}</div>
      <div class="wallet-item"><span class="ico">⭐</span>${ctx.runXP} XP</div>`;

    // Position / timer / objective
    this.el.place.textContent = ctx.placeText;
    this.el.placeSub.textContent = ctx.placeSub || "";
    this.el.timer.textContent = ctx.timerText;
    this.el.objective.textContent = ctx.objective;

    this._updateWeapons(player);
  }

  _updateWeapons(player) {
    const keys = ["[J]", "[K]"];
    let html = "";
    player.weapons.forEach((w, i) => {
      const active = i === 1;
      const cooling = w.reloading > 0;
      const ammoText = w.reloading > 0 ? "RELOAD" : `${w.ammo}/${w.def.mag}`;
      const cdPct = w.reloading > 0 ? (1 - w.reloading / w.def.reload) * 100 : 0;
      html += `
        <div class="weapon-slot ${active ? "active" : ""} ${cooling ? "cooling" : ""}">
          <span class="weapon-key">${keys[i]}</span>
          <span class="weapon-name">${w.def.icon} ${w.def.name}</span>
          <span class="weapon-ammo">${ammoText}</span>
          ${cooling ? `<div class="weapon-cd"><div style="width:${cdPct}%"></div></div>` : ""}
        </div>`;
    });
    this.el.weapons.innerHTML = html;
  }

  // ---------- Minimap ----------
  drawMinimap(world, vehicles, player, pickups) {
    const ctx = this.mmCtx, S = 180, R = 400;
    ctx.clearRect(0, 0, S, S);
    const map = (x, z) => [S/2 + (x / R) * (S/2 - 8), S/2 + (z / R) * (S/2 - 8)];
    // track loop
    ctx.strokeStyle = "rgba(0,229,255,0.5)"; ctx.lineWidth = 3;
    ctx.beginPath();
    world.waypoints.forEach((w, i) => { const [x,y] = map(w.x, w.z); i ? ctx.lineTo(x,y) : ctx.moveTo(x,y); });
    ctx.closePath(); ctx.stroke();
    // pickups
    if (pickups) for (const pk of pickups) {
      if (!pk.alive) continue;
      const [x,y] = map(pk.mesh.position.x, pk.mesh.position.z);
      ctx.fillStyle = pk.type === "crystal" ? "#00e5ff" : pk.type === "repair" ? "#4caf50" : "#ffd54f";
      ctx.fillRect(x-1.5, y-1.5, 3, 3);
    }
    // enemies
    for (const v of vehicles) {
      if (v === player || !v.alive) continue;
      const [x,y] = map(v.pos.x, v.pos.z);
      ctx.fillStyle = "#ff1744";
      ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill();
    }
    // player arrow
    if (player.alive) {
      const [x,y] = map(player.pos.x, player.pos.z);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-player.heading + Math.PI);
      ctx.fillStyle = "#ffd54f";
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // ---------- Feedback ----------
  eventLine(text, color = "#ff5722") {
    const div = document.createElement("div");
    div.className = "event-line"; div.style.borderLeftColor = color;
    div.textContent = text;
    this.el.eventFeed.appendChild(div);
    setTimeout(() => div.remove(), 4000);
    // cap
    while (this.el.eventFeed.children.length > 5) this.el.eventFeed.firstChild.remove();
  }

  toast(icon, title, sub) {
    const layer = document.getElementById("toast-layer");
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `<div class="t-icon">${icon}</div><div><div class="t-title">${title}</div><div class="t-sub">${sub||""}</div></div>`;
    layer.appendChild(t);
    Audio.achievement();
    setTimeout(() => t.remove(), 4400);
  }

  vignette(kind) {
    const v = this.el.vignette;
    v.className = "vignette " + kind;
    if (kind) setTimeout(() => { if (v.className.includes(kind)) v.className = "vignette"; }, 220);
  }

  // ---------- Result screen ----------
  showResult(win, title, lines) {
    const t = document.getElementById("result-title");
    t.textContent = title;
    t.style.color = win ? "var(--accent-3)" : "var(--bad)";
    document.getElementById("result-body").innerHTML = lines.map(l =>
      `<div class="stat-row"><span class="k">${l[0]}</span><span class="v">${l[1]}</span></div>`).join("");
    this.showOverlay("result-screen");
  }
}
