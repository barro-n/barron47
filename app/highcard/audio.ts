let audioCtx: AudioContext | null = null;
let musicBus: GainNode | null = null;
let sfxVolume = 0.75;
let musicVolume = 0.35;
let musicTimer: number | null = null;
let musicStep = 0;
let musicBossMode = false;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/** Shared smoothed + gently compressed bus for music so overlapping chords never clip or crackle. */
function getMusicBus(ctx: AudioContext): GainNode {
  if (musicBus && musicBus.context === ctx) return musicBus;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2200;
  lp.Q.value = 0.5;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 18;
  comp.ratio.value = 4;
  comp.attack.value = 0.02;
  comp.release.value = 0.25;

  const master = ctx.createGain();
  master.gain.value = 0.85;

  master.connect(lp);
  lp.connect(comp);
  comp.connect(ctx.destination);
  musicBus = master;
  return master;
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = "triangle",
  gainPeak = 0.08,
  endFreq?: number,
) {
  if (sfxVolume <= 0.001) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const peak = Math.max(0.0002, gainPeak * sfxVolume);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  gain.gain.linearRampToValueAtTime(0, now + duration + 0.015);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.025);
}

let lastHoverAt = 0;

function playNoise(
  duration: number,
  cutoff = 1800,
  gainPeak = 0.04,
  filterType: BiquadFilterType = "bandpass",
) {
  if (sfxVolume <= 0.001) return;
  const ctx = getCtx();
  if (!ctx) return;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const now = ctx.currentTime;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(cutoff, now);
  filter.Q.value = 1.1;
  const gain = ctx.createGain();
  const peak = Math.max(0.0002, gainPeak * sfxVolume);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak, now + Math.min(0.012, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(now);
  source.stop(now + duration + 0.02);
}

// Late-night casino lounge progression (Dm9 -> G13 -> Cmaj9 -> A7alt)
const LOUNGE_CHORDS: readonly number[][] = [
  [146.83, 220.0, 261.63, 329.63, 440.0],
  [196.0, 246.94, 329.63, 392.0, 493.88],
  [130.81, 196.0, 246.94, 293.66, 392.0],
  [110.0, 164.81, 207.65, 261.63, 329.63],
];

const BASS_ROOTS: readonly number[] = [73.42, 98.0, 65.41, 55.0];

function playMusicBar() {
  if (musicVolume <= 0.001) return;
  const ctx = getCtx();
  if (!ctx || ctx.state !== "running") return;

  const bus = getMusicBus(ctx);
  const idx = musicStep % LOUNGE_CHORDS.length;
  const chord = LOUNGE_CHORDS[idx];
  const bass = BASS_ROOTS[idx];
  musicStep += 1;

  const now = ctx.currentTime + 0.02;
  const barLen = musicBossMode ? 2.0 : 2.5;
  const cutoff = musicBossMode ? 920 : 640;

  // Warm pad chord layer with smooth attack and zero-crossing release
  chord.slice(0, 4).forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = i === 0 ? "triangle" : "sine";
    osc.frequency.setValueAtTime(freq, now);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, now);
    const peak = (i === 0 ? 0.045 : 0.024) * musicVolume;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.35);
    gain.gain.linearRampToValueAtTime(peak * 0.6, now + barLen * 0.55);
    gain.gain.linearRampToValueAtTime(0, now + barLen);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    osc.start(now);
    osc.stop(now + barLen + 0.04);
  });

  // Smooth bass pulse (beats 1 & 3)
  [0, barLen * 0.5].forEach((offset, beat) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(beat === 0 ? bass : bass * 1.122, now + offset);
    const peak = 0.062 * musicVolume;
    gain.gain.setValueAtTime(0, now + offset);
    gain.gain.linearRampToValueAtTime(peak, now + offset + 0.08);
    gain.gain.linearRampToValueAtTime(0, now + offset + barLen * 0.44);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(now + offset);
    osc.stop(now + offset + barLen * 0.48);
  });

  // Soft bell-like sparkle note (sine only, smooth envelope)
  const arpFreq = chord[3 + (musicStep % 2)];
  const arpAt = now + barLen * 0.62;
  const arp = ctx.createOscillator();
  const arpGain = ctx.createGain();
  arp.type = "sine";
  arp.frequency.setValueAtTime(arpFreq * 2, arpAt);
  arpGain.gain.setValueAtTime(0, arpAt);
  arpGain.gain.linearRampToValueAtTime(0.016 * musicVolume, arpAt + 0.04);
  arpGain.gain.linearRampToValueAtTime(0, arpAt + 0.52);
  arp.connect(arpGain);
  arpGain.connect(bus);
  arp.start(arpAt);
  arp.stop(arpAt + 0.56);
}

export const highcardAudio = {
  setSfxVolume(vol: number) {
    if (!Number.isFinite(vol)) return;
    sfxVolume = Math.max(0, Math.min(1, vol));
  },
  setMusicVolume(vol: number) {
    if (!Number.isFinite(vol)) return;
    musicVolume = Math.max(0, Math.min(1, vol));
    if (musicVolume <= 0.001) {
      this.stopMusic();
    }
  },
  setMusicIntensity(boss: boolean) {
    if (musicBossMode === boss) return;
    musicBossMode = boss;
    if (musicTimer !== null) {
      this.stopMusic();
      this.startMusic();
    }
  },
  startMusic() {
    if (typeof window === "undefined" || musicTimer !== null || musicVolume <= 0.001) return;
    playMusicBar();
    musicTimer = window.setInterval(playMusicBar, musicBossMode ? 1950 : 2450);
  },
  stopMusic() {
    if (musicTimer !== null && typeof window !== "undefined") {
      window.clearInterval(musicTimer);
      musicTimer = null;
    }
  },
  select(up: boolean) {
    playTone(up ? 520 : 390, 0.055, "triangle", 0.06, up ? 640 : 320);
  },
  play() {
    playTone(220, 0.08, "square", 0.05, 140);
    playTone(330, 0.05, "triangle", 0.04, 240);
  },
  discard() {
    playTone(300, 0.09, "sawtooth", 0.035, 110);
  },
  chip(comboStep: number) {
    const pitch = 320 * Math.pow(1.06, Math.min(18, comboStep));
    playTone(pitch, 0.075, "triangle", 0.075, pitch * 1.05);
  },
  mult(comboStep: number) {
    const pitch = 440 * Math.pow(1.07, Math.min(18, comboStep));
    playTone(pitch, 0.11, "sawtooth", 0.05, pitch * 1.12);
  },
  xMult(comboStep: number) {
    const pitch = 520 * Math.pow(1.08, Math.min(18, comboStep));
    playTone(pitch, 0.16, "sawtooth", 0.065, pitch * 1.25);
    playTone(pitch * 1.5, 0.14, "triangle", 0.045, pitch * 1.6);
  },
  bigHit() {
    playTone(440, 0.18, "triangle", 0.08);
    setTimeout(() => playTone(554.37, 0.18, "triangle", 0.075), 55);
    setTimeout(() => playTone(659.25, 0.24, "triangle", 0.08), 110);
  },
  retrigger() {
    playTone(680, 0.09, "square", 0.045, 920);
  },
  shatter() {
    playTone(1400, 0.12, "sawtooth", 0.07, 260);
    playTone(980, 0.16, "square", 0.04, 180);
  },
  cashout() {
    playTone(523.25, 0.1, "triangle", 0.07);
    setTimeout(() => playTone(659.25, 0.1, "triangle", 0.07), 75);
    setTimeout(() => playTone(783.99, 0.18, "triangle", 0.08), 150);
  },
  roundClear() {
    playTone(392, 0.12, "triangle", 0.07);
    setTimeout(() => playTone(523.25, 0.12, "triangle", 0.075), 90);
    setTimeout(() => playTone(659.25, 0.12, "triangle", 0.08), 180);
    setTimeout(() => playTone(783.99, 0.28, "triangle", 0.085), 270);
  },
  error() {
    playTone(165, 0.12, "sawtooth", 0.05, 110);
  },
  hover() {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastHoverAt < 65) return;
    lastHoverAt = now;
    playTone(620, 0.028, "sine", 0.022, 740);
  },
  uiClick() {
    playTone(510, 0.035, "triangle", 0.032, 430);
  },
  sort() {
    playNoise(0.08, 2100, 0.035);
    [0, 35, 70].forEach((delay, i) => {
      setTimeout(() => playTone(360 + i * 75, 0.04, "triangle", 0.03), delay);
    });
  },
  reorder() {
    playNoise(0.05, 1400, 0.028);
    playTone(280, 0.045, "triangle", 0.035, 360);
  },
  buy() {
    playTone(880, 0.06, "triangle", 0.055);
    setTimeout(() => playTone(1318.5, 0.14, "sine", 0.065), 55);
  },
  sell() {
    playTone(659.25, 0.07, "triangle", 0.05);
    setTimeout(() => playTone(523.25, 0.09, "triangle", 0.045), 60);
  },
  reroll() {
    playNoise(0.11, 2400, 0.04);
    setTimeout(() => playNoise(0.09, 1700, 0.035), 75);
  },
  packTear() {
    playNoise(0.16, 2800, 0.055, "highpass");
    setTimeout(() => playTone(587.33, 0.12, "triangle", 0.055, 880), 95);
    setTimeout(() => playTone(880, 0.18, "sine", 0.05, 1174.66), 150);
  },
  tarot() {
    [329.63, 440, 554.37, 659.25].forEach((freq, i) => {
      setTimeout(() => playTone(freq, 0.18, "sine", 0.042, freq * 1.03), i * 50);
    });
  },
  planet() {
    [392, 493.88, 587.33, 783.99, 987.77].forEach((freq, i) => {
      setTimeout(() => playTone(freq, 0.16, "triangle", 0.045, freq * 1.02), i * 48);
    });
  },
  voucher() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      setTimeout(() => playTone(freq, 0.2, "triangle", 0.06), i * 65);
    });
  },
  setMusic(enabled: boolean, mood: MusicMood) {
    updateMusicLoop(enabled, mood);
  },
};

export type MusicMood = "menu" | "shop" | "play" | "boss" | "endless";

const MOOD_PATTERNS: Record<MusicMood, { stepMs: number; notes: readonly number[]; bass: readonly number[]; wave: OscillatorType }> = {
  menu: { stepMs: 420, notes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0], bass: [130.81, 0, 146.83, 0], wave: "sine" },
  shop: { stepMs: 360, notes: [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 329.63, 392.0], bass: [146.83, 0, 164.81, 0], wave: "triangle" },
  play: { stepMs: 310, notes: [261.63, 311.13, 392.0, 466.16, 392.0, 311.13, 293.66, 349.23], bass: [130.81, 130.81, 155.56, 146.83], wave: "triangle" },
  boss: { stepMs: 240, notes: [220.0, 261.63, 311.13, 329.63, 261.63, 220.0, 196.0, 246.94], bass: [110.0, 110.0, 98.0, 103.83], wave: "sawtooth" },
  endless: { stepMs: 220, notes: [329.63, 392.0, 493.88, 587.33, 659.25, 587.33, 493.88, 392.0], bass: [164.81, 196.0, 146.83, 185.0], wave: "triangle" },
};

let musicActive = false;
let currentMood: MusicMood = "menu";

function stopMusicLoop() {
  if (musicTimer !== null) {
    window.clearInterval(musicTimer);
    musicTimer = null;
  }
  musicActive = false;
}

function tickMusic() {
  if (!musicActive) return;
  const ctx = getCtx();
  if (!ctx || ctx.state === "suspended") return;
  const pat = MOOD_PATTERNS[currentMood];
  const note = pat.notes[musicStep % pat.notes.length];
  const bass = pat.bass[musicStep % pat.bass.length];
  const gainScale = currentMood === "boss" ? 0.014 : 0.018;
  if (note > 0) playTone(note, pat.stepMs / 1100, pat.wave, gainScale);
  if (bass > 0 && musicStep % 2 === 0) playTone(bass, pat.stepMs / 750, "sine", 0.024);
  musicStep += 1;
}

function updateMusicLoop(enabled: boolean, mood: MusicMood) {
  if (typeof window === "undefined") return;
  if (!enabled) {
    stopMusicLoop();
    return;
  }
  if (musicActive && currentMood === mood) return;
  stopMusicLoop();
  currentMood = mood;
  musicActive = true;
  musicStep = 0;
  const pat = MOOD_PATTERNS[mood];
  musicTimer = window.setInterval(tickMusic, pat.stepMs);
}
