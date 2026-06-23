/* ============================================================
   data.js — Static game configuration & content definitions
   All balance values, content lists and metadata live here so
   the rest of the engine stays declarative and data-driven.
   ============================================================ */

// ---------- BIOMES (battle zones) ----------
// Each biome defines look (colors, fog, lighting) and gameplay
// modifiers (grip, hazard type, enemy aggression).
export const BIOMES = [
  {
    id: "desert", name: "Desert Wasteland", icon: "🏜",
    desc: "Sun-scorched dunes and rusted convoys. Loose sand reduces grip.",
    ground: 0xc9a35b, ground2: 0xb08a44, accent: 0xff8a3c,
    fog: 0xd9b27a, fogDensity: 0.0085, sky: [0x9fd0ff, 0xf6d9a0],
    sun: 0xfff1d0, sunIntensity: 1.5, ambient: 0x6b5430, ambientIntensity: 0.6,
    grip: 0.86, hazard: "mines", hazardDesc: "Buried mines", aggression: 0.8,
    propColor: 0x8a6a3a, unlockLevel: 1,
  },
  {
    id: "arctic", name: "Frozen Arctic Battlefield", icon: "❄",
    desc: "Ice sheets and blizzards. Extreme slipperiness — handle with care.",
    ground: 0xdfeefc, ground2: 0xbcd4ec, accent: 0x7fd4ff,
    fog: 0xcfe2f5, fogDensity: 0.012, sky: [0x8fb6e8, 0xeaf4ff],
    sun: 0xdfeaff, sunIntensity: 1.2, ambient: 0x456079, ambientIntensity: 0.7,
    grip: 0.62, hazard: "ice", hazardDesc: "Slick ice patches", aggression: 0.85,
    propColor: 0x9fc0dd, unlockLevel: 2,
  },
  {
    id: "volcano", name: "Volcanic Inferno Zone", icon: "🌋",
    desc: "Lava fields and ash storms. Lava pools deal heavy burn damage.",
    ground: 0x3a2620, ground2: 0x241512, accent: 0xff4500,
    fog: 0x401510, fogDensity: 0.014, sky: [0x551a12, 0xff5e2a],
    sun: 0xff7a3c, sunIntensity: 1.3, ambient: 0x5a1f10, ambientIntensity: 0.8,
    grip: 0.9, hazard: "lava", hazardDesc: "Lava pools", aggression: 1.0,
    propColor: 0x552620, unlockLevel: 3,
  },
  {
    id: "swamp", name: "Toxic Swamp", icon: "☣",
    desc: "Poisonous bogs and dense fog. Toxic mud slows and corrodes armor.",
    ground: 0x3c4a2a, ground2: 0x2a371d, accent: 0x9cff3c,
    fog: 0x2f3a22, fogDensity: 0.02, sky: [0x2e3a28, 0x86a05a],
    sun: 0xc7e88a, sunIntensity: 0.9, ambient: 0x32401f, ambientIntensity: 0.85,
    grip: 0.72, hazard: "toxic", hazardDesc: "Toxic sludge", aggression: 0.9,
    propColor: 0x4a5a30, unlockLevel: 4,
  },
  {
    id: "cyber", name: "Cyberpunk Megacity", icon: "🌃",
    desc: "Neon skyways above a rain-slick grid. Tight corners, dense traffic.",
    ground: 0x12131c, ground2: 0x0c0d14, accent: 0xff2bd6,
    fog: 0x140a26, fogDensity: 0.013, sky: [0x1a0633, 0x4a0f6e],
    sun: 0xc28bff, sunIntensity: 1.0, ambient: 0x2a1244, ambientIntensity: 0.9,
    grip: 0.8, hazard: "traffic", hazardDesc: "Rogue drone traffic", aggression: 1.05,
    propColor: 0x222244, unlockLevel: 5, neon: true,
  },
  {
    id: "war", name: "Military Warzone", icon: "💥",
    desc: "Active artillery range. Incoming mortar strikes carve the track.",
    ground: 0x4b4a3a, ground2: 0x36362a, accent: 0xffc400,
    fog: 0x3a3a2c, fogDensity: 0.012, sky: [0x6a6a55, 0xb9b388],
    sun: 0xffe9a8, sunIntensity: 1.25, ambient: 0x484430, ambientIntensity: 0.7,
    grip: 0.84, hazard: "mortar", hazardDesc: "Mortar strikes", aggression: 1.1,
    propColor: 0x55543f, unlockLevel: 6,
  },
  {
    id: "ruins", name: "Ruined Post-Apocalyptic City", icon: "🏚",
    desc: "Collapsed highways and debris. Crumbling cover everywhere.",
    ground: 0x4a4540, ground2: 0x322f2b, accent: 0xff7043,
    fog: 0x2c2823, fogDensity: 0.015, sky: [0x5a5048, 0xa08a72],
    sun: 0xe8c79a, sunIntensity: 1.05, ambient: 0x3a342c, ambientIntensity: 0.75,
    grip: 0.82, hazard: "debris", hazardDesc: "Falling debris", aggression: 1.15,
    propColor: 0x4a443c, unlockLevel: 7,
  },
  {
    id: "boss", name: "Final Boss Arena", icon: "👹",
    desc: "The Warlord awaits. Survive the gauntlet and end the war.",
    ground: 0x1a1018, ground2: 0x120a12, accent: 0xff1744,
    fog: 0x1a0510, fogDensity: 0.016, sky: [0x2a0512, 0x6e0f2a],
    sun: 0xff5a7a, sunIntensity: 1.3, ambient: 0x40101e, ambientIntensity: 0.85,
    grip: 0.88, hazard: "lava", hazardDesc: "Hellfire pits", aggression: 1.3,
    propColor: 0x3a1018, unlockLevel: 8, boss: true,
  },
];

// ---------- GAME MODES ----------
export const MODES = [
  { id: "race", name: "Circuit Race", icon: "🏁", desc: "3 laps. First across the line wins. Weapons free.", laps: 3 },
  { id: "elimination", name: "Elimination", icon: "💀", desc: "Destroy every rival vehicle. Last one driving wins." },
  { id: "survival", name: "Survival", icon: "🛡", desc: "Endless waves of attackers. Stay alive as long as you can." },
  { id: "capture", name: "Capture Points", icon: "🚩", desc: "Hold control zones to reach the score target first." },
  { id: "collect", name: "Resource Run", icon: "💎", desc: "Grab energy crystals scattered across the arena before rivals do." },
  { id: "timetrial", name: "Time Trial", icon: "⏱", desc: "Solo run against the clock. Beat the target time." },
  { id: "boss", name: "Boss Battle", icon: "👹", desc: "Take down the armored Warlord and its escorts." },
];

// ---------- DIFFICULTY ----------
export const DIFFICULTIES = [
  { id: "easy",   name: "Easy",   desc: "Forgiving rivals, fragile foes, +10% rewards.",  aiSpeed: 0.82, aiAim: 0.5, aiHp: 0.7, dmgTaken: 0.7, reward: 1.1 },
  { id: "medium", name: "Medium", desc: "A fair fight. Standard rewards.",                aiSpeed: 0.92, aiAim: 0.7, aiHp: 1.0, dmgTaken: 1.0, reward: 1.0 },
  { id: "hard",   name: "Hard",   desc: "Sharp, aggressive AI. +35% rewards.",            aiSpeed: 1.0,  aiAim: 0.85, aiHp: 1.3, dmgTaken: 1.25, reward: 1.35 },
  { id: "insane", name: "Insane", desc: "Relentless coordinated AI. +80% rewards.",       aiSpeed: 1.08, aiAim: 0.97, aiHp: 1.7, dmgTaken: 1.5, reward: 1.8 },
];

// ---------- VEHICLES ----------
// base stats: top speed (km/h scale), accel, armor (hp), handling (0-1), mass
export const VEHICLES = [
  { id: "ravager", name: "Ravager", icon: "🚙", color: 0xff5722, accent: 0x111111,
    desc: "Balanced all-terrain assault buggy. Reliable in any zone.",
    speed: 240, accel: 80, armor: 120, handling: 0.82, mass: 1.0, price: 0, unlockLevel: 1, body: "buggy" },
  { id: "juggernaut", name: "Juggernaut", icon: "🛻", color: 0x607d8b, accent: 0x263238,
    desc: "Heavy armored truck. Slow but soaks damage and rams hard.",
    speed: 210, accel: 60, armor: 220, handling: 0.66, mass: 1.6, price: 2500, unlockLevel: 2, body: "truck" },
  { id: "viper", name: "Viper", icon: "🏎", color: 0x00e5ff, accent: 0x002b33,
    desc: "Hypersonic interceptor. Blistering speed, paper-thin armor.",
    speed: 320, accel: 105, armor: 85, handling: 0.9, mass: 0.78, price: 4200, unlockLevel: 3, body: "racer" },
  { id: "warhog", name: "War Hog", icon: "🚚", color: 0x8bc34a, accent: 0x1b2e0a,
    desc: "Military gun-platform. Big weapon bonuses, brutish handling.",
    speed: 225, accel: 70, armor: 185, handling: 0.72, mass: 1.35, price: 6800, unlockLevel: 5, body: "apc", weaponBonus: 1.25 },
  { id: "phantom", name: "Phantom", icon: "🛸", color: 0xb388ff, accent: 0x1a0a33,
    desc: "Experimental hover-tank. Ignores terrain grip penalties.",
    speed: 285, accel: 92, armor: 150, handling: 0.95, mass: 0.9, price: 12000, unlockLevel: 7, body: "hover", ignoreGrip: true },
];

// ---------- WEAPONS ----------
// type drives behaviour in weapons.js. cooldown in seconds; reload after mag empties.
export const WEAPONS = [
  { id: "mg",      name: "Machine Gun",   icon: "🔫", type: "bullet",  dmg: 8,   cooldown: 0.10, mag: 50, reload: 1.8, speed: 380, spread: 0.012, price: 0,    unlockLevel: 1, slot: 0, color: 0xffe066, desc: "Rapid-fire tracer rounds. Always equipped." },
  { id: "cannon",  name: "Auto-Cannon",   icon: "💥", type: "shell",   dmg: 42,  cooldown: 0.62, mag: 12, reload: 2.4, speed: 330, spread: 0.006, price: 800,  unlockLevel: 1, slot: 1, color: 0xff8a3c, desc: "High-damage explosive shells with splash." },
  { id: "rocket",  name: "Rocket Pod",    icon: "🚀", type: "rocket",  dmg: 68,  cooldown: 1.05, mag: 6,  reload: 3.2, speed: 250, spread: 0.035, price: 1600, unlockLevel: 2, slot: 1, color: 0xff5722, desc: "Dumb-fire rockets with large blast radius." },
  { id: "homing",  name: "Homing Missile",icon: "🎯", type: "homing",  dmg: 58,  cooldown: 1.5,  mag: 4,  reload: 4.0, speed: 210, spread: 0,     price: 3200, unlockLevel: 3, slot: 1, color: 0xff1744, desc: "Locks onto nearest rival and tracks it." },
  { id: "bomb",    name: "Drop Bomb",     icon: "💣", type: "bomb",    dmg: 92,  cooldown: 1.2,  mag: 5,  reload: 3.0, speed: 0,   spread: 0,     price: 2200, unlockLevel: 4, slot: 1, color: 0x333333, desc: "Drops behind you. Detonates on contact." },
  { id: "mine",    name: "Land Mine",     icon: "⚫", type: "mine",    dmg: 82,  cooldown: 0.8,  mag: 6,  reload: 3.0, speed: 0,   spread: 0,     price: 1800, unlockLevel: 4, slot: 1, color: 0x9e9e9e, desc: "Deploys a proximity mine on the track." },
  { id: "emp",     name: "EMP Burst",     icon: "⚡", type: "emp",     dmg: 24,  cooldown: 3.0,  mag: 3,  reload: 5.0, speed: 0,   spread: 0,     price: 4500, unlockLevel: 6, slot: 1, color: 0x00e5ff, desc: "Radial pulse that stuns & disables nearby foes." },
];

// ---------- UPGRADE TRACKS ----------
// Each upgrade has 6 levels. effect describes per-level multiplier/bonus.
export const UPGRADES = [
  { id: "speed",    name: "Top Speed",      stat: "speed",     icon: "⚡", per: 0.05, baseCost: 200, desc: "+5% max speed per level" },
  { id: "accel",    name: "Acceleration",   stat: "accel",     icon: "🏎", per: 0.06, baseCost: 200, desc: "+6% acceleration per level" },
  { id: "armor",    name: "Armor Plating",  stat: "armor",     icon: "🛡", per: 0.08, baseCost: 250, desc: "+8% hull HP per level" },
  { id: "handling", name: "Handling",       stat: "handling",  icon: "🎮", per: 0.04, baseCost: 220, desc: "+4% grip & turn rate per level" },
  { id: "wdamage",  name: "Weapon Damage",  stat: "wdamage",   icon: "🔥", per: 0.07, baseCost: 300, desc: "+7% weapon damage per level" },
  { id: "wcooldown",name: "Weapon Cooling", stat: "wcooldown", icon: "❄", per: 0.05, baseCost: 300, desc: "-5% weapon cooldown per level" },
  { id: "shield",   name: "Shield Strength",stat: "shield",    icon: "🔵", per: 0.1,  baseCost: 280, desc: "+10% shield capacity per level" },
  { id: "fuel",     name: "Fuel Efficiency",stat: "fuel",      icon: "⛽", per: 0.08, baseCost: 240, desc: "+8% boost capacity per level" },
];
export const UPGRADE_MAX = 6;

// ---------- ACHIEVEMENTS ----------
export const ACHIEVEMENTS = [
  { id: "first_blood",  name: "First Blood",      icon: "🩸", desc: "Destroy your first enemy vehicle.",     reward: 150 },
  { id: "road_warrior", name: "Road Warrior",     icon: "🛞", desc: "Win 5 missions.",                       reward: 400 },
  { id: "demolition",   name: "Demolition Expert",icon: "🧨", desc: "Destroy 25 enemies total.",             reward: 500 },
  { id: "untouchable",  name: "Untouchable",      icon: "✨", desc: "Win a mission without losing hull HP.", reward: 600 },
  { id: "speed_demon",  name: "Speed Demon",      icon: "💨", desc: "Hit 250 km/h.",                         reward: 300 },
  { id: "master_racer", name: "Master Racer",     icon: "🏆", desc: "Win a race in 1st place.",              reward: 350 },
  { id: "war_machine",  name: "War Machine",      icon: "⚙",  desc: "Fully upgrade any vehicle stat.",        reward: 700 },
  { id: "biome_explorer",name: "Biome Explorer",  icon: "🗺", desc: "Play in 5 different biomes.",           reward: 450 },
  { id: "boss_slayer",  name: "Boss Slayer",      icon: "👹", desc: "Defeat the Warlord boss.",              reward: 1500 },
  { id: "rich",         name: "War Profiteer",    icon: "💰", desc: "Bank 10,000 coins.",                    reward: 500 },
  { id: "collector",    name: "Crystal Hoarder",  icon: "💎", desc: "Collect 50 energy crystals.",           reward: 400 },
  { id: "survivor",     name: "Last Stand",       icon: "🛡", desc: "Reach wave 5 in Survival.",             reward: 600 },
];

// ---------- XP / LEVEL curve ----------
export function xpForLevel(level) { return Math.floor(120 * Math.pow(level, 1.45)); }

// ---------- Defaults for a fresh save ----------
export function freshSave() {
  return {
    version: 1,
    coins: 600, scrap: 40, crystals: 5,
    xp: 0, level: 1,
    selectedVehicle: "ravager",
    selectedWeapon: "cannon",
    unlockedVehicles: ["ravager"],
    unlockedWeapons: ["mg", "cannon"],
    unlockedBiomes: ["desert"],
    upgrades: {}, // upgrades[vehicleId][stat] = level
    achievements: {}, // id -> true
    settings: { difficulty: "medium", sound: true, music: true, quality: "high", shake: true },
    stats: {
      missionsPlayed: 0, missionsWon: 0, kills: 0, deaths: 0,
      distance: 0, topSpeed: 0, crystalsCollected: 0, racesWon: 0,
      biomesPlayed: [], bossKills: 0, playtime: 0,
    },
  };
}
