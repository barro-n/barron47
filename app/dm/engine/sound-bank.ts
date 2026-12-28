// Real CS:GO WAV sound bank loader & player for Dust II / Assault Deathmatch.
// Fetches curated samples from /audio/weapons/*.wav and /audio/player/*.wav
// with progress callbacks so the loading bar can show real status.

import type { Cs2Audio } from "@/app/cs2/engine/audio";
import type { WeaponId } from "@/app/cs2/engine/types";

const SAMPLE_URLS: Record<string, string> = {
  ak47: "/audio/weapons/ak47.wav",
  ak47_dist: "/audio/weapons/ak47_dist.wav",
  ak47_out: "/audio/weapons/ak47_out.wav",
  ak47_in: "/audio/weapons/ak47_in.wav",
  m4a4: "/audio/weapons/m4a1s.wav",
  m4a4_dist: "/audio/weapons/m4a1s_dist.wav",
  m4a4_out: "/audio/weapons/m4a1s_out.wav",
  m4a4_in: "/audio/weapons/m4a1s_in.wav",
  awp: "/audio/weapons/awp.wav",
  awp_dist: "/audio/weapons/awp_dist.wav",
  awp_boltback: "/audio/weapons/awp_boltback.wav",
  awp_zoom: "/audio/weapons/awp_zoom.wav",
  deagle: "/audio/weapons/deagle.wav",
  deagle_dist: "/audio/weapons/deagle_dist.wav",
  nova: "/audio/weapons/nova.wav",
  nova_dist: "/audio/weapons/nova_dist.wav",
  nova_pump: "/audio/weapons/nova_pump.wav",
  p90: "/audio/weapons/p90.wav",
  p90_dist: "/audio/weapons/p90_dist.wav",
  usp: "/audio/weapons/usp.wav",
  knife_slash: "/audio/weapons/knife_slash.wav",
  knife_hit: "/audio/weapons/knife_hit.wav",
  empty: "/audio/weapons/empty.wav",
  body_kill: "/audio/player/body_kill.wav",
  damage1: "/audio/player/damage1.wav",
  damage2: "/audio/player/damage2.wav",
  death1: "/audio/player/death1.wav",
  death2: "/audio/player/death2.wav",
};

export class CsSoundBank {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly abort = new AbortController();
  private readonly voices = new Map<AudioBufferSourceNode, () => void>();
  private readonly rawBytes = new Map<string, ArrayBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private disposed = false;
  private ctx: AudioContext | null = null;

  constructor(private readonly audio: Cs2Audio) {}

  public async preload(
    onProgress?: (fraction: number, label: string) => void,
  ): Promise<void> {
    if (this.disposed) return;
    if (this.loadingPromise) return this.loadingPromise;

    const entries = Object.entries(SAMPLE_URLS);
    let done = 0;

    this.loadingPromise = (async () => {
      await Promise.all(
        entries.map(async ([key, url]) => {
          try {
            const res = await fetch(url, { signal: this.abort.signal });
            if (res.ok && !this.disposed) {
              const ab = await res.arrayBuffer();
              if (this.ctx) void this.decode(key, ab, this.ctx);
              else if (!this.disposed) this.rawBytes.set(key, ab);
            }
          } catch {
            // Silently skip missing optional samples
          } finally {
            done++;
            if (!this.disposed) onProgress?.(done / entries.length, `Loading CS sound effects (${done}/${entries.length})…`);
          }
        }),
      );
    })();

    return this.loadingPromise;
  }

  public useContext(ctx: AudioContext | null): void {
    if (!ctx || this.disposed || this.ctx === ctx) return;
    this.ctx = ctx;
    for (const [key, bytes] of this.rawBytes) void this.decode(key, bytes, ctx);
    this.rawBytes.clear();
  }

  private async decode(key: string, bytes: ArrayBuffer, ctx: AudioContext): Promise<void> {
    if (this.disposed) return;
    try {
      const decoded = await ctx.decodeAudioData(bytes);
      if (!this.disposed) this.buffers.set(key, decoded);
    } catch {
      // Use the procedural sound if a sample cannot decode.
    }
  }

  private play(key: string, volume: number, rateJitter: number, delaySec = 0, pan = 0, occluded = false): boolean {
    const ctx = this.ctx;
    const bus = this.audio.getSfxDestination();
    const buffer = this.buffers.get(key);
    if (!ctx || ctx.state !== "running" || !bus || this.disposed || !buffer) return false;
    if (this.voices.size >= 32) return true;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * rateJitter;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain);

    const stereo = pan ? ctx.createStereoPanner() : null;
    if (stereo) {
      stereo.pan.value = pan;
      gain.connect(stereo);
    }
    const output = stereo ?? gain;
    const filter = occluded ? ctx.createBiquadFilter() : null;
    if (filter) {
      filter.type = "lowpass";
      filter.frequency.value = 960;
      output.connect(filter);
      filter.connect(bus);
    } else {
      output.connect(bus);
    }

    const release = () => {
      source.onended = null;
      source.disconnect();
      gain.disconnect();
      stereo?.disconnect();
      filter?.disconnect();
      this.voices.delete(source);
    };
    this.voices.set(source, release);
    source.onended = release;
    source.start(ctx.currentTime + delaySec);
    return true;
  }

  public playWeaponShot(id: WeaponId, volume = 0.75): boolean {
    if (id === "knife") return this.play("knife_slash", volume * 0.75, 0.06);
    if (!this.play(id, volume, 0.025)) return false;
    if (id === "awp") this.play("awp_boltback", volume * 0.65, 0.02, 0.34);
    if (id === "nova") this.play("nova_pump", volume * 0.6, 0.02, 0.28);
    return true;
  }

  public playDistantWeapon(id: WeaponId, distance: number, pan: number, occluded: boolean): boolean {
    if (distance > 84) return true;
    const distKey = `${id}_dist`;
    const key = this.buffers.has(distKey) ? distKey : id;
    const attenuation = 1 - distance / 88;
    return this.play(key, 0.52 * attenuation ** 2 * (occluded ? 0.45 : 1), 0.04, 0, pan, occluded);
  }

  public playReload(id: WeaponId, stage: "out" | "in"): boolean {
    const key = `${id}_${stage}`;
    return this.play(this.buffers.has(key) ? key : `m4a4_${stage}`, 0.65, 0.02);
  }

  public playDamage(): boolean {
    return this.play(Math.random() < 0.5 ? "damage1" : "damage2", 0.56, 0.04);
  }

  public playDeath(): boolean {
    return this.play(Math.random() < 0.5 ? "death1" : "death2", 0.75, 0.04);
  }

  public stop(): void {
    for (const [source, release] of Array.from(this.voices)) {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped sources.
      }
      release();
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.stop();
    this.ctx = null;
    this.buffers.clear();
    this.rawBytes.clear();
  }
}
