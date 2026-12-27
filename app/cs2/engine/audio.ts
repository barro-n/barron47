import type { WeaponId, ZombieArchetype } from "./types";

interface NoiseOptions {
  attack?: number;
  pan?: number;
  onEnded?: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Procedural Web Audio SFX synthesizer for Constant-Strike 2.
 * Safe no-op on SSR or before user gesture unlock.
 */
export class Cs2Audio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private gunBus: WaveShaperNode | null = null;
  private outputCeiling: WaveShaperNode | null = null;
  private canyonInput: BiquadFilterNode | null = null;
  private canyonConvolver: ConvolverNode | null = null;
  private canyonReturn: GainNode | null = null;
  private readonly activeSources = new Map<AudioScheduledSourceNode, () => void>();

  private whiteBuffer: AudioBuffer | null = null;
  private pinkBuffer: AudioBuffer | null = null;
  private crackBuffer: AudioBuffer | null = null;

  private sfxVolume = 0.85;
  private musicVolume = 0.45;
  private muted = false;
  private disposed = false;

  // Rate-limiting timestamps (performance.now ms)
  private lastGroanMs = 0;
  private activeGroans = 0;
  private lastZombieDeathMs = 0;
  private lastFootstepMs = 0;
  private lastBomberBeepMs = 0;
  private lastChainArcMs = 0;
  private lastXpMs = 0;
  private lastWhizMs = 0;
  private lastDistShotMs = 0;

  /**
   * Create or resume the AudioContext on a user gesture.
   * Safe to call multiple times and on SSR.
   */
  unlock(): void {
    if (this.disposed) return;
    if (typeof window === "undefined") return;

    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return;
      }
      this.setupGraph(this.ctx);
      this.buildBuffers(this.ctx);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay rejection; next user gesture will retry.
      });
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 1;
    const outputCeiling = ctx.createWaveShaper();
    const ceilingCurve = new Float32Array(4097);
    for (let i = 0; i < ceilingCurve.length; i++) {
      const sample = (2 * i) / (ceilingCurve.length - 1) - 1;
      const magnitude = Math.abs(sample);
      ceilingCurve[i] = magnitude <= 0.78
        ? sample
        : Math.sign(sample) * (0.78 + 0.19 * Math.tanh((magnitude - 0.78) / 0.19));
    }
    outputCeiling.curve = ceilingCurve;
    master.connect(outputCeiling);
    outputCeiling.connect(ctx.destination);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = this.sfxVolume;
    sfxGain.connect(master);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.14;
    compressor.connect(sfxGain);

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = 1.0;
    sfxBus.connect(compressor);

    const gunBus = ctx.createWaveShaper();
    const driveCurve = new Float32Array(4097);
    for (let i = 0; i < driveCurve.length; i++) {
      const sample = (2 * i) / (driveCurve.length - 1) - 1;
      driveCurve[i] = 0.86 * Math.tanh(1.6 * sample);
    }
    gunBus.curve = driveCurve;
    gunBus.oversample = "2x";
    gunBus.connect(sfxBus);

    const canyonInput = ctx.createBiquadFilter();
    canyonInput.type = "highpass";
    canyonInput.frequency.value = 155;
    canyonInput.Q.value = 0.7;

    const canyonConvolver = ctx.createConvolver();
    // The impulse is explicitly scaled, so send levels stay predictable.
    canyonConvolver.normalize = false;
    canyonConvolver.buffer = this.buildCanyonImpulse(ctx);

    const canyonReturn = ctx.createGain();
    canyonReturn.gain.value = 0.82;
    canyonInput.connect(canyonConvolver);
    canyonConvolver.connect(canyonReturn);
    canyonReturn.connect(sfxBus);

    const musicGain = ctx.createGain();
    musicGain.gain.value = this.musicVolume;
    musicGain.connect(master);

    this.masterGain = master;
    this.sfxGain = sfxGain;
    this.compressor = compressor;
    this.sfxBus = sfxBus;
    this.musicGain = musicGain;
    this.gunBus = gunBus;
    this.outputCeiling = outputCeiling;
    this.canyonInput = canyonInput;
    this.canyonConvolver = canyonConvolver;
    this.canyonReturn = canyonReturn;
  }

  private buildCanyonImpulse(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const duration = 1.35;
    const impulse = ctx.createBuffer(2, Math.round(sr * duration), sr);

    // Uneven wall distances produce isolated early returns and broader late echoes.
    const reflections = [
      { left: 0.036, right: 0.049, level: 0.36, width: 0.006 },
      { left: 0.082, right: 0.067, level: 0.29, width: 0.011 },
      { left: 0.136, right: 0.159, level: 0.24, width: 0.018 },
      { left: 0.223, right: 0.197, level: 0.18, width: 0.027 },
      { left: 0.318, right: 0.354, level: 0.13, width: 0.046 },
      { left: 0.481, right: 0.439, level: 0.075, width: 0.065 },
      { left: 0.654, right: 0.705, level: 0.038, width: 0.085 },
    ];
    // Scale the diffuse field to hold roughly the same energy at different sample rates.
    const noiseScale = Math.sqrt(48000 / sr);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (const { left, right, level, width } of reflections) {
        const start = Math.round((channel === 0 ? left : right) * sr);
        const length = Math.round(width * sr);
        const smoothing = 1 - Math.exp(-2 * Math.PI * (5200 - 4200 * left) / sr);
        let reflection = 0;
        data[start] += level * 0.3;
        for (let i = 1; i < length; i++) {
          reflection += smoothing * (randRange(-1, 1) - reflection);
          const envelope = Math.min(1, i / (0.001 * sr)) * Math.pow(1 - i / length, 2);
          data[start + i] += reflection * envelope * level * 0.1 * noiseScale;
        }
      }

      let filtered = 0;
      for (let i = Math.round(0.095 * sr); i < data.length; i++) {
        const t = i / sr;
        const cutoff = 3600 * Math.exp(-1.8 * t);
        const smoothing = 1 - Math.exp(-2 * Math.PI * cutoff / sr);
        filtered += smoothing * (randRange(-1, 1) - filtered);
        const fadeIn = Math.min(1, (t - 0.095) / 0.14);
        const fadeOut = Math.min(1, (duration - t) / 0.12);
        data[i] += filtered * fadeIn * fadeOut * Math.exp(-5.3 * t) * 0.019 * noiseScale;
      }
    }
    return impulse;
  }

  private buildBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;

    // 2s white noise
    const whiteLen = sr * 2;
    const white = ctx.createBuffer(1, whiteLen, sr);
    const wData = white.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteBuffer = white;

    // 2s pink noise (Paul Kellet approximation)
    const pinkLen = sr * 2;
    const pink = ctx.createBuffer(1, pinkLen, sr);
    const pData = pink.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < pinkLen; i++) {
      const wn = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + wn * 0.0555179;
      b1 = 0.99332 * b1 + wn * 0.0750759;
      b2 = 0.96900 * b2 + wn * 0.1538520;
      b3 = 0.86650 * b3 + wn * 0.3104856;
      b4 = 0.55000 * b4 + wn * 0.5329522;
      b5 = -0.7616 * b5 - wn * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + wn * 0.5362) * 0.11;
      b6 = wn * 0.115926;
    }
    this.pinkBuffer = pink;

    // 0.25s crisp transient crack buffer
    const crackLen = Math.floor(sr * 0.25);
    const crack = ctx.createBuffer(1, crackLen, sr);
    const cData = crack.getChannelData(0);
    for (let i = 0; i < crackLen; i++) {
      const t = i / sr;
      const env = 0.72 * Math.exp(-t / 0.013) + 0.28 * Math.exp(-t / 0.058);
      cData[i] = (Math.random() * 2 - 1) * env;
    }
    this.crackBuffer = crack;
  }

  getContext(): AudioContext | null {
    return this.disposed ? null : this.ctx;
  }

  getSfxDestination(): AudioNode | null {
    return this.disposed || this.muted || this.sfxVolume <= 0 ? null : this.sfxBus;
  }

  getMusicDestination(): AudioNode | null {
    return this.disposed ? null : this.musicGain;
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = clamp(v, 0, 1);
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.02);
    }
  }

  setMusicVolume(v: number): void {
    this.musicVolume = clamp(v, 0, 1);
    if (this.ctx && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.03);
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ready(): { ctx: AudioContext; bus: GainNode } | null {
    if (this.disposed || this.muted || !this.ctx || !this.sfxBus) return null;
    if (this.ctx.state !== "running") return null;
    return { ctx: this.ctx, bus: this.sfxBus };
  }

  private connectCanyonSend(node: AudioNode, amount: number): GainNode | null {
    if (!this.ctx || !this.canyonInput || amount <= 0) return null;
    const send = this.ctx.createGain();
    send.gain.value = amount;
    node.connect(send);
    send.connect(this.canyonInput);
    return send;
  }

  private trackSource(
    source: AudioScheduledSourceNode,
    nodes: (AudioNode | null)[],
    onEnded?: () => void,
  ): void {
    const release = () => {
      if (!this.activeSources.delete(source)) return;
      source.onended = null;
      source.disconnect();
      for (const node of nodes) node?.disconnect();
      onEnded?.();
    };
    this.activeSources.set(source, release);
    source.onended = release;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    buffer: AudioBuffer | null,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number,
    reverbSend = 0,
    options: NoiseOptions = {},
  ): void {
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // The crack buffer has its own attack. Randomize only sustained noise.
    const offset = buffer === this.crackBuffer
      ? 0
      : Math.random() * Math.max(0, buffer.duration - duration - 0.02);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        startTime + duration,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    const attack = Math.min(options.attack ?? 0.004, duration * 0.2);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    const panner = options.pan === undefined ? null : ctx.createStereoPanner();
    if (panner && options.pan !== undefined) {
      panner.pan.value = options.pan;
      gain.connect(panner);
      panner.connect(dest);
    } else {
      gain.connect(dest);
    }
    const send = this.connectCanyonSend(panner ?? gain, reverbSend);
    this.trackSource(src, [filter, gain, panner, send], options.onEnded);

    src.start(startTime, offset, duration + 0.02);
    src.stop(startTime + duration + 0.03);
  }

  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    startTime: number,
    duration: number,
    freqStart: number,
    freqEnd: number,
    gainPeak: number,
    attack = 0.003,
    reverbSend = 0,
    onEnded?: () => void,
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, freqEnd),
        startTime + duration,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    const send = this.connectCanyonSend(gain, reverbSend);
    this.trackSource(osc, [gain, send], onEnded);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playAction(
    ctx: AudioContext,
    bus: AudioNode,
    time: number,
    pitch: number,
    length: number,
    weight: number,
  ): void {
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, time, length, "bandpass",
      pitch, pitch * 0.47, 2.6, weight, 0, { attack: 0.0007 });
    this.playTone(ctx, bus, "triangle", time + 0.002, length * 0.72,
      pitch * 0.24, pitch * 0.11, weight * 0.62, 0.0008);
  }

  private playBrassClink(
    ctx: AudioContext,
    bus: AudioNode,
    time: number,
    pitch: number,
    weight: number,
  ): void {
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, time, 0.015, "bandpass",
      pitch * 1.5, pitch, 3.8, weight * 0.85, 0, { attack: 0.0005 });
    this.playTone(ctx, bus, "sine", time, 0.049, pitch, pitch * 0.98, weight, 0.0007);
    this.playTone(ctx, bus, "sine", time + 0.001, 0.031,
      pitch * 1.67, pitch * 1.64, weight * 0.46, 0.0007);
    this.playTone(ctx, bus, "sine", time + 0.039, 0.028,
      pitch * 0.91, pitch * 0.88, weight * 0.39, 0.0007);
  }

  /**
   * Layered procedural gunshot or knife slash.
   * Optional papTier > 0 adds subtle energized Pack-a-Punch harmonic punch.
   */
  playShot(weaponId: WeaponId, papTier = 0): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const gun = this.gunBus ?? bus;
    const t = ctx.currentTime;
    const jitter = randRange(0.95, 1.05);
    const snap = { attack: 0.00065 };

    switch (weaponId) {
      case "usp": {
        this.playAction(ctx, bus, t + 0.006, 3100 * jitter, 0.022, 0.12);
        this.playTone(ctx, gun, "triangle", t, 0.047, 275 * jitter, 97, 0.26, 0.0012);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.028, "bandpass",
          2950 * jitter, 1350, 1.5, 0.53, 0.075, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.004, 0.046, "bandpass",
          1680, 760, 0.95, 0.37, 0.05);
        this.playBrassClink(ctx, bus, t + randRange(0.18, 0.23), 3270 * jitter, 0.042);
        break;
      }

      case "deagle": {
        this.playAction(ctx, bus, t + 0.011, 2480 * jitter, 0.028, 0.19);
        this.playTone(ctx, gun, "sine", t + 0.001, 0.18, 228 * jitter, 49, 0.74, 0.0016, 0.24);
        this.playTone(ctx, gun, "triangle", t + 0.004, 0.08, 337 * jitter, 102, 0.27, 0.0015, 0.19);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.086, "highpass",
          1510 * jitter, 600, 0.75, 1.03, 0.78, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.006, 0.17, "bandpass",
          1050 * jitter, 230, 0.66, 0.51, 0.4);
        this.playBrassClink(ctx, bus, t + randRange(0.24, 0.30), 2590 * jitter, 0.082);
        break;
      }

      case "p90": {
        this.playAction(ctx, bus, t + 0.004, 3650 * jitter, 0.014, 0.12);
        this.playTone(ctx, gun, "triangle", t, 0.044, 355 * jitter, 114, 0.34, 0.001);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.038, "highpass",
          3100 * jitter, 1380, 0.8, 0.71, 0.25, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.009, 0.043, "bandpass",
          2240 * jitter, 1020, 1.45, 0.32, 0.13);
        this.playBrassClink(ctx, bus, t + randRange(0.19, 0.24), 3630 * jitter, 0.035);
        break;
      }

      case "nova": {
        this.playAction(ctx, bus, t + 0.005, 1760 * jitter, 0.025, 0.15);
        this.playTone(ctx, gun, "sine", t + 0.002, 0.24, 185 * jitter, 38, 0.78, 0.002, 0.31);
        this.playTone(ctx, gun, "triangle", t + 0.004, 0.115, 228 * jitter, 62, 0.29, 0.002, 0.22);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.12, "bandpass",
          1750 * jitter, 430, 0.65, 1.10, 0.67, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.002, 0.082, "highpass",
          2260, 720, 0.75, 0.43, 0.37, { ...snap, pan: -0.54 });
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.007, 0.102, "bandpass",
          2510, 590, 0.68, 0.49, 0.39, { ...snap, pan: 0.54 });
        this.playAction(ctx, bus, t + 0.32, 2050, 0.050, 0.19);
        this.playAction(ctx, bus, t + 0.397, 1370, 0.032, 0.25);
        this.playBrassClink(ctx, bus, t + randRange(0.33, 0.34), 1840 * jitter, 0.075);
        break;
      }

      case "m4a4": {
        // The legacy weapon ID uses the suppressed rifle sound.
        this.playAction(ctx, bus, t + 0.012, 2680 * jitter, 0.021, 0.18);
        this.playTone(ctx, gun, "triangle", t, 0.068, 209 * jitter, 63, 0.40, 0.0014);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t, 0.067, "bandpass",
          1350 * jitter, 455, 0.82, 0.66, 0.10, snap);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t + 0.004, 0.033, "bandpass",
          3480 * jitter, 1470, 1.7, 0.69, 0.14, snap);
        this.playBrassClink(ctx, bus, t + randRange(0.21, 0.28), 2850 * jitter, 0.054);
        break;
      }

      case "ak47": {
        this.playAction(ctx, bus, t + 0.009, 2190 * jitter, 0.029, 0.18);
        this.playTone(ctx, gun, "triangle", t + 0.002, 0.102, 363 * jitter, 104, 0.46, 0.0015, 0.25);
        this.playTone(ctx, gun, "sine", t + 0.004, 0.14, 166 * jitter, 48, 0.65, 0.002, 0.18);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.074, "highpass",
          1900 * jitter, 720, 0.83, 0.95, 0.59, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.005, 0.113, "bandpass",
          815 * jitter, 290, 1.12, 0.68, 0.37);
        this.playBrassClink(ctx, bus, t + randRange(0.21, 0.28), 2710 * jitter, 0.064);
        break;
      }

      case "awp": {
        this.playAction(ctx, bus, t + 0.008, 1830 * jitter, 0.034, 0.16);
        this.playTone(ctx, gun, "sine", t + 0.002, 0.32, 181 * jitter, 31, 0.86, 0.002, 0.48);
        this.playTone(ctx, gun, "triangle", t + 0.005, 0.188, 245 * jitter, 68, 0.48, 0.003, 0.57);
        this.playNoiseBurst(ctx, gun, this.crackBuffer, t, 0.134, "highpass",
          1270 * jitter, 390, 0.72, 1.14, 0.93, snap);
        this.playNoiseBurst(ctx, gun, this.whiteBuffer, t + 0.009, 0.27, "bandpass",
          927 * jitter, 180, 0.69, 0.62, 0.68);
        this.playBrassClink(ctx, bus, t + randRange(0.32, 0.34), 2050 * jitter, 0.074);
        this.playAction(ctx, bus, t + 0.42, 2850, 0.063, 0.21);
        this.playAction(ctx, bus, t + 0.528, 2280, 0.05, 0.18);
        this.playAction(ctx, bus, t + 0.581, 1510, 0.025, 0.22);
        break;
      }

      case "knife": {
        this.playAction(ctx, bus, t, 2300 * jitter, 0.018, 0.073);
        this.playTone(ctx, bus, "triangle", t + 0.01, 0.057, 238 * jitter, 90, 0.12, 0.004);
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.004, 0.14, "bandpass",
          4100 * jitter, 890, 2.1, 0.46, 0.11, { attack: 0.009 });
        this.playTone(ctx, bus, "sine", t + 0.011, 0.092, 3480 * jitter, 2370, 0.058, 0.004, 0.07);
        // A quieter metallic tick as the blade settles in the grip.
        this.playBrassClink(ctx, bus, t + 0.185, 3050 * jitter, 0.026);
        break;
      }
    }

    if (papTier > 0 && weaponId !== "knife") {
      const baseFreq = papTier >= 2 ? 1280 : 940;
      this.playTone(ctx, bus, "sine", t, 0.11, baseFreq * jitter, baseFreq * 0.35, 0.11, 0.001, 0.18);
      this.playTone(ctx, bus, "triangle", t + 0.005, 0.09, baseFreq * 1.5 * jitter, baseFreq * 0.5, 0.06, 0.001, 0.12);
    }
  }

  playReloadStart(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    // Mag release click + slide out
    this.playTone(ctx, bus, "square", t, 0.025, 1150, 520, 0.08, 0.001);
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.04, 0.09, "bandpass", 1500, 750, 2.2, 0.14);
  }

  playReloadFinish(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    // Mag seat thump
    this.playTone(ctx, bus, "triangle", t, 0.05, 220, 95, 0.22, 0.002);
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.01, 0.04, "bandpass", 1100, 600, 1.8, 0.16);
    // Bolt/slide rack
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.12, 0.055, "bandpass", 2200, 1250, 2.8, 0.15);
    this.playTone(ctx, bus, "square", t + 0.17, 0.028, 720, 380, 0.08, 0.001);
  }

  playEmptyClick(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playTone(ctx, bus, "square", t, 0.02, 1650, 820, 0.12, 0.001);
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.018, "highpass", 2200, 1800, 1.2, 0.12);
  }

  /**
   * Body hit tick, or iconic crunchy metallic helmet DINK on headshot.
   */
  playHitMarker(headshot: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    if (headshot) {
      this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.026, "highpass",
        2850, 940, 0.8, 0.49, 0, { attack: 0.00055 });
      this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.072, "bandpass",
        2460, 2460, 16, 0.24, 0, { attack: 0.0007 });
      this.playTone(ctx, bus, "sine", t + 0.001, 0.108, 2460, 2448, 0.19, 0.001);
      this.playTone(ctx, bus, "sine", t + 0.002, 0.073, 3685, 3650, 0.091, 0.001);
      this.playTone(ctx, bus, "sine", t, 0.040, 5230, 5190, 0.061, 0.0007);
    } else {
      this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.017, "bandpass",
        3100, 1750, 1.15, 0.38, 0, { attack: 0.00055 });
      this.playTone(ctx, bus, "triangle", t, 0.018, 1770, 1150, 0.15, 0.0007);
    }
  }

  playUiHover(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playTone(ctx, bus, "sine", t, 0.026, 1460, 1270, 0.055, 0.001);
    this.playTone(ctx, bus, "triangle", t, 0.014, 2160, 1770, 0.02, 0.0008);
  }

  playUiClick(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.019, "bandpass",
      2890, 1560, 1.6, 0.16, 0, { attack: 0.00065 });
    this.playTone(ctx, bus, "triangle", t, 0.038, 940, 460, 0.13, 0.001);
  }

  playKillConfirm(streak: number): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const lift = Number.isFinite(streak) ? clamp(Math.floor(streak) - 1, 0, 7) : 0;
    const root = 392 * Math.pow(2, lift / 12);
    this.playTone(ctx, bus, "sine", t, 0.18, 162, 47, 0.45, 0.002);
    this.playTone(ctx, bus, "triangle", t, 0.060, 252, 89, 0.16, 0.0015);
    this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.027, "bandpass",
      1410, 700, 1.15, 0.19, 0, { attack: 0.0008 });
    this.playTone(ctx, bus, "sine", t + 0.024, 0.095, root, root, 0.085, 0.003);
    this.playTone(ctx, bus, "triangle", t + 0.072, 0.14, root * 1.5, root * 1.5, 0.068, 0.004);
  }

  playFootstep(surface: "sand" | "stone" | "metal", sprinting: boolean): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const minGap = sprinting ? 140 : 210;
    if (nowMs - this.lastFootstepMs < minGap) return;
    this.lastFootstepMs = nowMs;

    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const vol = sprinting ? 1.0 : 0.62;
    const j = randRange(0.88, 1.14);

    if (surface === "sand") {
      this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.095, "bandpass", 650 * j, 340, 0.9, 0.14 * vol);
      this.playTone(ctx, bus, "sine", t, 0.055, 95 * j, 48, 0.09 * vol, 0.003);
    } else if (surface === "stone") {
      this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.05, "bandpass", 1300 * j, 620, 1.6, 0.11 * vol);
      this.playTone(ctx, bus, "triangle", t, 0.045, 165 * j, 75, 0.13 * vol, 0.002);
    } else {
      // metal clang
      this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.06, "bandpass", 2200 * j, 1100, 3.0, 0.09 * vol);
      this.playTone(ctx, bus, "sine", t, 0.11, 480 * j, 420 * j, 0.09 * vol, 0.001);
      this.playTone(ctx, bus, "triangle", t, 0.09, 890 * j, 820 * j, 0.05 * vol, 0.001);
    }
  }

  /**
   * Rate-limited zombie groan attenuated by distance so hordes never clip.
   */
  playZombieGroan(archetype: ZombieArchetype, distance: number): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.activeGroans >= 3 || nowMs - this.lastGroanMs < 380) return;

    const r = this.ready();
    if (!r) return;
    const distAtten = clamp(1 - distance / 36, 0, 1);
    if (distAtten <= 0.05) return;

    this.lastGroanMs = nowMs;
    this.activeGroans++;

    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const j = randRange(0.9, 1.12);

    let baseFreq = 92;
    let dur = 0.55;
    let filterFreq = 420;
    if (archetype === "brute") {
      baseFreq = 58;
      dur = 0.78;
      filterFreq = 280;
    } else if (archetype === "sprinter") {
      baseFreq = 138;
      dur = 0.34;
      filterFreq = 680;
    } else if (archetype === "spitter") {
      baseFreq = 165;
      dur = 0.44;
      filterFreq = 920;
    } else if (archetype === "bomber") {
      baseFreq = 112;
      dur = 0.42;
      filterFreq = 540;
    }

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(baseFreq * j, t);
    osc.frequency.linearRampToValueAtTime(baseFreq * 0.78 * j, t + dur);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq * j, t);
    filter.frequency.linearRampToValueAtTime(filterFreq * 0.65 * j, t + dur);
    filter.Q.value = 3.2;

    const gain = ctx.createGain();
    const peak = 0.16 * distAtten * distAtten;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(bus);

    this.trackSource(osc, [filter, gain], () => {
      this.activeGroans = Math.max(0, this.activeGroans - 1);
    });
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  playZombieDeath(): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastZombieDeathMs < 65) return;
    this.lastZombieDeathMs = nowMs;

    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const j = randRange(0.9, 1.1);

    this.playTone(ctx, bus, "sawtooth", t, 0.24, 125 * j, 42, 0.16, 0.004);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.22, "lowpass", 640 * j, 160, 1.2, 0.18);
  }

  playExplosion(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    this.playTone(ctx, bus, "sine", t + 0.003, 0.52, 148, 27, 0.82, 0.003, 0.38);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t + 0.009, 0.68, "lowpass",
      1570, 115, 0.72, 0.78, 0.58);
    this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.14, "bandpass",
      1860, 360, 0.73, 0.94, 0.75, { attack: 0.0009 });
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.018, 0.30, "bandpass",
      810, 165, 0.86, 0.40, 0.42);
  }

  playShockwave(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    this.playTone(ctx, bus, "sine", t, 0.45, 220, 38, 0.62, 0.005, 0.3);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.48, "bandpass", 1800, 140, 2.4, 0.42, 0.35);
    this.playTone(ctx, bus, "triangle", t, 0.28, 660, 120, 0.16, 0.004, 0.2);
  }

  playChainArc(): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastChainArcMs < 55) return;
    this.lastChainArcMs = nowMs;

    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const j = randRange(0.9, 1.18);

    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.12, "bandpass", 3600 * j, 1800, 3.5, 0.22, 0.12);
    this.playTone(ctx, bus, "sawtooth", t, 0.10, 620 * j, 180, 0.12, 0.002);
    this.playTone(ctx, bus, "square", t + 0.03, 0.06, 1340 * j, 420, 0.07, 0.001);
  }

  playPlayerHurt(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    this.playTone(ctx, bus, "sine", t, 0.20, 130, 42, 0.56, 0.003);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.16, "lowpass", 520, 140, 1.0, 0.34);
    this.playTone(ctx, bus, "sine", t + 0.01, 0.18, 920, 740, 0.05, 0.005);
  }

  playXpPickup(pitchFactor = 1): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastXpMs < 35) return;
    this.lastXpMs = nowMs;

    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const f = clamp(pitchFactor, 0.65, 2.2);

    this.playTone(ctx, bus, "sine", t, 0.11, 660 * f, 990 * f, 0.11, 0.002);
    this.playTone(ctx, bus, "triangle", t + 0.03, 0.09, 1320 * f, 1540 * f, 0.05, 0.002);
  }

  playLevelUp(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const notes = [329.63, 440, 493.88, 659.25]; // E4 A4 B4 E5
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.075;
      this.playTone(ctx, bus, "triangle", start, 0.42, freq, freq, 0.18, 0.01, 0.18);
      this.playTone(ctx, bus, "sine", start, 0.48, freq * 2, freq * 2, 0.07, 0.01, 0.12);
    });
  }

  /**
   * Dramatic low brassy horn hit for wave start.
   */
  playWaveStart(wave: number): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const base = wave % 5 === 0 ? 73.42 : 82.41; // D2 on boss-like waves, E2 otherwise

    [-6, 0, 6].forEach((cents) => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(base, t);
      osc.detune.value = cents;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(180, t);
      filter.frequency.exponentialRampToValueAtTime(760, t + 0.18);
      filter.frequency.exponentialRampToValueAtTime(220, t + 1.35);
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      const send = this.connectCanyonSend(gain, 0.32);
      this.trackSource(osc, [filter, gain, send]);

      osc.start(t);
      osc.stop(t + 1.45);
    });

    this.playTone(ctx, bus, "sine", t, 0.65, base * 0.5, base * 0.48, 0.36, 0.02, 0.15);
  }

  playWaveClear(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const notes = [493.88, 659.25, 783.99]; // B4 E5 G5
    notes.forEach((freq, i) => {
      this.playTone(ctx, bus, "triangle", t + i * 0.09, 0.46, freq, freq, 0.14, 0.008, 0.22);
      this.playTone(ctx, bus, "sine", t + i * 0.09, 0.52, freq * 2, freq * 2, 0.05, 0.008, 0.15);
    });
  }

  playPurchase(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playTone(ctx, bus, "sine", t, 0.09, 987.77, 987.77, 0.16, 0.002);
    this.playTone(ctx, bus, "sine", t + 0.06, 0.18, 1318.51, 1318.51, 0.16, 0.002, 0.1);
    this.playTone(ctx, bus, "square", t + 0.01, 0.025, 1900, 1200, 0.04, 0.001);
  }

  playPackAPunch(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    // Mechanical clunk
    this.playTone(ctx, bus, "triangle", t, 0.09, 190, 72, 0.28, 0.002);
    // Energized rising harmonic chord
    const notes = [329.63, 493.88, 659.25, 987.77];
    notes.forEach((f, i) => {
      this.playTone(ctx, bus, "sawtooth", t + 0.06 + i * 0.055, 0.42, f * 0.85, f, 0.08, 0.015, 0.22);
      this.playTone(ctx, bus, "sine", t + 0.06 + i * 0.055, 0.5, f * 2, f * 2, 0.05, 0.01, 0.2);
    });
  }

  playWeaponSwitch(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.075, "bandpass", 920, 420, 1.5, 0.12);
    this.playTone(ctx, bus, "square", t + 0.04, 0.022, 1180, 640, 0.06, 0.001);
  }

  playBomberBeep(): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastBomberBeepMs < 110) return;
    this.lastBomberBeepMs = nowMs;

    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    this.playTone(ctx, bus, "square", t, 0.065, 2450, 2420, 0.11, 0.001);
    this.playTone(ctx, bus, "sine", t, 0.07, 1225, 1225, 0.06, 0.001);
  }

  /**
   * Supersonic zip-crack Doppler noise sweep when an enemy bullet passes close by.
   */
  playBulletWhiz(distance: number): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastWhizMs < 65) return;

    const atten = clamp(1 - Math.max(0, distance) / 7, 0, 1);
    if (atten <= 0.05) return;

    const r = this.ready();
    if (!r) return;
    this.lastWhizMs = nowMs;

    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const j = randRange(0.9, 1.12);
    const vol = atten * atten;

    // Brief supersonic shock crack
    this.playNoiseBurst(
      ctx,
      bus,
      this.crackBuffer,
      t,
      0.036,
      "bandpass",
      3100 * j,
      980,
      1.6,
      0.26 * vol,
      0.08 * atten,
    );
    // Doppler zip sweep (high -> low bandpass noise)
    this.playNoiseBurst(
      ctx,
      bus,
      this.whiteBuffer,
      t,
      0.12,
      "bandpass",
      4400 * j,
      640,
      3.2,
      0.24 * atten,
      0.05 * atten,
    );
    // Subtle whistling harmonic edge
    this.playTone(
      ctx,
      bus,
      "sine",
      t,
      0.095,
      2150 * j,
      390,
      0.055 * atten,
      0.002,
      0,
    );
  }

  /**
   * Ascending tactical harmonic sting for Deathmatch multi-kill streaks.
   * 2 = Double, 3 = Triple, 4+ = Mega / Godlike.
   */
  playKillStreak(streak: number): void {
    if (streak < 2) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    if (streak === 2) {
      // Double kill: crisp ascending fifth
      const notes = [523.25, 783.99]; // C5 -> G5
      notes.forEach((freq, idx) => {
        const start = t + idx * 0.068;
        this.playTone(ctx, bus, "triangle", start, 0.28, freq, freq, 0.17, 0.004, 0.18);
        this.playTone(ctx, bus, "sine", start, 0.34, freq * 2, freq * 2, 0.065, 0.004, 0.12);
      });
      this.playTone(ctx, bus, "sine", t, 0.16, 130.81, 65.41, 0.22, 0.003, 0.08);
    } else if (streak === 3) {
      // Triple kill: tight soaring triad
      const notes = [587.33, 783.99, 1046.5]; // D5 -> G5 -> C6
      notes.forEach((freq, idx) => {
        const start = t + idx * 0.065;
        this.playTone(ctx, bus, "triangle", start, 0.34, freq, freq, 0.18, 0.004, 0.22);
        this.playTone(ctx, bus, "sine", start, 0.4, freq * 2, freq * 2, 0.075, 0.004, 0.16);
      });
      this.playTone(ctx, bus, "sine", t, 0.22, 146.83, 73.42, 0.26, 0.003, 0.12);
    } else {
      // 4+ Mega / Godlike: punchy escalating fanfare with subtle pitch lift per extra kill
      const lift = Math.min(4, streak - 4);
      const semis = Math.pow(2, lift / 12);
      const notes = [659.25, 880, 1174.66, 1567.98]; // E5 -> A5 -> D6 -> G6
      notes.forEach((freq, idx) => {
        const start = t + idx * 0.062;
        const f = freq * semis;
        this.playTone(ctx, bus, "triangle", start, 0.42, f, f, 0.19, 0.004, 0.28);
        this.playTone(ctx, bus, "sine", start, 0.48, f * 1.5, f * 1.5, 0.06, 0.005, 0.2);
        this.playTone(ctx, bus, "sawtooth", start, 0.2, f * 0.5, f * 0.5, 0.055, 0.004, 0.14);
      });
      this.playTone(ctx, bus, "sine", t, 0.32, 164.81 * semis, 55, 0.34, 0.003, 0.16);
      this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.05, "bandpass", 2800, 1200, 1.4, 0.14, 0.15);
    }
  }

  /**
   * Crisp low-to-high tactical radio/boot chime on Deathmatch respawn.
   */
  playRespawn(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    // Brief radio squelch burst
    this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.048, "bandpass", 2150, 1350, 2.2, 0.11, 0.05);
    // Low-to-high confirmation chime
    this.playTone(ctx, bus, "triangle", t + 0.015, 0.12, 440, 440, 0.15, 0.003, 0.12);
    this.playTone(ctx, bus, "triangle", t + 0.08, 0.22, 659.25, 659.25, 0.16, 0.003, 0.16);
    this.playTone(ctx, bus, "sine", t + 0.08, 0.24, 1318.51, 1318.51, 0.06, 0.003, 0.1);
    // Subtle lock-in thump
    this.playTone(ctx, bus, "sine", t, 0.075, 145, 78, 0.2, 0.002, 0);
  }

  /**
   * Weighty muffled sub-thud + short ear-ring fade when the player is eliminated.
   */
  playPlayerDeath(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;

    // Heavy muffled sub-bass impact
    this.playTone(ctx, bus, "sine", t, 0.58, 118, 26, 0.78, 0.004, 0.2);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.5, "lowpass", 420, 95, 0.9, 0.5, 0.22);
    this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.09, "lowpass", 760, 180, 1.0, 0.34, 0.1);
    // Short subtle ear-ring fade
    this.playTone(ctx, bus, "sine", t + 0.02, 0.95, 2780, 2640, 0.055, 0.07, 0);
  }

  /**
   * Distance-attenuated & lowpass-filtered gunshot for enemy bots fighting across Dust II.
   */
  playDistanceShot(weaponId: WeaponId, distance: number, pan = 0, occluded = false): void {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - this.lastDistShotMs < 38) return;

    const r = this.ready();
    if (!r) return;

    const d = Math.max(0, distance);
    if (weaponId === "knife" && d > 10) return;

    const maxDist =
      weaponId === "awp"
        ? 135
        : weaponId === "ak47" || weaponId === "m4a4" || weaponId === "deagle" || weaponId === "nova"
          ? 95
          : 65;

    const norm = clamp(d / maxDist, 0, 1);
    if (norm >= 0.98) return;

    this.lastDistShotMs = nowMs;

    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const j = randRange(0.92, 1.08);
    const inv = 1 - norm;
    const baseGain =
      weaponId === "awp"
        ? 0.72
        : weaponId === "usp"
          ? 0.26
          : weaponId === "knife"
            ? 0.22
            : 0.52;
    const atten = inv * inv * baseGain * (occluded ? 0.45 : 1);
    if (atten <= 0.01) return;

    const cutoff = 460 + Math.pow(inv, 1.8) * 6200;
    const reverbSend = 0.16 + norm * 0.75;

    const distFilter = ctx.createBiquadFilter();
    distFilter.type = "lowpass";
    distFilter.frequency.value = occluded ? Math.min(960, cutoff) : cutoff;
    distFilter.Q.value = 0.7;

    const distGain = ctx.createGain();
    distGain.gain.value = atten;
    distFilter.connect(distGain);
    const stereo = pan ? ctx.createStereoPanner() : null;
    if (stereo) {
      stereo.pan.value = clamp(pan, -1, 1);
      distGain.connect(stereo);
    }
    const output = stereo ?? distGain;
    output.connect(bus);
    const send = this.connectCanyonSend(output, reverbSend);

    const disconnectBus = () => {
      distFilter.disconnect();
      distGain.disconnect();
      stereo?.disconnect();
      send?.disconnect();
    };
    let activeNodes = 0;
    const releaseBus = () => {
      if (--activeNodes === 0) disconnectBus();
    };

    const spawnNoise = (
      buffer: AudioBuffer | null,
      dur: number,
      filterType: BiquadFilterType,
      fStart: number,
      fEnd: number,
      q: number,
      peak: number,
    ) => {
      if (!buffer) return;
      activeNodes++;
      this.playNoiseBurst(ctx, distFilter, buffer, t, dur, filterType, fStart, fEnd,
        q, peak, 0, { attack: 0.0012, onEnded: releaseBus });
    };

    const spawnTone = (
      type: OscillatorType,
      dur: number,
      fStart: number,
      fEnd: number,
      peak: number,
    ) => {
      activeNodes++;
      this.playTone(ctx, distFilter, type, t, dur, fStart, fEnd, peak, 0.003, 0, releaseBus);
    };

    switch (weaponId) {
      case "usp":
        spawnNoise(this.whiteBuffer, 0.06, "bandpass", 1800 * j, 700, 1.5, 0.28);
        spawnTone("triangle", 0.055, 210 * j, 65, 0.28);
        break;
      case "deagle":
        spawnTone("sine", 0.24, 170 * j, 34, 0.7);
        spawnNoise(this.crackBuffer, 0.1, "bandpass", 1700 * j, 480, 0.85, 0.68);
        spawnNoise(this.pinkBuffer, 0.36 + norm * 0.18, "lowpass", 2200, 220, 0.7, 0.5);
        break;
      case "p90":
        spawnNoise(this.whiteBuffer, 0.05, "bandpass", 2300 * j, 920, 1.3, 0.32);
        spawnTone("triangle", 0.05, 280 * j, 92, 0.24);
        break;
      case "nova":
        spawnTone("sine", 0.3, 140 * j, 28, 0.74);
        spawnNoise(this.pinkBuffer, 0.4 + norm * 0.16, "lowpass", 1800 * j, 160, 0.65, 0.66);
        spawnNoise(this.crackBuffer, 0.12, "bandpass", 1200 * j, 340, 0.7, 0.56);
        break;
      case "m4a4":
        spawnTone("triangle", 0.07, 205 * j, 60, 0.36);
        spawnNoise(this.whiteBuffer, 0.07, "bandpass", 1350 * j, 470, 0.82, 0.51);
        spawnNoise(this.crackBuffer, 0.035, "bandpass", 3150 * j, 1320, 1.5, 0.41);
        break;
      case "ak47":
        spawnTone("sine", 0.19, 132 * j, 34, 0.54);
        spawnNoise(this.pinkBuffer, 0.24 + norm * 0.16, "bandpass", 700 * j, 200, 0.9, 0.56);
        spawnNoise(this.crackBuffer, 0.1, "bandpass", 1550 * j, 500, 0.95, 0.58);
        break;
      case "awp":
        spawnTone("sine", 0.54, 160 * j, 22, 0.86);
        spawnNoise(this.crackBuffer, 0.16, "highpass", 1300 * j, 380, 0.6, 0.78);
        spawnNoise(this.pinkBuffer, 0.65 + norm * 0.3, "lowpass", 2500, 140, 0.55, 0.7);
        break;
      case "knife":
        spawnNoise(this.whiteBuffer, 0.11, "bandpass", 3400 * j, 1000, 2.2, 0.22);
        break;
    }

    if (activeNodes === 0) disconnectBus();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [source, release] of this.activeSources) {
      source.stop();
      release();
    }

    if (this.canyonConvolver) this.canyonConvolver.buffer = null;
    if (this.gunBus) this.gunBus.curve = null;
    if (this.outputCeiling) this.outputCeiling.curve = null;
    for (const node of [
      this.canyonInput, this.canyonConvolver, this.canyonReturn, this.gunBus,
      this.sfxBus, this.compressor, this.sfxGain, this.musicGain,
      this.masterGain, this.outputCeiling,
    ]) {
      node?.disconnect();
    }

    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.sfxBus = null;
    this.musicGain = null;
    this.compressor = null;
    this.gunBus = null;
    this.outputCeiling = null;
    this.canyonInput = null;
    this.canyonConvolver = null;
    this.canyonReturn = null;
    this.whiteBuffer = null;
    this.pinkBuffer = null;
    this.crackBuffer = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => {
        // Ignore close errors.
      });
    }
  }
}
