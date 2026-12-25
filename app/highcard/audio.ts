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
    sfxVolume = Math.max(0, Math.min(1, vol));
  },
  setMusicVolume(vol: number) {
    musicVolume = Math.max(0, Math.min(1, vol));
    if (musicVolume <= 0.001) {
      this.stopMusic();
    } else if (musicTimer === null && typeof window !== "undefined") {
      this.startMusic();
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
};
