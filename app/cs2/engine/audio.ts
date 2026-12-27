import type { WeaponId, ZombieArchetype } from "./types";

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
  private slapbackInput: GainNode | null = null;
  private slapbackDelay: DelayNode | null = null;
  private slapbackFilter: BiquadFilterNode | null = null;
  private slapbackFeedback: GainNode | null = null;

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
    master.connect(ctx.destination);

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

    // Subtle desert slapback echo (Dust II outdoor canyon reflection)
    const slapIn = ctx.createGain();
    slapIn.gain.value = 1.0;
    const slapDelay = ctx.createDelay(0.5);
    slapDelay.delayTime.value = 0.128;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = "bandpass";
    slapFilter.frequency.value = 980;
    slapFilter.Q.value = 0.65;
    const slapFb = ctx.createGain();
    slapFb.gain.value = 0.28;
    const slapOut = ctx.createGain();
    slapOut.gain.value = 0.34;

    slapIn.connect(slapDelay);
    slapDelay.connect(slapFilter);
    slapFilter.connect(slapFb);
    slapFb.connect(slapDelay);
    slapFilter.connect(slapOut);
    slapOut.connect(sfxBus);

    const musicGain = ctx.createGain();
    musicGain.gain.value = this.musicVolume;
    musicGain.connect(master);

    this.masterGain = master;
    this.sfxGain = sfxGain;
    this.compressor = compressor;
    this.sfxBus = sfxBus;
    this.musicGain = musicGain;
    this.slapbackInput = slapIn;
    this.slapbackDelay = slapDelay;
    this.slapbackFilter = slapFilter;
    this.slapbackFeedback = slapFb;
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
      const env = Math.exp((-i / crackLen) * 11);
      cData[i] = (Math.random() * 2 - 1) * env;
    }
    this.crackBuffer = crack;
  }

  getContext(): AudioContext | null {
    return this.disposed ? null : this.ctx;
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

  private connectSlapback(node: AudioNode, amount: number): GainNode | null {
    if (!this.ctx || !this.slapbackInput || amount <= 0) return null;
    const send = this.ctx.createGain();
    send.gain.value = amount;
    node.connect(send);
    send.connect(this.slapbackInput);
    return send;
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
    slapAmount = 0,
  ): void {
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const offset = Math.random() * Math.max(0, buffer.duration - duration - 0.02);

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
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.004, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    const slapSend = slapAmount > 0 ? this.connectSlapback(gain, slapAmount) : null;
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      slapSend?.disconnect();
    };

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
    slapAmount = 0,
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
    const slapSend = slapAmount > 0 ? this.connectSlapback(gain, slapAmount) : null;
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      slapSend?.disconnect();
    };

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /**
   * Layered procedural gunshot or knife slash.
   * Optional papTier > 0 adds subtle energized Pack-a-Punch harmonic punch.
   */
  playShot(weaponId: WeaponId, papTier = 0): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, bus } = r;
    const t = ctx.currentTime;
    const jitter = randRange(0.95, 1.05);

    switch (weaponId) {
      case "usp": {
        // Crisp muted pff-thip suppressed pistol
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.065, "bandpass", 1900 * jitter, 750, 1.8, 0.28, 0.06);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.045, "lowpass", 1100, 320, 0.8, 0.22, 0);
        this.playTone(ctx, bus, "triangle", t, 0.065, 220 * jitter, 68, 0.34, 0.002, 0);
        this.playTone(ctx, bus, "square", t + 0.012, 0.022, 1600 * jitter, 900, 0.04, 0.001, 0);
        break;
      }

      case "deagle": {
        // Massive booming hand-cannon crack + low punch
        this.playTone(ctx, bus, "sine", t, 0.26, 175 * jitter, 34, 0.72, 0.002, 0.25);
        this.playTone(ctx, bus, "sawtooth", t, 0.12, 140 * jitter, 42, 0.28, 0.002, 0.2);
        this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.11, "bandpass", 1800 * jitter, 520, 0.85, 0.75, 0.55);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.34, "lowpass", 2400, 260, 0.7, 0.52, 0.45);
        this.playTone(ctx, bus, "triangle", t + 0.01, 0.07, 2900 * jitter, 1400, 0.08, 0.001, 0.15);
        break;
      }

      case "p90": {
        // Snappy high-rate plastic-metallic rattle
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.055, "bandpass", 2400 * jitter, 980, 1.4, 0.34, 0.14);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.07, "lowpass", 1800, 420, 1.0, 0.26, 0.08);
        this.playTone(ctx, bus, "triangle", t, 0.055, 290 * jitter, 95, 0.30, 0.0015, 0);
        this.playTone(ctx, bus, "square", t + 0.008, 0.018, 2200 * jitter, 1100, 0.05, 0.001, 0);
        break;
      }

      case "nova": {
        // Thunderous wide shotgun boom + pump rack tail
        this.playTone(ctx, bus, "sine", t, 0.32, 145 * jitter, 28, 0.78, 0.002, 0.3);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.38, "lowpass", 1900 * jitter, 180, 0.65, 0.72, 0.52);
        this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.14, "bandpass", 1250 * jitter, 380, 0.7, 0.68, 0.42);
        // Pump rack tail (*chck-clack*)
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.27, 0.055, "bandpass", 1700, 900, 2.5, 0.16, 0);
        this.playTone(ctx, bus, "square", t + 0.28, 0.025, 520, 280, 0.07, 0.001, 0);
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.38, 0.05, "bandpass", 1200, 680, 2.2, 0.19, 0);
        this.playTone(ctx, bus, "triangle", t + 0.385, 0.03, 390, 190, 0.11, 0.001, 0);
        break;
      }

      case "m4a4": {
        // Tight tactical rifle bark
        this.playTone(ctx, bus, "triangle", t, 0.11, 210 * jitter, 58, 0.46, 0.0015, 0.15);
        this.playTone(ctx, bus, "sine", t, 0.14, 155 * jitter, 42, 0.38, 0.002, 0);
        this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.085, "bandpass", 2100 * jitter, 760, 1.0, 0.56, 0.35);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.16, "lowpass", 2600, 380, 0.8, 0.34, 0.26);
        break;
      }

      case "ak47": {
        // Iconic heavy woody thud-crack
        this.playTone(ctx, bus, "sawtooth", t, 0.16, 155 * jitter, 40, 0.36, 0.002, 0.18);
        this.playTone(ctx, bus, "sine", t, 0.20, 130 * jitter, 34, 0.56, 0.002, 0.14);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.22, "bandpass", 720 * jitter, 220, 0.9, 0.58, 0.35);
        this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.10, "bandpass", 1600 * jitter, 540, 0.95, 0.62, 0.42);
        this.playTone(ctx, bus, "triangle", t + 0.02, 0.035, 340 * jitter, 140, 0.14, 0.001, 0);
        break;
      }

      case "awp": {
        // Colossal echoing sniper cannon + bolt cycle tail
        this.playTone(ctx, bus, "sine", t, 0.52, 165 * jitter, 22, 0.88, 0.002, 0.48);
        this.playTone(ctx, bus, "sawtooth", t, 0.28, 120 * jitter, 28, 0.34, 0.002, 0.35);
        this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.18, "highpass", 1400 * jitter, 420, 0.6, 0.82, 0.72);
        this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.62, "lowpass", 2800, 160, 0.55, 0.70, 0.68);
        // Delayed metallic bolt cycle (*kchk-shnk-clack*)
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.42, 0.055, "bandpass", 2400, 1400, 3.0, 0.14, 0);
        this.playTone(ctx, bus, "square", t + 0.44, 0.03, 980, 620, 0.05, 0.001, 0);
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t + 0.58, 0.07, "bandpass", 1900, 900, 2.2, 0.16, 0);
        this.playTone(ctx, bus, "triangle", t + 0.66, 0.045, 420, 210, 0.10, 0.001, 0);
        break;
      }

      case "knife": {
        // Sharp metallic shing slash
        this.playNoiseBurst(ctx, bus, this.whiteBuffer, t, 0.14, "bandpass", 3600 * jitter, 1100, 2.4, 0.26, 0.08);
        this.playTone(ctx, bus, "sine", t, 0.18, 2400 * jitter, 4100 * jitter, 0.05, 0.008, 0.08);
        this.playTone(ctx, bus, "triangle", t + 0.01, 0.14, 3250 * jitter, 2800 * jitter, 0.04, 0.005, 0.05);
        break;
      }
    }

    // Subtle Pack-a-Punch futuristic metallic zing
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
      // Iconic crunchy metallic helmet dink
      this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.04, "bandpass", 3200, 1400, 1.6, 0.34);
      this.playTone(ctx, bus, "sine", t, 0.14, 1880, 1620, 0.24, 0.001);
      this.playTone(ctx, bus, "triangle", t, 0.16, 2740, 2410, 0.17, 0.001);
      this.playTone(ctx, bus, "square", t, 0.045, 920, 460, 0.11, 0.001);
    } else {
      // Crisp tactical hitmarker tick
      this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.024, "bandpass", 2600, 1600, 2.0, 0.18);
      this.playTone(ctx, bus, "triangle", t, 0.032, 1100, 560, 0.14, 0.001);
    }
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

    osc.start(t);
    osc.stop(t + dur + 0.03);
    osc.onended = () => {
      this.activeGroans = Math.max(0, this.activeGroans - 1);
    };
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

    this.playTone(ctx, bus, "sine", t, 0.72, 118, 22, 0.85, 0.004, 0.35);
    this.playNoiseBurst(ctx, bus, this.pinkBuffer, t, 0.85, "lowpass", 1450, 110, 0.7, 0.78, 0.55);
    this.playNoiseBurst(ctx, bus, this.crackBuffer, t, 0.22, "bandpass", 920, 260, 0.8, 0.62, 0.4);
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
      this.connectSlapback(gain, 0.32);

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
  playDistanceShot(weaponId: WeaponId, distance: number): void {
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
    const atten = inv * inv * baseGain;
    if (atten <= 0.01) return;

    const cutoff = 460 + Math.pow(inv, 1.8) * 6200;
    const slapAmount = 0.12 + norm * 0.55;

    // Dedicated distance filter & gain chain, disconnected once every layer ends
    const distFilter = ctx.createBiquadFilter();
    distFilter.type = "lowpass";
    distFilter.frequency.setValueAtTime(cutoff, t);
    distFilter.Q.value = 0.7;

    const distGain = ctx.createGain();
    distGain.gain.setValueAtTime(atten, t);

    distFilter.connect(distGain);
    distGain.connect(bus);
    const slapSend = this.connectSlapback(distGain, slapAmount);

    let activeNodes = 0;
    const releaseBus = () => {
      activeNodes--;
      if (activeNodes <= 0) {
        distFilter.disconnect();
        distGain.disconnect();
        slapSend?.disconnect();
      }
    };

    const spawnNoise = (
      buffer: AudioBuffer | null,
      offsetDelay: number,
      dur: number,
      fType: BiquadFilterType,
      fStart: number,
      fEnd: number,
      q: number,
      peak: number,
    ) => {
      if (!buffer) return;
      activeNodes++;
      const start = t + offsetDelay;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const offset = Math.random() * Math.max(0, buffer.duration - dur - 0.02);

      const f = ctx.createBiquadFilter();
      f.type = fType;
      f.Q.value = q;
      f.frequency.setValueAtTime(Math.max(40, fStart), start);
      if (fEnd !== fStart) {
        f.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), start + dur);
      }

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + Math.min(0.005, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      src.connect(f);
      f.connect(g);
      g.connect(distFilter);
      src.onended = () => {
        src.disconnect();
        f.disconnect();
        g.disconnect();
        releaseBus();
      };
      src.start(start, offset, dur + 0.02);
      src.stop(start + dur + 0.03);
    };

    const spawnTone = (
      type: OscillatorType,
      offsetDelay: number,
      dur: number,
      fStart: number,
      fEnd: number,
      peak: number,
    ) => {
      activeNodes++;
      const start = t + offsetDelay;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, fStart), start);
      if (fEnd !== fStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), start + dur);
      }

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(g);
      g.connect(distFilter);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
        releaseBus();
      };
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    switch (weaponId) {
      case "usp":
        spawnNoise(this.whiteBuffer, 0, 0.06, "bandpass", 1800 * j, 700, 1.5, 0.28);
        spawnTone("triangle", 0, 0.055, 210 * j, 65, 0.28);
        break;
      case "deagle":
        spawnTone("sine", 0, 0.24, 170 * j, 34, 0.7);
        spawnNoise(this.crackBuffer, 0, 0.1, "bandpass", 1700 * j, 480, 0.85, 0.68);
        spawnNoise(this.pinkBuffer, 0, 0.36 + norm * 0.18, "lowpass", 2200, 220, 0.7, 0.5);
        break;
      case "p90":
        spawnNoise(this.whiteBuffer, 0, 0.05, "bandpass", 2300 * j, 920, 1.3, 0.32);
        spawnTone("triangle", 0, 0.05, 280 * j, 92, 0.24);
        break;
      case "nova":
        spawnTone("sine", 0, 0.3, 140 * j, 28, 0.74);
        spawnNoise(this.pinkBuffer, 0, 0.4 + norm * 0.16, "lowpass", 1800 * j, 160, 0.65, 0.66);
        spawnNoise(this.crackBuffer, 0, 0.12, "bandpass", 1200 * j, 340, 0.7, 0.56);
        break;
      case "m4a4":
        spawnTone("triangle", 0, 0.11, 205 * j, 56, 0.42);
        spawnNoise(this.crackBuffer, 0, 0.08, "bandpass", 2050 * j, 720, 1.0, 0.54);
        spawnNoise(this.pinkBuffer, 0, 0.18 + norm * 0.14, "lowpass", 2400, 320, 0.8, 0.36);
        break;
      case "ak47":
        spawnTone("sine", 0, 0.19, 132 * j, 34, 0.54);
        spawnNoise(this.pinkBuffer, 0, 0.24 + norm * 0.16, "bandpass", 700 * j, 200, 0.9, 0.56);
        spawnNoise(this.crackBuffer, 0, 0.1, "bandpass", 1550 * j, 500, 0.95, 0.58);
        break;
      case "awp":
        spawnTone("sine", 0, 0.54, 160 * j, 22, 0.86);
        spawnNoise(this.crackBuffer, 0, 0.16, "highpass", 1300 * j, 380, 0.6, 0.78);
        spawnNoise(this.pinkBuffer, 0, 0.65 + norm * 0.3, "lowpass", 2500, 140, 0.55, 0.7);
        break;
      case "knife":
        spawnNoise(this.whiteBuffer, 0, 0.11, "bandpass", 3400 * j, 1000, 2.2, 0.22);
        break;
    }

    if (activeNodes === 0) {
      distFilter.disconnect();
      distGain.disconnect();
      slapSend?.disconnect();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.sfxBus = null;
    this.musicGain = null;
    this.compressor = null;
    this.slapbackInput = null;
    this.slapbackDelay = null;
    this.slapbackFilter = null;
    this.slapbackFeedback = null;
    this.whiteBuffer = null;
    this.pinkBuffer = null;
    this.crackBuffer = null;
    if (ctx) {
      void ctx.close().catch(() => {
        // Ignore close errors.
      });
    }
  }
}
