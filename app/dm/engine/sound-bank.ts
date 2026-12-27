// Real CS:GO WAV sound bank loader & player for Dust II / Assault Deathmatch.
// Fetches curated samples from /audio/weapons/*.wav and /audio/player/*.wav
// with progress callbacks so the loading bar can show real status.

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
  private readonly rawBytes = new Map<string, ArrayBuffer>();
  private loaded = false;
  private decoded = false;
  private loadingPromise: Promise<void> | null = null;
  private disposed = false;

  public async preload(
    onProgress?: (fraction: number, label: string) => void,
  ): Promise<void> {
    if (this.loaded) return;
    if (this.loadingPromise) return this.loadingPromise;

    const entries = Object.entries(SAMPLE_URLS);
    let done = 0;

    this.loadingPromise = (async () => {
      await Promise.all(
        entries.map(async ([key, url]) => {
          try {
            const res = await fetch(url);
            if (res.ok && !this.disposed) {
              const ab = await res.arrayBuffer();
              this.rawBytes.set(key, ab);
            }
          } catch {
            // Silently skip missing optional samples
          } finally {
            done++;
            onProgress?.(done / entries.length, `Loading CS sound effects (${done}/${entries.length})…`);
          }
        }),
      );
      this.loaded = true;
    })();

    return this.loadingPromise;
  }

  public async decodeAll(ctx: AudioContext): Promise<void> {
    if (this.decoded || this.disposed) return;
    this.decoded = true;
    const entries = [...this.rawBytes.entries()];
    this.rawBytes.clear();
    await Promise.all(
      entries.map(async ([key, ab]) => {
        if (this.disposed) return;
        try {
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          if (!this.disposed) this.buffers.set(key, decoded);
        } catch {
          // Fallback to procedural SFX
        }
      }),
    );
  }

  public play(
    ctx: AudioContext | null,
    key: string,
    volume = 0.7,
    rateJitter = 0.03,
    delaySec = 0,
  ): boolean {
    if (!ctx || ctx.state !== "running" || this.disposed) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * rateJitter;

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.001, Math.min(1.5, volume));

    src.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
    src.start(ctx.currentTime + delaySec);
    return true;
  }

  public playWeaponShot(
    ctx: AudioContext | null,
    id: WeaponId,
    volume = 0.75,
  ): boolean {
    if (id === "knife") return this.play(ctx, "knife_slash", volume * 0.75, 0.06);
    const ok = this.play(ctx, id, volume, 0.025);
    if (!ok) return false;
    if (id === "awp") this.play(ctx, "awp_boltback", volume * 0.65, 0.02, 0.34);
    if (id === "nova") this.play(ctx, "nova_pump", volume * 0.6, 0.02, 0.28);
    return true;
  }

  public playDistantWeapon(
    ctx: AudioContext | null,
    id: WeaponId,
    distance: number,
    sfxVolume = 0.75,
  ): boolean {
    if (!ctx || ctx.state !== "running" || this.disposed) return false;
    const distKey = `${id}_dist`;
    const key = this.buffers.has(distKey) ? distKey : id;
    const atten = Math.max(0, 1 - distance / 88);
    if (atten <= 0.04) return false;
    return this.play(ctx, key, sfxVolume * 0.52 * atten * atten, 0.04);
  }

  public playReload(ctx: AudioContext | null, id: WeaponId, volume = 0.6): void {
    const outKey = this.buffers.has(`${id}_out`) ? `${id}_out` : "m4a4_out";
    const inKey = this.buffers.has(`${id}_in`) ? `${id}_in` : "m4a4_in";
    this.play(ctx, outKey, volume, 0.02, 0.05);
    this.play(ctx, inKey, volume, 0.02, 0.78);
  }

  public playDamage(ctx: AudioContext | null, volume = 0.65): boolean {
    const key = Math.random() < 0.5 ? "damage1" : "damage2";
    return this.play(ctx, key, volume, 0.04);
  }

  public playDeath(ctx: AudioContext | null, volume = 0.72): boolean {
    const key = Math.random() < 0.5 ? "death1" : "death2";
    return this.play(ctx, key, volume, 0.04);
  }

  public dispose(): void {
    this.disposed = true;
    this.buffers.clear();
    this.rawBytes.clear();
  }
}
