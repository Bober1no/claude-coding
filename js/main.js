/* ============================================================
   main.js — Application entry point.
   Loads the save, applies persisted settings, then boots the
   game engine and hands control to the menu system.
   ============================================================ */

import { Save } from "./save.js";
import { Game } from "./game.js";

// 1. Load persistent profile (or create a fresh one).
Save.load();
window.__shakeEnabled = Save.data.settings.shake;
window.__dmgTaken = 1;

// 2. Boot the engine.
const game = new Game();
game.init();

// Expose for debugging in the console.
window.WAR = game;
