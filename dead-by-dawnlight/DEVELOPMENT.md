# Dead by Dawnlight — Development Roadmap

> **Document Version:** 1.0  
> **Approach:** Vertical-slice first — reach a fully playable 1v4 multiplayer match with placeholder assets by **Phase 8** before layering powers, perks, UI polish, and final art.  
> **Rule:** Every phase ends with a runnable, tested Studio build.

---

## Phase Overview

| Phase | Milestone | Tier | Key Dependency |
|---|---|---|---|
| 1 | Project structure & foundational shared modules | MVP | None |
| 2 | Character spawning, movement & cameras | MVP | Phase 1 |
| 3 | Match lifecycle, lobby & role assignment | MVP | Phase 2 |
| 4 | Greybox test map & procedural placement | MVP | Phase 3 |
| 5 | Interaction system & Solar Relays / Suncores | MVP | Phase 4 |
| 6 | Combat, melee hitboxes, damage & health states | MVP | Phase 5 |
| 7 | Lantern Cages, rescue, Dawn Gates & Collapse | MVP | Phase 6 |
| 8 | **First Fully Playable Multiplayer Match (MVP Gate)** | **MVP** | Phases 1–7 |
| 9 | Hunter powers (*Bellman*, *Lantern Keeper*, *Choreographer*) | v1.0 | Phase 8 |
| 10 | Perks (15+15), Items (6) & Loadout System | v1.0 | Phase 9 |
| 11 | Full UI, menus, wireframes & mobile controls | v1.0 | Phase 10 |
| 12 | Progression, economy & DataStore persistence | v1.0 | Phase 11 |
| 13 | Remaining launch characters (5 Survivors) & 3 Maps | v1.0 | Phase 12 |
| 14 | Final art, animations, dynamic audio & VFX polish | v1.0 | Phase 13 |
| 15 | Profiling, balance tuning, QA & launch prep | v1.0 | Phase 14 |

---

## Detailed Phase Plan

### Phase 1 — Project Structure & Foundational Modules
- **Objectives:** Create full Explorer folder tree, strict Luau shared layer, Remotes, and `Bootstrap` entry points.
- **Files to Create:** `Shared/Types.lua`, `Constants.lua`, `Config.lua`, `Remotes.lua`, `Util/Maid.lua`, `Util/Signal.lua`, `Util/MathUtil.lua`, `Bootstrap.server.lua`, `ClientBootstrap.client.lua`.
- **Acceptance Criteria:** Place opens and runs with zero Output errors/warnings; `Remotes/Events` & `Remotes/Functions` exist on boot; `--!strict` checks pass.

### Phase 2 — Character Spawning, Movement & Camera
- **Objectives:** Implement customized R15 Humanoid movement (`11.5`/`16.0`/`7.2`/`18.2` st/s), disable jumping, 3P spring-arm Survivor camera, 1P Hunter camera, FOV easing.
- **Files:** `CharacterService.lua`, `MovementController.lua`, `CameraController.lua`, `InputController.lua`.
- **Acceptance Criteria:** Spawn cleanly as either role; sprint/crouch speeds match `Config.lua`; camera never clips walls; mobile thumbstick test works.

### Phase 3 — Match Lifecycle, Lobby & Role Assignment
- **Objectives:** Lobby room at `Y = +500`, in-server queue, role preferences, `GameService` state machine (`LOBBY_WAITING` → `CLEANUP`), `Custom` match trigger for `2–4` Studio test clients.
- **Files:** `LobbyService.lua`, `PlayerService.lua`, `RoleService.lua`, `GameService.lua`.
- **Acceptance Criteria:** 2+ Studio clients can queue, transition through `INTRO_PAN`, play placeholder timer, and return to Lobby cleanly with zero state leaks.

### Phase 4 — Greybox Test Map & Procedural Placement
- **Objectives:** Build `greybox_test` map in `ServerStorage/Maps/` (`220×220` studs) with tagged markers for Relays, Suncores, Cages, Barricades, Vault Windows, Cabinets, Gates, Sunwell, and Spawns.
- **Files:** `MapService.lua`, `Shared/Data/Maps.lua`.
- **Acceptance Criteria:** Map clones to `Workspace/ActiveMap`, places randomized objects obeying separation rules (`≥ 90` st spawn, `≥ 60` st Relays), and destroys cleanly post-round.

### Phase 5 — Interaction & Objective Systems
- **Objectives:** Server-authoritative `InteractionService` (mutex/slot locks), `Solar Relay` calibration (`75s` base, co-op scaling), `Suncore Battery` carry/slot (`+35%`), Pulse Checks, Relay kick/regression (`8` kick cap).
- **Files:** `InteractionService.lua`, `ObjectiveService.lua`, `InventoryService.lua`, `InteractionController.lua`.
- **Acceptance Criteria:** Two survivors calibrating scale to `1.70×`; Pulse Check Great/Good/Miss resolve server-side; dropping/disconnecting drops Suncore cleanly.

### Phase 6 — Combat, Damage & Health States
- **Objectives:** Hunter Quick/Lunge attack (`0.18s`/`0.50s`), Wipe/Miss recovery, Survivor Health States (`Healthy → Injured → DeepWound → Downed`), Hit Speed Burst (`1.8s`), Vaults (`Window Seal`), Timber Barricades (drop/stun/break), Chase + Bloodlust (`Tier 1/2`).
- **Files:** `CombatService.lua`, `DamageService.lua`, `StatusEffectService.lua`.
- **Acceptance Criteria:** Simultaneous vault-vs-hit and disconnect tests pass; Bloodlust triggers at `15s`/`27s` and resets on hit/break; anti-teleport catches forced speed hacks.

### Phase 7 — Capture, Rescue, Elimination & Escape
- **Objectives:** Hunter Pickup (`2.4s`), Carry + Wiggle (`16.0s`), Lantern Cages (Stage 1/2/3), **Eclipse Ward** anti-camp self-release (`12s`), **Dawn Shield** (`10s` Endurance + `3s` Haste), Dawn Gates (`18s`, thirds locked), Sunwell Shaft (`LAST_STAND`), Midnight Collapse (`120s`), Spectating.
- **Files:** Extend `DamageService.lua`, `ObjectiveService.lua`; create `SpectatorController.lua`.
- **Acceptance Criteria:** Complete end-to-end win/loss resolution for Escaped, Eclipsed, Collapse timeout, Hunter disconnect, and Survivor disconnect.

### Phase 8 — MVP Playable Match Milestone
- **Objectives:** Minimal readable HUD, Heartbeat audio, Fade Trails pool, 5-player end-to-end playtest using placeholder geometry.
- **Files:** Minimal `UIController.lua`, `AudioController.lua`, `EffectsController.lua`.
- **Acceptance Criteria:** Run 10 consecutive 1v4 matches with zero deadlocks, zero stuck interactions, `< 5 MB` memory growth, and fun chase/objective pacing.

### Phase 9 — Hunter Powers & Survivor Abilities
- **Objectives:** Implement *Toll of Dread* (`bellman`), *Snuffed Wick + Ember Snares* (`lantern_keeper`), *Clockwork Waltz* (`choreographer`).
- **Files:** `AbilityService.lua`, `Shared/Data/Characters.lua`, VFX cues in `EffectsController.lua`.
- **Acceptance Criteria:** Every power obeys `≥ 0.35s` telegraph, server cooldowns, and documented counterplay.

### Phase 10 — Perks, Items & Loadout System
- **Objectives:** Data-driven `PerkService` with global caps + all `15` Survivor perks, `15` Hunter perks, and `6` Survivor items.
- **Files:** `PerkService.lua`, `Shared/Data/Perks.lua`, `Shared/Data/Items.lua`.
- **Acceptance Criteria:** No hardcoded perk branches in core services; Exhaustion & stacking caps verified via unit test harness.

### Phase 11 — Complete UI, Menus & Cross-Platform UX
- **Objectives:** Loading screen, main menu, character select, loadout editor, shop, settings (colorblind + visual heartbeat), results screen, tutorial, mobile context buttons, controller focus navigation.
- **Files:** Expand `UIController.lua`, `LoadingScreen.client.lua`, `InputController.lua`.
- **Acceptance Criteria:** Playable end-to-end on Phone Emulator, Gamepad, and Desktop (`1280×720` to `4K`).

### Phase 12 — Progression & Persistent Data
- **Objectives:** `DataService` (session lock, autosave, `BindToClose`, schema migrations), `RewardService` (XP, Amber Shards, Mastery, Challenges).
- **Files:** `DataService.lua`, `RewardService.lua`, `Shared/Data/Shop.lua`.
- **Acceptance Criteria:** Profiles survive rejoin/Studio server shutdown; failed DataStore calls retry gracefully without wiping currency.

### Phase 13 — Full Launch Roster & 3 Maps
- **Objectives:** Build finalized greybox-to-art versions of `ashwood_belfry`, `mirehaven_pier`, `vesper_conservatory`; hook all 5 Survivor rigs & 3 Hunter rigs.
- **Acceptance Criteria:** Every map passes `MapService` clearance checks and doorway/ceiling geometry rules.

### Phase 14 — Art, Animation, Audio & VFX Polish
- **Objectives:** Import final stylized assets, complete animation sets w/ `Footstep`/`Impact` markers, dynamic chase music stems, dusk lighting transitions.
- **Acceptance Criteria:** Meets `ASSETS.md` P1 checklist while staying under `4,500` parts per map.

### Phase 15 — Optimization, Balancing & Release Prep
- **Objectives:** MicroProfiler pass, 10-round leak soak, latency simulation (`150–200ms`), community balance tuning, Roblox Experience metadata & content rating review.
- **Acceptance Criteria:** Passes all P0/P1 tests in `TESTING.md` and performance targets in `ARCHITECTURE.md` §8.
