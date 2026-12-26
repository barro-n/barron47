import type { Cs2Audio } from "./audio";

export type MusicState = "menu" | "armory" | "combat" | "intense" | "gameover";

// E Phrygian scale frequencies (Hz) — classic desert / Dust II tension vibe
const E_PHRYGIAN_BASS = [
  41.20, // E1
  43.65, // F1
  49.00, // G1
  55.00, // A1
  61.74, // B1
  65.41, // C2
  73.42, // D2
  82.41, // E2
];

const E_PHRYGIAN_LEAD = [
  329.63, // E4
  349.23, // F4
  392.00, // G4
  440.00, // A4
  493.88, // B4
  523.25, // C5
  587.33, // D5
  659.25, // E5
];

// 16-step patterns (indices into E_PHRYGIAN_BASS, -1 = rest)
const COMBAT_BASS_PATTERN = [0, -1, 0, 1, 0, -1, 2, 1, 0, -1, 0, 3, 2, -1, 1, -1];
const INTENSE_BASS_PATTERN = [0, 0, 1, 0, 0, 4, 2, 1, 0, 0, 5, 4, 3, 2, 1, 1];
const MOTIF_PATTERN = [0, -1, -1, 1, -1, -1, 4, -1, 5, -1, 4, -1, 1, -1, -1, -1];
const INTENSE_LEAD_PATTERN = [7, -1, 5, 4, 1, -1, 0, -1, 7, -1, 8, 5, 4, -1, 1, 0];

/**
 * Procedural desert-industrial E Phrygian adaptive soundtrack.
 * Uses a lookahead setInterval scheduler with smooth layer crossfades.
 */
export class AdaptiveMusic {
  private readonly audio: Cs2Audio;
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;

  private menuGain: GainNode | null = null;
  private armoryGain: GainNode | null = null;
  private combatGain: GainNode | null = null;
  private intenseGain: GainNode | null = null;
  private gameoverGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private droneNodes: AudioNode[] = [];
  private droneOscs: OscillatorNode[] = [];
  private windSource: AudioBufferSourceNode | null = null;
  private windLfo: OscillatorNode | null = null;

  private state: MusicState = "menu";
  private playing = false;
  private disposed = false;
  private initialized = false;

  private timerId: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private readonly bpm = 122;
  private readonly scheduleAheadSec = 0.16;
  private readonly lookaheadMs = 50;

  constructor(audio: Cs2Audio) {
    this.audio = audio;
  }

  private ensureInit(): boolean {
    if (this.disposed) return false;
    const ctx = this.audio.getContext();
    const dest = this.audio.getMusicDestination();
    if (!ctx || !dest) return false;
    if (this.initialized && this.ctx === ctx) return true;

    this.ctx = ctx;
    this.dest = dest;
    this.initialized = true;

    this.menuGain = this.makeLayerGain(ctx, dest);
    this.armoryGain = this.makeLayerGain(ctx, dest);
    this.combatGain = this.makeLayerGain(ctx, dest);
    this.intenseGain = this.makeLayerGain(ctx, dest);
    this.gameoverGain = this.makeLayerGain(ctx, dest);

    // 3s white noise buffer for desert wind + percussion
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    this.setupMenuBeds(ctx);
    this.applyCrossfades(0.05);
    this.nextNoteTime = ctx.currentTime + 0.05;
    return true;
  }

  private makeLayerGain(ctx: AudioContext, dest: AudioNode): GainNode {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(dest);
    return g;
  }

  private setupMenuBeds(ctx: AudioContext): void {
    if (!this.menuGain || !this.noiseBuffer) return;

    // Haunting low desert drone (E1 + B1 fifth)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 210;
    droneFilter.Q.value = 1.4;
    droneFilter.connect(this.menuGain);

    const droneMix = ctx.createGain();
    droneMix.gain.value = 0.22;
    droneMix.connect(droneFilter);

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 41.20; // E1
    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.value = 61.74; // B1
    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.value = 82.41; // E2

    osc1.connect(droneMix);
    osc2.connect(droneMix);
    osc3.connect(droneMix);

    osc1.start();
    osc2.start();
    osc3.start();
    this.droneOscs.push(osc1, osc2, osc3);
    this.droneNodes.push(droneFilter, droneMix);

    // Warm wind-like bandpass filtered noise with slow LFO sweep
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.8;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.085;

    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 190;
    lfo.connect(lfoDepth);
    lfoDepth.connect(windFilter.frequency);

    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.menuGain);

    wind.start();
    lfo.start();
    this.windSource = wind;
    this.windLfo = lfo;
    this.droneNodes.push(windFilter, windGain, lfoDepth);
  }

  start(): void {
    if (this.disposed) return;
    this.playing = true;
    this.ensureInit();
    if (this.ctx) {
      this.nextNoteTime = this.ctx.currentTime + 0.06;
    }
    this.applyCrossfades(0.35);

    if (!this.timerId) {
      this.timerId = setInterval(() => this.schedulerTick(), this.lookaheadMs);
    }
  }

  stop(): void {
    this.playing = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.fadeAllToZero(0.25);
  }

  setState(state: MusicState): void {
    if (this.disposed) return;
    const changed = state !== this.state;
    this.state = state;
    if (!this.ensureInit()) return;

    if (changed && state === "gameover") {
      this.triggerGameoverChord();
    }
    this.applyCrossfades(state === "intense" ? 0.25 : 0.45);
  }

  private applyCrossfades(timeConstant: number): void {
    if (!this.ctx || !this.playing) return;
    const t = this.ctx.currentTime;
    const target = {
      menu: 0,
      armory: 0,
      combat: 0,
      intense: 0,
      gameover: 0,
    };

    switch (this.state) {
      case "menu":
        target.menu = 0.72;
        break;
      case "armory":
        target.menu = 0.22;
        target.armory = 0.75;
        break;
      case "combat":
        target.menu = 0.10;
        target.combat = 0.85;
        break;
      case "intense":
        target.menu = 0.08;
        target.combat = 0.78;
        target.intense = 0.82;
        break;
      case "gameover":
        target.menu = 0.18;
        target.gameover = 0.90;
        break;
    }

    this.menuGain?.gain.setTargetAtTime(target.menu, t, timeConstant);
    this.armoryGain?.gain.setTargetAtTime(target.armory, t, timeConstant);
    this.combatGain?.gain.setTargetAtTime(target.combat, t, timeConstant);
    this.intenseGain?.gain.setTargetAtTime(target.intense, t, timeConstant);
    this.gameoverGain?.gain.setTargetAtTime(target.gameover, t, timeConstant);
  }

  private fadeAllToZero(timeConstant: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.menuGain?.gain.setTargetAtTime(0, t, timeConstant);
    this.armoryGain?.gain.setTargetAtTime(0, t, timeConstant);
    this.combatGain?.gain.setTargetAtTime(0, t, timeConstant);
    this.intenseGain?.gain.setTargetAtTime(0, t, timeConstant);
    this.gameoverGain?.gain.setTargetAtTime(0, t, timeConstant);
  }

  private schedulerTick(): void {
    if (this.disposed || !this.playing) return;
    if (!this.ensureInit() || !this.ctx) return;
    if (this.ctx.state !== "running") return;

    const secondsPer16th = 60 / this.bpm / 4;
    // Prevent backlog burst after tab backgrounding
    if (this.nextNoteTime < this.ctx.currentTime - 0.1) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextNoteTime < this.ctx.currentTime + this.scheduleAheadSec) {
      this.scheduleStep(this.step, this.nextNoteTime, secondsPer16th);
      this.nextNoteTime += secondsPer16th;
      this.step = (this.step + 1) % 32;
    }
  }

  private scheduleStep(step: number, time: number, stepDur: number): void {
    const s16 = step % 16;

    // ARMORY: subdued rhythmic pulse + warm Phrygian chord pad
    if (this.armoryGain && (this.state === "armory" || this.state === "combat")) {
      if (s16 % 4 === 0) {
        this.scheduleSoftPulse(this.armoryGain, time, stepDur * 1.8);
      }
      if (step === 0 || step === 16) {
        const root = step === 0 ? 164.81 : 174.61; // E3 -> F3 Phrygian sway
        this.schedulePadChord(this.armoryGain, time, stepDur * 15.5, [root, root * 1.19, root * 1.5]);
      }
    }

    // COMBAT: driving kick/sub pulse, crisp hi-hat, E Phrygian bassline, sparse metallic motif
    if (this.combatGain && (this.state === "combat" || this.state === "intense")) {
      if (s16 === 0 || s16 === 4 || s16 === 8 || s16 === 10 || s16 === 12) {
        this.scheduleKick(this.combatGain, time, s16 % 4 === 0 ? 0.56 : 0.34);
      }
      if (s16 % 2 === 1 || s16 % 4 === 2) {
        this.scheduleHat(this.combatGain, time, s16 % 4 === 2 ? 0.14 : 0.075);
      }
      const bassIdx = COMBAT_BASS_PATTERN[s16];
      if (bassIdx >= 0) {
        this.scheduleBass(this.combatGain, time, stepDur * 0.9, E_PHRYGIAN_BASS[bassIdx], false);
      }
      if (step >= 16) {
        const motifIdx = MOTIF_PATTERN[s16];
        if (motifIdx >= 0) {
          this.scheduleMetallicMotif(this.combatGain, time, stepDur * 2.2, E_PHRYGIAN_LEAD[motifIdx]);
        }
      }
    }

    // INTENSE: double-time percussion + gritty mid-bass ostinato + tension lead
    if (this.intenseGain && this.state === "intense") {
      // Double-time shaker/hat
      this.scheduleHat(this.intenseGain, time, s16 % 2 === 0 ? 0.13 : 0.09);
      if (s16 === 2 || s16 === 6 || s16 === 14) {
        this.scheduleKick(this.intenseGain, time, 0.36);
      }
      if (s16 === 4 || s16 === 12) {
        this.scheduleIndustrialSnare(this.intenseGain, time, 0.22);
      }
      const gritIdx = INTENSE_BASS_PATTERN[s16];
      if (gritIdx >= 0) {
        this.scheduleBass(this.intenseGain, time, stepDur * 0.85, E_PHRYGIAN_BASS[gritIdx] * 2, true);
      }
      const leadIdx = INTENSE_LEAD_PATTERN[s16];
      if (leadIdx >= 0) {
        const freq = leadIdx === 8 ? E_PHRYGIAN_LEAD[0] * 2 : E_PHRYGIAN_LEAD[leadIdx];
        this.scheduleTensionLead(this.intenseGain, time, stepDur * 1.4, freq);
      }
    }
  }

  private scheduleSoftPulse(dest: AudioNode, time: number, dur: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(92, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.24, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private schedulePadChord(dest: AudioNode, time: number, dur: number, freqs: number[]): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 540;
    filter.Q.value = 0.8;
    filter.connect(dest);

    freqs.forEach((f) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, time);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(0.08, time + 0.45);
      g.gain.setValueAtTime(0.08, time + dur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      osc.connect(g);
      g.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    });
  }

  private scheduleKick(dest: AudioNode, time: number, peak: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  private scheduleIndustrialSnare(dest: AudioNode, time: number, peak: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1350;
    filter.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(time, Math.random() * 1.5, 0.16);
    src.stop(time + 0.17);
  }

  private scheduleHat(dest: AudioNode, time: number, peak: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 6800;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.042);

    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
    src.start(time, Math.random() * 1.5, 0.055);
    src.stop(time + 0.06);
  }

  private scheduleBass(
    dest: AudioNode,
    time: number,
    dur: number,
    freq: number,
    gritty: boolean,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = gritty ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(gritty ? 860 : 380, time);
    filter.frequency.exponentialRampToValueAtTime(gritty ? 240 : 140, time + dur);
    filter.Q.value = gritty ? 3.2 : 1.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gritty ? 0.18 : 0.28, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private scheduleMetallicMotif(dest: AudioNode, time: number, dur: number, freq: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);

    const mod = this.ctx.createOscillator();
    mod.type = "sine";
    mod.frequency.setValueAtTime(freq * 2.01, time);
    const modGain = this.ctx.createGain();
    modGain.gain.setValueAtTime(freq * 0.45, time);
    modGain.gain.exponentialRampToValueAtTime(1, time + dur * 0.7);
    mod.connect(modGain);
    modGain.connect(osc.frequency);

    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq * 1.4;
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.09, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(bp);
    bp.connect(g);
    g.connect(dest);

    osc.start(time);
    mod.start(time);
    osc.stop(time + dur + 0.03);
    mod.stop(time + dur + 0.03);
  }

  private scheduleTensionLead(dest: AudioNode, time: number, dur: number, freq: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq * 1.6, time);
    filter.Q.value = 2.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.07, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private triggerGameoverChord(): void {
    if (!this.ctx || !this.gameoverGain) return;
    const t = this.ctx.currentTime;
    const chord = [164.81, 174.61, 246.94]; // Dark E Phrygian cluster (E3, F3, B3)

    chord.forEach((f, idx) => {
      if (!this.ctx || !this.gameoverGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, t + 3.2);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(920 - idx * 140, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 3.2);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.gameoverGain);
      osc.start(t);
      osc.stop(t + 3.7);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }

    this.droneOscs.forEach((o) => {
      try {
        o.stop();
        o.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    });
    this.droneOscs = [];

    if (this.windSource) {
      try {
        this.windSource.stop();
        this.windSource.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
      this.windSource = null;
    }
    if (this.windLfo) {
      try {
        this.windLfo.stop();
        this.windLfo.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
      this.windLfo = null;
    }

    this.droneNodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    });
    this.droneNodes = [];

    this.menuGain = null;
    this.armoryGain = null;
    this.combatGain = null;
    this.intenseGain = null;
    this.gameoverGain = null;
    this.noiseBuffer = null;
    this.ctx = null;
    this.dest = null;
    this.initialized = false;
  }
}
