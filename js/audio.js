/* ============================================================
   audio.js — Lightweight procedural sound engine (WebAudio).
   No external assets: every sound is synthesised on the fly so
   the game stays single-package and instant-loading. Acts as the
   "sound hook" layer referenced by weapons & effects.
   ============================================================ */

import { Save } from "./save.js";

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineNodes = null;
    this.musicTimer = null;
    this.ready = false;
  }

  // Must be triggered from a user gesture (browser autoplay policy).
  init() {
    if (this.ready) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.ready = true;
    } catch (e) { console.warn("Audio unavailable", e); }
  }

  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }
  get enabled() { return this.ready && Save.data && Save.data.settings.sound; }

  // Core one-shot oscillator helper.
  _blip(freq, dur, type = "sine", gain = 0.3, slideTo = null) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur);
  }

  // Filtered noise burst (explosions, impacts).
  _noise(dur, gain = 0.4, freq = 800, type = "lowpass") {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t);
  }

  // ---------- Named SFX hooks ----------
  shoot(type = "bullet") {
    switch (type) {
      case "bullet": this._blip(880, 0.05, "square", 0.12, 300); break;
      case "shell":  this._blip(180, 0.18, "sawtooth", 0.3, 60); this._noise(0.12, 0.2, 600); break;
      case "rocket": this._blip(300, 0.4, "sawtooth", 0.25, 80); break;
      case "homing": this._blip(520, 0.3, "triangle", 0.22, 200); break;
      case "emp":    this._blip(120, 0.5, "sine", 0.35, 1400); break;
      default: this._blip(440, 0.08, "square", 0.15);
    }
  }
  explosion(big = false) {
    this._noise(big ? 0.7 : 0.35, big ? 0.6 : 0.35, big ? 320 : 600);
    this._blip(big ? 70 : 110, big ? 0.5 : 0.25, "sine", 0.4, 30);
  }
  hit() { this._blip(160, 0.08, "square", 0.18, 80); }
  pickup() { this._blip(660, 0.1, "sine", 0.25, 990); this._blip(990, 0.12, "sine", 0.2, 1320); }
  boost() { this._blip(220, 0.4, "sawtooth", 0.18, 660); }
  ui() { this._blip(520, 0.05, "sine", 0.12, 720); }
  achievement() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this._blip(f, 0.18, "triangle", 0.22), i * 90));
  }
  alarm() { this._blip(440, 0.15, "square", 0.2, 220); }

  // ---------- Continuous engine drone (pitch follows speed) ----------
  startEngine() {
    if (!this.enabled || this.engineNodes) return;
    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sawtooth"; sub.type = "square";
    osc.frequency.value = 70; sub.frequency.value = 35;
    g.gain.value = 0.0;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "lowpass"; filt.frequency.value = 400;
    osc.connect(filt); sub.connect(filt); filt.connect(g); g.connect(this.master);
    osc.start(); sub.start();
    this.engineNodes = { osc, sub, g, filt };
  }
  updateEngine(speed01) {
    if (!this.engineNodes) return;
    const { osc, sub, g, filt } = this.engineNodes;
    const target = 60 + speed01 * 240;
    osc.frequency.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    sub.frequency.setTargetAtTime(target * 0.5, this.ctx.currentTime, 0.08);
    filt.frequency.setTargetAtTime(300 + speed01 * 1400, this.ctx.currentTime, 0.1);
    g.gain.setTargetAtTime(this.enabled ? 0.05 + speed01 * 0.1 : 0, this.ctx.currentTime, 0.1);
  }
  stopEngine() {
    if (!this.engineNodes) return;
    try { this.engineNodes.osc.stop(); this.engineNodes.sub.stop(); } catch (e) {}
    this.engineNodes = null;
  }

  // ---------- Simple generative music bed ----------
  startMusic() {
    if (!this.ready || !Save.data.settings.music || this.musicTimer) return;
    const scale = [55, 65.4, 73.4, 82.4, 98, 110, 130.8];
    let step = 0;
    this.musicTimer = setInterval(() => {
      if (!Save.data.settings.music) return;
      const t = this.ctx.currentTime;
      const root = scale[step % scale.length];
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = root;
      g.gain.setValueAtTime(0.0, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + 1);
      step++;
    }, 520);
  }
  stopMusic() { if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; } }
}

export const Audio = new AudioEngine();
