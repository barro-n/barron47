let audioCtx: AudioContext | null = null;
let sfxVolume = 0.75;
let musicVolume = 0.35;
let musicWanted = false;
let bgmBuffer: AudioBuffer | null = null;
let bgmLoadPromise: Promise<AudioBuffer | null> | null = null;
let bgmSource: AudioBufferSourceNode | null = null;
let bgmGain: GainNode | null = null;
let autoplayUnlockAttached = false;

const BGM_SRC = "/highcard/bgm.mp3";
// Exact 32-bar beat-aligned loop points (skips 95ms leading silence, loops before bar 33 downbeat at 69.99s)
const BGM_LOOP_START = 0.095;
const BGM_LOOP_END = 69.985;

function getBgmGain(ctx: AudioContext): GainNode {
  if (bgmGain && bgmGain.context === ctx) return bgmGain;
  bgmGain = ctx.createGain();
  bgmGain.gain.value = Math.max(0, Math.min(1, musicVolume));
  bgmGain.connect(ctx.destination);
  return bgmGain;
}

function loadBgmBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (bgmBuffer) return Promise.resolve(bgmBuffer);
  if (bgmLoadPromise) return bgmLoadPromise;
  if (typeof fetch === "undefined") return Promise.resolve(null);
  bgmLoadPromise = fetch(BGM_SRC)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
    .then((decoded) => {
      if (decoded) bgmBuffer = decoded;
      return decoded;
    })
    .catch(() => null);
  return bgmLoadPromise;
}

function stopBgmSource() {
  if (bgmSource) {
    try {
      bgmSource.stop();
      bgmSource.disconnect();
    } catch {
      // Already stopped
    }
    bgmSource = null;
  }
}

function detachAutoplayUnlock() {
  if (!autoplayUnlockAttached || typeof window === "undefined") return;
  autoplayUnlockAttached = false;
  window.removeEventListener("pointerdown", handleAutoplayUnlock);
  window.removeEventListener("keydown", handleAutoplayUnlock);
}

function handleAutoplayUnlock() {
  detachAutoplayUnlock();
  syncBgmPlayback();
}

function attachAutoplayUnlock() {
  if (autoplayUnlockAttached || typeof window === "undefined") return;
  autoplayUnlockAttached = true;
  window.addEventListener("pointerdown", handleAutoplayUnlock, { passive: true });
  window.addEventListener("keydown", handleAutoplayUnlock, { passive: true });
}

function syncBgmPlayback() {
  const ctx = getCtx();
  if (!ctx) return;
  const gain = getBgmGain(ctx);
  const targetVol = musicWanted ? Math.max(0, Math.min(1, musicVolume)) : 0;
  gain.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.02);

  if (!musicWanted || musicVolume <= 0.001) {
    detachAutoplayUnlock();
    stopBgmSource();
    return;
  }

  if (ctx.state === "suspended") {
    attachAutoplayUnlock();
    void ctx.resume().then(() => {
      if (ctx.state === "running") {
        detachAutoplayUnlock();
        syncBgmPlayback();
      }
    }).catch(() => {});
    return;
  }

  if (bgmSource) return;

  void loadBgmBuffer(ctx).then((decoded) => {
    if (!decoded || !musicWanted || musicVolume <= 0.001 || bgmSource) return;
    if (ctx.state !== "running") {
      attachAutoplayUnlock();
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.loop = true;
    const loopStart = Math.min(BGM_LOOP_START, Math.max(0, decoded.duration - 1));
    const loopEnd = Math.min(BGM_LOOP_END, decoded.duration);
    if (loopEnd > loopStart + 1) {
      src.loopStart = loopStart;
      src.loopEnd = loopEnd;
    }
    src.connect(getBgmGain(ctx));
    src.start(0, loopStart);
    bgmSource = src;
  });
}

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

export const highcardAudio = {
  setSfxVolume(vol: number) {
    if (!Number.isFinite(vol)) return;
    sfxVolume = Math.max(0, Math.min(1, vol));
  },
  setMusicVolume(vol: number) {
    if (!Number.isFinite(vol)) return;
    musicVolume = Math.max(0, Math.min(1, vol));
    syncBgmPlayback();
  },
  setMusicIntensity(boss: boolean) {
    void boss;
  },
  startMusic() {
    musicWanted = true;
    syncBgmPlayback();
  },
  stopMusic() {
    musicWanted = false;
    syncBgmPlayback();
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
    void mood;
    musicWanted = enabled;
    syncBgmPlayback();
  },
};

export type MusicMood = "menu" | "shop" | "play" | "boss" | "endless";
