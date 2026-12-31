# Dead by Dawnlight — Testing & Quality Assurance Plan

> **Document Version:** 1.0  
> **Environment:** Roblox Studio Multi-Client Local Server (`2–5` players), Device Emulator (Mobile/Tablet/Console), Studio Incoming Replication Lag (`100–200ms`), MicroProfiler, Developer Console (`Memory` & `Script` tabs).

---

## 1. Testing Strategy
1. **Pure Shared Module Tests:** Quick test script exercising `MathUtil`, `PerkService` stacking caps, `MapService` separation math, and `StatusEffectService` priority rules.
2. **State Machine Integrity:** Force every valid and invalid transition (e.g., firing `HunterAttack` while `Stunned`, firing `InteractionRequest` while `Downed`).
3. **Multi-Client & Simultaneous Actions:** Run 5-player Local Server specifically testing tick-level collisions.
4. **Exploit / Fuzz Testing:** From client Studio command bar, spam every RemoteEvent at `50/s`, pass negative numbers, spoof `targetId` across map, pass NaN vectors, claim fake Pulse Check `Great`.
5. **Consecutive Round Soak Test:** Run `10` back-to-back matches checking server/client memory delta (`< 5 MB` net growth after GC) and verifying zero leftover instances in `Workspace/ActiveMap`.
6. **Latency & Cross-Platform:** Test with Studio `IncomingReplicationLag = 0.12s` and `0.18s` on Phone Emulator + Controller.

---

## 2. Core Testing Matrix

| ID | Test Scenario | Initial Conditions | Actions | Expected Outcome | Failure Condition | Priority |
|---|---|---|---|---|---|---|
| T01 | Relay Co-op Scaling | `2` Survivors next to Relay | Both calibrate simultaneously | Rate = `1.70×` (`~44.1s` total) | Rate `2.0×` or second blocked | P0 |
| T02 | Suncore Delivery | Survivor holds Suncore, Relay at `20%` | Interact to slot core | Relay jumps to `55%` (or `60%` w/ Clara), core consumed | Core duplicated or stuck in hand | P0 |
| T03 | Disconnect While Carrying Core | Survivor carries Suncore | Force disconnect / leave | Suncore drops on valid floor nearby | Core disappears or stays nil | P0 |
| T04 | Relay Complete vs Kick Race | Relay at `99.8%`, Hunter beside | Finish Relay & kick same tick | Relay completes permanently; kick rejected | Relay resets below `100%` | P0 |
| T05 | Vault vs Melee Hit Race | Survivor `80%` through fast vault | Hunter swings at window | Clean miss; Survivor finishes far side | Double-hit or stuck inside wall | P0 |
| T06 | Rescue vs Hit Race | Rescuer hits `100%` rescue | Hunter hits rescuer same tick | Rescued ally freed w/ `Dawn Shield`; rescuer Injured | Ally trapped in Cage forever | P0 |
| T07 | Anti-Camp (Eclipse Ward) | Hunter `<28` st from Cage, no allies `<32` st | Wait `5s` + `12s` | Ward reaches `100%`; self-rescue triggers w/ `Dawn Shield` | Ward never fills or fills during chase | P0 |
| T08 | Anti-Tunnel (Dawn Shield) | Rescued ally inside `10s` window | Hunter strikes ally | Enters `DeepWound` (`18s`), does **not** go Downed | Instant Down bypassing shield | P0 |
| T09 | Window Seal Anti-Loop | Active chase near window | Survivor vaults same window `3×` in `30s` | Window seals for `18s` to that Survivor only | Blocks Hunter or never seals | P1 |
| T10 | Bloodlust Reset | Chase active `16s` (Tier 1) | Hunter hits Survivor or breaks Barricade | Bloodlust immediately resets to `0` | Speed bonus persists permanently | P1 |
| T11 | Hunter Disconnect | Active match, `2` Relays done | Hunter leaves server | Match ends (`HunterLeft`); Survivors get earned XP | Survivors stuck in dead arena | P0 |
| T12 | Late Joiner Sync | Match in `ACTIVE_PLAY` (`3/5` Relays) | New player joins server | Receives `MatchSnapshot`, enters Lobby/Spectator safely | Spawns inside map unequipped | P0 |
| T13 | Remote Spam Fuzz | Active match | Fire `HunterAttack` / `WiggleInput` `50×/s` | Token bucket drops excess cleanly, zero server lag | Server FPS drops or double-hits | P0 |
| T14 | Forged Aura Request | Survivor hidden in Cabinet | Inspect client remote traffic | Hidden position **never** sent in `AuraUpdate` | Hidden Survivor coords leaked | P0 |
| T15 | Perk Stacking Caps | Clara + `Precision Toolkit` + `Spare Fuse` | Calibrate Relay | Bonus capped at `+45%` max | Exceeds cap / instant repair | P1 |
| T16 | Exhaustion Shared CD | `Second Wind` + `Adrenaline Vial` | Trigger `Second Wind` while sprinting | Shared CD pauses during sprint, resumes standing | Double haste chain | P1 |
| T17 | Choreographer Dash Wall | *Choreographer* near solid wall | Dash straight into wall | Halts cleanly at surface, `0.6s` stumble | Clips outside map boundary | P0 |
| T18 | Lantern Keeper Relight | *Lantern Keeper* in `Wickless` | Press Attack directly | Attack denied until relight (`1.8s`) completes | Invisible instant lunge | P0 |
| T19 | DataStore Session Lock | Load profile, simulate rapid rejoin | Join second test instance | Respects lock / retries safely without overwriting | Currency wiped to `0` | P0 |
| T20 | 10-Round Memory Soak | Studio server running | Complete `10` rapid matches | `ActiveMap` empty post-round; `< 5 MB` leak delta | Connections/parts pile up | P1 |
| T21 | Mobile Layout Usability | Studio iPhone SE Emulator | Run, vault, interact, Pulse Check | All active buttons reachable, zero overlapping text | Tiny/off-screen controls | P1 |
| T22 | Midnight Collapse | Dawn Gate opened | Wait `120s` (with 1 Survivor inside) | Remaining Survivor Eclipsed; Results trigger | Match runs infinitely | P0 |
| T23 | AFK Moths Escalation | Survivor hides `>90s` zero input | Observe Hunter screen | AFK warning + Hunter ping triggers | Permanent undetectable stalling | P1 |
| T24 | Kill-Plane Fallback | Force teleport Survivor to `Y = -50` | Observe position | Teleported cleanly to nearest valid spawn marker | Stuck falling forever | P1 |

---

## 3. Release Sign-Off Gate
A build is ready for public release **only** when:
- All **P0** tests pass `100%` across 2 consecutive Studio sessions.
- All **P1** tests pass with zero critical regressions.
- MicroProfiler confirms server `Heartbeat < 4 ms` during active 1v4 chases.
- Mobile low-graphics test sustains `≥ 30 FPS` on all 3 launch maps.
