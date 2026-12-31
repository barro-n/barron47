# AGENTS.md — Dead by Dawnlight (Roblox / Luau)

> Persistent operating rules for AI coding agents implementing **Dead by Dawnlight**.  
> Always read the relevant planning doc in this directory before writing code.

---

## 1. Source of Truth Documents
| File | Governs |
|---|---|
| `GAME_DESIGN.md` | Core loop, rules, match states, anti-camp/anti-tunnel safeguards |
| `ARCHITECTURE.md` | Explorer hierarchy, module names, networking contracts, state ownership, DataStore schema |
| `CHARACTERS.md` | 3 Hunters & 5 Survivors, powers, stats, counterplay |
| `BALANCE.md` | 15+15 Perks, 6 Items, global stacking caps, numeric model |
| `MAPS.md` | 3 launch maps, procedural placement & geometry safety rules |
| `UI_UX.md` | Color tokens, wireframes, cross-platform control mappings |
| `ASSETS.md` | Art direction, animation priorities/markers, audio layers |
| `DEVELOPMENT.md` | Sequential Phase 1–15 roadmap |
| `TESTING.md` | QA procedures & P0/P1 test matrix |

If a contradiction is discovered during implementation, update the source doc **first** before writing divergent code.

---

## 2. Hard Technical Constraints
- **Roblox-native only:** Studio + Luau (`--!strict` on every module).
- **Zero external infrastructure:** No REST APIs, external databases, web servers, or third-party frameworks.
- **Single Place:** Permanent Lobby at `Y = +500`; match maps cloned from `ServerStorage/Maps/<MapId>` into `Workspace/ActiveMap` at `Y = 0` and destroyed cleanly between rounds.
- **No `_G` or `shared` globals.** No circular module dependencies.
- **Customized R15 Humanoids** (do NOT replace with a custom physics controller).

---

## 3. Coding Standards & Module Rules
1. **Strict Typing:** Put `--!strict` at line 1 of every `.lua`/`.luau` file. Export shared types from `ReplicatedStorage/Shared/Types.lua`.
2. **Centralized Numbers:** Never scatter magic gameplay numbers inside services. Put every speed, cooldown, duration, distance, and cap in `ReplicatedStorage/Shared/Config.lua`.
3. **Data-Driven Content:** Never write `if perk.id == "triage_hands"` or `if char.id == "bellman"` inside core services (`ObjectiveService`, `CombatService`, `DamageService`). Query `PerkService` / `Data/Characters.lua` / `AbilityService` registry handlers instead.
4. **3-Stage Lifecycle:** Every server service exposes `Init(services)`, `Start()`, and `CleanupRound()` called strictly in order by `ServerScriptService/Bootstrap.server.lua`.
5. **Cleanup Mandatory:** Track every transient `RBXScriptConnection`, Tween, and spawned instance in a `Maid` and flush it in `CleanupRound()`.
6. **Server Authority:** Never trust the client for damage, health states, cooldowns, RNG spawns, Relay progress, Capture timers, currency, XP, or Aura visibility. Validate *every* Remote input (type, range, state, distance, token-bucket rate limit).
7. **No Per-Frame Remotes:** Send state transitions and throttled (`4 Hz`) updates only.
8. **Separation of Concerns:** Services own state & logic; Controllers own camera, input, UI, audio, and pooled local VFX.

---

## 4. Implementation Workflow
- Follow `DEVELOPMENT.md` sequentially from Phase 1 → Phase 15.
- Prioritize reaching the **Phase 8 MVP vertical slice** with placeholder parts before building final art or cosmetics.
- After implementing each phase:
  1. Confirm zero Studio Output errors or warnings.
  2. Run the corresponding checks in `TESTING.md`.
  3. Verify `CleanupRound()` resets state cleanly with zero leaked connections.

---

## 5. Content & Safety Standards
- Respect Roblox Community Standards: horror relies on **dusk atmosphere, fog, silhouettes, sound tension, and glowing Iron Lantern Cages**—never gore, blood pools, or graphic executions.
- No pay-to-win monetization: Amber Shards unlock all gameplay characters/perks; Robux is strictly cosmetic/convenience bundles.
