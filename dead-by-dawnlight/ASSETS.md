# Dead by Dawnlight — Art Direction, Audio, Animation & Asset Checklist

> **Document Version:** 1.0  
> **Style:** Stylized Gothic Dusk & Brass-Lantern (High Readability, Low Poly Budget)  
> **Target:** Smooth `60 FPS` on mid-tier desktop & `30–60 FPS` on lower-end mobile devices.

---

## 1. Art Direction

### 1.1 Visual Pillars
- **Stylized Proportions:** Slightly heroic/elongated silhouettes. Hunters stand `8.0–8.6` studs tall with exaggerated weapon silhouettes and distinct glowing focal points (chest lantern, gaff lantern, porcelain mask). Survivors stand `5.6` studs tall with clear shoulder/back accessories (Suncore pack snaps clearly to back).
- **Material & Texture Discipline:** Use Roblox PBR-lite `MaterialVariant` / built-in Materials (`Slate`, `Cobblestone`, `WoodPlanks`, `WroughtIron`/Metal, `Glass`, `Fabric`, `Ground`) with clean, low-noise color palettes. Avoid noisy photo-real textures that turn muddy on mobile compression.
- **Lighting & Horror Without Pitch Black:**
  - `Lighting.Technology = Enum.Technology.Future` (fallback graceful degradation on Low graphics via `ShadowMap` aesthetic readability).
  - Controlled `Atmosphere` fog + `ColorCorrectionEffect` (slight cool shadows, warm amber highlights, `Saturation = -0.15`, `Contrast = +0.10`).
  - Every key landmark carries an intentional **warm brass light pool** guiding sightlines across the dark indigo arena.
  - **Dynamic Dusk Progression:** Completing Solar Relays shifts ambient subtly from deep eclipse indigo toward hopeful pale pre-dawn gold near the opened Dawn Gates.
- **Environmental Storytelling:** Fallen lanterns, cracked stained glass, salt-stained dock ropes, faded chalk solstice rings, overgrown benches—conveying history without cluttering chase paths.

### 1.2 VFX Language
- **Solar Relay:** Dormant = dim blue-grey brass; Calibrating = amber sparking arcs; Complete = tall vertical beam of warm golden dawnlight + steady spinning lens.
- **Suncore Battery:** Pulsing handheld amber orb-canister with gentle rising motes.
- **Fade Trails (Hunter-Only Local Render):** Soft amber ember wisps floating `0.5` studs off floor for `7.0s`, rendered locally via pooled client attachments (zero server network spam!).
- **Damage Feedback:** Crisp amber-crimson slash arc, brief micro-screen shake (`0.12s`), subtle hit-stop feel (`0.04s` weapon pause visually on Hunter view).
- **Ability Telegraphs:** Every Hunter power displays an unmistakable `≥ 0.35s` visual+audio charge glow before hit frames.

---

## 2. Animation Plan & Priorities

| Animation | Role | Priority | Loop | Interruption / Blending | Markers Used |
|---|---|---|---|---|---|
| `Idle` | Both | `Idle` | Yes | Blend `0.2s` | — |
| `Walk` / `Sprint` | Both | `Movement` | Yes | Blend `0.15s` | `Footstep` (triggers audio!) |
| `CrouchIdle` / `CrouchWalk` | Survivor | `Movement` | Yes | Blend `0.18s` | `FootstepSoft` |
| `InjuredWalk` / `InjuredRun` | Survivor | `Movement` | Yes | Override healthy locomotion | `Footstep`, `Whimper` |
| `DownedCrawl` | Survivor | `Action` | Yes | Locked until healed/picked up | — |
| `VaultFast/Med/Slow` | Survivor | `Action2` | No | Uninterruptible except stun/hit | `VaultPeak`, `VaultEnd` |
| `DropBarricade` | Survivor | `Action2` | No | Brief lock `0.35s` | `DropImpact` |
| `Calibrate` / `Heal` | Survivor | `Action` | Yes | Cancel immediately on move/hit | — |
| `Rescue` / `LockerInOut` | Survivor | `Action2` | No | Interruptible by Hunter hit | `RescueComplete` |
| `TakeHit` | Survivor | `Action3` | No | Brief upper-body recoil `0.3s` | — |
| `AttackSwing` / `Lunge` | Hunter | `Action2` | No | Commits until end | `HitActiveStart`, `HitActiveEnd` |
| `WeaponWipe` / `MissRecover` | Hunter | `Action2` | No | Slows walk, blocks attack | — |
| `BreakBarricade` / `KickRelay` | Hunter | `Action2` | No | Stun cancels | `BreakImpact`, `KickImpact` |
| `Pickup` / `CarryWalk` / `CagePlace` | Hunter | `Action2` | Mixed | Flare stun cancels Pickup/Carry | `PickupAttach`, `CageLock` |
| `PowerCharge` / `PowerRelease` | Hunter | `Action3` | Mixed | Unique per Hunter | `PowerFire` |
| `StunRecoil` | Hunter | `Action4` | No | Highest priority; cancels actions | — |
| `CapturedIdle` / `Eclipsed` | Survivor | `Action4` | Mixed | Locked to Cage anchor | — |

**Replication Rule:** Movement animations replicate via Roblox `Animator` on the character; ability/combat animations are triggered cleanly from server-validated state attributes or targeted `RemoteEvent` cues so all clients see synchronized telegraphs.

---

## 3. Audio System Design
Built natively using `SoundService` groups (`Master`, `Music`, `SFX`, `Ambience`, `Heartbeat`, `UI`) with 3D `RollOffMode = InverseTapered`.

| Audio Layer | Purpose | Technical Implementation |
|---|---|---|
| **Hunter Presence Heartbeat** | Communicates exact proximity & tension | Client-only 2D looped beat; volume & BPM (`65 → 145` BPM) smoothly lerped by distance / Presence Radius (`0` at edge → `1.0` inside `18` studs). |
| **Dynamic Chase Music** | Signals active chase without clutter | Layered stems (Drone → Tension Percussion → Chase Strings) fading cleanly over `1.5s` when chase starts/ends. |
| **Footsteps (Directional)** | Stealth & indoor tracking | Triggered by animation `Footstep` marker + floor material raycast (`Stone`, `Wood`, `Water`, `Glass`). Reduced `-60%` when crouched. |
| **Ability & Attack Telegraphs** | Mandatory fair counterplay | Spatial 3D SFX on Hunter root: *Bellman* rising bronze chime (`0.65s`), *Lantern Keeper* flint strike (`1.8s`), *Choreographer* violin bow screech (`0.35s`). |
| **Noise Pings** | Map information | One-shot spatial chime visible+audible even through walls on missed Pulse Check, dropped Barricade, rushed vault, Relay completion. |
| **Environmental Ambience** | Atmosphere | Per-map looping bed (`wind`, `harbor foghorn`, `glass hum`). |
| **UI Feedback** | Crisp tactile confirmation | Soft brass clicks, gentle Pulse Check tick/chime, dusk chord on match start/end. |

---

## 4. Prioritized Asset Production Checklist

### P0 — MVP Placeholder (Required by Phase 8)
- [ ] Basic blocky R15 Hunter rig (`8.2` st) & Survivor rig (`5.6` st) with distinct colors
- [ ] Greybox props: `SolarRelay`, `SuncoreBattery`, `LanternCage`, `Barricade`, `VaultWindow`, `Cabinet`, `DawnGate`, `SunwellShaft`
- [ ] Placeholder animations: Idle, Walk, Run, Crouch, Swing, Wipe, Vault, Calibrate, Rescue, Captured
- [ ] Placeholder SFX: Heartbeat thump, Bell toll, Mace hit, Relay hum, Pulse Check tick/chime/fail, Gate horn
- [ ] Minimal monochrome UI icon set (8 core icons)

### P1 — Initial Release v1.0 Content (Phases 9–14)
- [ ] 3 Finalized Hunter models + rigged custom weapons (*Bellman*, *Lantern Keeper*, *Choreographer*)
- [ ] 5 Finalized Survivor models + modular cosmetic outfit slots
- [ ] 3 Complete map kits (*Ashwood Belfry*, *Mirehaven Pier*, *Vesper Conservatory*)
- [ ] Full animation sets for all 3 Hunters & 5 Survivors (Table 2 above)
- [ ] Dynamic music stems (per Hunter theme + Endgame Collapse track)
- [ ] Complete VFX pack (Relay golden beam, Smoke Ampoule cloud, Toll sonic wave, Ember Snare flare, Clockwork Dash streaks)
- [ ] Full UI icon atlas (30 Perk icons, 6 Item icons, Status badges)

### P2 — Post-Launch Polish
- [ ] Additional cosmetic skins, lantern charms, lobby emotes
- [ ] Seasonal map lighting & weather variants
- [ ] Custom character voice packs / subtle breath grunts
