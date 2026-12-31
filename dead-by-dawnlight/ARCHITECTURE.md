# Dead by Dawnlight — Software Architecture & Technical Specification

> **Document Version:** 1.0  
> **Runtime:** Roblox Engine, Luau (`--!strict`)  
> **Backend:** **Zero external backends.** Single Roblox Place using Roblox-native services (`DataStoreService`, `Players`, `RunService`, `CollectionService`, `PhysicsService`, `SoundService`, `Lighting`).

---

## 1. Key Architectural Decisions

### 1.1 Character Controller Decision: **Customized Roblox Humanoids**
- **Choice:** Use standard Roblox **R15 Humanoids** customized with `MovementController.lua` (client responsiveness, crouch hip-height, camera smoothing, FOV easing, vault/barricade CFrame tween lock) and server-side speed/state validation in `CharacterService.lua`.
- **Justification:** Pure custom physics controllers in Roblox are notoriously fragile on slopes, stairs, high-latency mobile devices, and `ReplicatedStorage` character replication. Customized Humanoids give rock-solid native slope climbing, replication, `Animator` support, collision capsules, and zero physics exploits while letting us override acceleration feel, disable jumping globally (`JumpPower = 0`, `UseJumpPower = true`), and lock CFrames cleanly during Vaults/Cages.

### 1.2 Single-Place Map Architecture
- The **Lobby** lives permanently at `Y = +500` inside `Workspace/Lobby` (sealed interior room).
- Active match maps live in `ServerStorage/Maps/<MapId>` and are cloned into `Workspace/ActiveMap` at `Y = 0` when entering `MAP_LOADING`.
- Between matches, `Workspace/ActiveMap:Destroy()` guarantees zero leftover props, traps, or event connections.

### 1.3 Module Communication & Zero Circular Dependencies
- **Shared Layer (`ReplicatedStorage/Shared`)** has **zero** dependencies on Server or Client.
- **Server Services (`ServerScriptService/Services`)** are initialized in **explicit linear order** by `Bootstrap.server.lua`:
  1. `Init(services)` — stores references to sibling services (no calls yet).
  2. `Start()` — binds events, loads data, starts state machine.
  3. `CleanupRound()` — mandatory method on every round-scoped service to wipe transient tables & disconnect `RBXScriptConnection`s via a lightweight `Maid` utility.
- **No `_G` or `shared` globals.** Strict typed Luau tables everywhere.

---

## 2. Complete Roblox Explorer Hierarchy

```
ReplicatedFirst
└── LoadingScreen.client.lua         (Branded dusk preloader)

ReplicatedStorage
├── Remotes/                         (Created/ensured at server boot or static folder)
│   ├── Events/                      (RemoteEvents — see Section 5 contract table)
│   └── Functions/                   (RemoteFunctions — sparse, read-only/validated)
└── Shared/
    ├── Types.lua                    (All exported strict Luau types)
    ├── Constants.lua                (Enums: GameState, MatchState, HealthState, Role, etc.)
    ├── Config.lua                   (Centralized numeric gameplay constants)
    ├── Remotes.lua                  (Typed Remote names & helper accessors)
    ├── Util/
    │   ├── Maid.lua                 (Connection/instance cleanup helper)
    │   ├── Signal.lua               (Lightweight typed event emitter)
    │   └── MathUtil.lua             (Clamp, cone check, horizontal dist)
    └── Data/
        ├── Characters.lua           (3 Hunters + 5 Survivors metadata & stats)
        ├── Perks.lua                (15 Survivor + 15 Hunter perks)
        ├── Items.lua                (6 Survivor items)
        ├── Maps.lua                 (Map IDs, names, lighting presets)
        └── Shop.lua                 (Cosmetics & character unlock costs)

ServerStorage
├── Maps/
│   ├── ashwood_belfry/              (Geometry + Tagged Marker folders)
│   ├── mirehaven_pier/
│   └── vesper_conservatory/
├── Props/                           (SolarRelay, Suncore, LanternCage, Barricade, Cabinet, DawnGate, Sunwell, EmberSnare, DecoyFlare)
└── CharacterRigs/                   (Hunters + Survivors R15 templates)

ServerScriptService
├── Bootstrap.server.lua             (Single entry point: creates Remotes, boots Services in order)
└── Services/
    ├── DataService.lua              (DataStoreService, session lock, autosave, migrations)
    ├── PlayerService.lua            (Join/leave, AFK tracking, settings, profile attachment)
    ├── LobbyService.lua             (Role queue, map voting, custom match trigger)
    ├── GameService.lua              (Overall match lifecycle state machine)
    ├── MapService.lua               (Map cloning, procedural placement, reachability checks)
    ├── RoleService.lua              (Role assignment, character rigs, loadouts)
    ├── CharacterService.lua         (Spawning, speed caps, anti-teleport check, collision groups)
    ├── StatusEffectService.lua      (Timed buffs/debuffs: Haste, Hindered, Endurance, Exhaustion, etc.)
    ├── PerkService.lua              (Data-driven modifier aggregation & caps)
    ├── InventoryService.lua         (Survivor item charges, Suncore carry/drop)
    ├── ObjectiveService.lua         (Solar Relays, Pulse Checks, Dawn Gates, Sunwell, Collapse)
    ├── InteractionService.lua       (Server-authoritative hold/instant interactions & locks)
    ├── CombatService.lua            (Melee/Lunge hitboxes, LOS checks, Bloodlust, chase tracking)
    ├── DamageService.lua            (Health states, Dawn Shield, Deep Wound, Bleed-out, Cage stages)
    ├── AbilityService.lua           (Hunter powers: Toll of Dread, Snuffed Wick/Snares, Clockwork Waltz)
    └── RewardService.lua            (Score categories, XP, Amber Shards, Mastery, Challenges)

StarterPlayer
└── StarterPlayerScripts/
    ├── ClientBootstrap.client.lua   (Boots Controllers in order)
    └── Controllers/
        ├── InputController.lua      (Cross-platform KBM/Gamepad/Touch bindings)
        ├── CameraController.lua     (1P Hunter / 3P Survivor boom, spring-arm, FOV, shake)
        ├── MovementController.lua   (Sprint, crouch, vault interpolation, client prediction feel)
        ├── InteractionController.lua(Target raycast/sphere selection, prompt UI bridge, Pulse Check)
        ├── AnimationController.lua  (Priority blending, Footstep markers, power/hit sync)
        ├── AudioController.lua      (Heartbeat, chase stems, directional footsteps, SFX)
        ├── EffectsController.lua    (Pooled Fade Trails, Aura highlights, VFX)
        ├── SpectatorController.lua  (Alive-survivor camera cycle)
        └── UIController.lua         (HUD, menus, loadout, results, mobile thumb buttons)

StarterGui/                          (ScreenGuis cloned/managed cleanly by UIController)
Workspace/
├── Lobby/                           (Permanent staging interior at Y = +500)
└── ActiveMap/                       (Dynamic match folder at Y = 0; destroyed post-round)
SoundService/                        (Groups: Master, Music, SFX, Ambience, Heartbeat, UI)
Lighting/                            (Base Atmosphere + ColorCorrection swapped per map)
```

---

## 3. Core Service Responsibilities & Public Signatures

| Module | Owner State | Key Public Functions | Init Order |
|---|---|---|---|
| `DataService` | Loaded player profiles, session locks | `LoadProfile(plr)`, `GetProfile(plr)`, `MutateProfile(plr, fn)`, `SaveProfile(plr)` | 1 |
| `PlayerService` | Connected roster, AFK timers | `GetSession(plr)`, `IsAFK(plr)`, `RecordActivity(plr)` | 2 |
| `StatusEffectService` | Active buff/debuff timers per player | `Apply(plr, id, dur, value?)`, `Remove(plr, id)`, `Has(plr, id)`, `GetSpeedMult(plr)` | 3 |
| `PerkService` | Active equipped perk lists | `GetAdditiveSum(plr, key)`, `GetMultiplier(plr, key)`, `TriggerEvent(plr, evt, ctx)` | 4 |
| `LobbyService` | Queue list, role prefs, map vote | `SetQueueState(plr, queued, role)`, `VoteMap(plr, mapId)` | 5 |
| `MapService` | Active map instance, placed objects | `LoadMap(mapId)`, `UnloadMap()`, `GetSpawnPoints()`, `ValidateClearance(pos)` | 6 |
| `RoleService` | Assigned Hunter & Survivors | `AssignRoles(players, prefs)`, `GetRole(plr)`, `GetCharacterId(plr)` | 7 |
| `CharacterService` | Rig references, last valid positions | `SpawnForMatch(plr, cframe)`, `UpdateSpeed(plr)`, `TeleportToLobby(plr)` | 8 |
| `InventoryService` | Item charges, carried Suncore | `UseItem(plr, target?)`, `PickupSuncore(plr, core)`, `DropSuncore(plr)` | 9 |
| `ObjectiveService` | Relay progress, Gate locks, Collapse timer | `Tick(dt)`, `AddRelayProgress(relayId, amt)`, `KickRelay(hunter, relayId)`, `SubmitPulseCheck(plr, relayId, res)` | 10 |
| `DamageService` | Health state, Cage stage, Ward meter | `ApplyHit(attacker, victim, source)`, `Capture(hunter, victim, cage)`, `Rescue(rescuer, victim)` | 11 |
| `CombatService` | Active swings, Chase timers, Bloodlust | `RequestAttack(hunter, isLunge)`, `ValidateMeleeHit(hunter, origin, dir)` | 12 |
| `InteractionService` | Active player↔object locks | `Begin(plr, targetId, kind)`, `Cancel(plr)`, `Tick(dt)` | 13 |
| `AbilityService` | Hunter power tokens/cooldowns/snares | `Activate(hunter, action, payload)`, `Tick(dt)`, `DestroySnares(hunter)` | 14 |
| `RewardService` | Match score buckets per player | `AddScore(plr, category, amt)`, `FinalizeMatch(outcome)` | 15 |
| `GameService` | Top-level MatchState & timers | `StartMatch()`, `EndMatch(reason)`, `GetState()` | 16 |

### Example Strict Luau Interfaces (`Shared/Types.lua`)
```lua
--!strict
export type Role = "Survivor" | "Hunter" | "Spectator" | "Lobby"
export type HealthState = "Healthy" | "Injured" | "DeepWound" | "Downed" | "Carried" | "Captured" | "Escaped" | "Eclipsed"
export type MatchState = "LOBBY_WAITING" | "MAP_LOADING" | "INTRO_PAN" | "ACTIVE_PLAY" | "GATES_POWERED" | "LAST_STAND" | "MIDNIGHT_COLLAPSE" | "MATCH_ENDING" | "RESULTS" | "CLEANUP"

export type MatchSnapshot = {
    state: MatchState,
    mapId: string,
    relaysDone: number,
    relaysRequired: number,
    collapseRemaining: number?,
    players: { [number]: { role: Role, charId: string, health: HealthState, captureStage: number, wardProgress: number } },
}
```

---

## 4. Simultaneous Action Resolution Rules
All conflicts resolve deterministically on the **server** in a single `Heartbeat` tick order:
1. **Survivor vaulting while attacked:** If the Survivor's vault animation elapsed `>= 75%` of duration *and* server horizontal distance from Hunter weapon arc exceeds `9.0` studs (plus latency rewind tolerance `≤ 120ms`), the vault wins (clean miss). Otherwise the hit lands and pushes the Survivor cleanly to the far side if vault completed.
2. **Rescue completing while rescuer takes damage:** If rescue progress reached `100%` before `DamageService:ApplyHit` executes on the same tick, the rescue succeeds (rescued ally gets `Dawn Shield` immediately) and the rescuer takes the injury.
3. **Relay completing during Hunter kick:** Once `relay.progress >= 100`, the Relay enters `COMPLETED` state permanently and rejects any subsequent kick on the same tick.
4. **Player disconnecting mid-interaction:** `PlayerRemoving` immediately invokes `InteractionService:Cancel(plr)`, `InventoryService:DropSuncore(plr)`, and releases object reservation locks so no Relay, Cage, or Cabinet ever deadlocks.
5. **Multiple players interacting with the same object:** Solar Relays allow up to `3` concurrent calibration slots (`1.0×`, `1.70×`, `2.25×`). Cabinets, Cages, and Suncores strictly enforce a `1-player` mutex lock.

---

## 5. Client-Server Networking Contract

### 5.1 Authority Boundaries
- **Server-only:** Health states, damage calculation, hitboxes, cooldowns, RNG spawns, Relay progress, Capture/Ward timers, currency/XP, DataStore writes.
- **Client-predicted (visual/feel only):** Local locomotion animation, camera orbit/FOV, Fade Trail rendering, Heartbeat audio, local prompt highlighting, Pulse Check visual needle sweep (server validates result timing window!).
- **No per-frame remotes:** State updates fire only on discrete transitions or throttled `0.25s` progress ticks.

### 5.2 Complete Networking Contract Table

| Remote Name | Type | Direction | Payload | Purpose | Server Validation | Rate Limit |
|---|---|---|---|---|---|---|
| `QueueRequest` | RemoteEvent | C → S | `{ queued: boolean, rolePref: RolePref }` | Join/leave match queue | Valid enum, not in active match | 2 / s |
| `MapVote` | RemoteEvent | C → S | `{ mapId: string }` | Cast lobby map vote | Map in active candidate pair | 2 / s |
| `UpdateLoadout` | RemoteFunction | C ↔ S | `{ role, charId, perks: {string}, itemId: string?, skinId: string? }` | Equip & save loadout | Owned items, `≤4` perks, no dupes, not locked | 4 / s |
| `PurchaseItem` | RemoteFunction | C ↔ S | `{ catalogId: string }` | Buy character/cosmetic w/ Amber Shards | Sufficient balance, not already owned | 2 / s |
| `UpdateSettings` | RemoteEvent | C → S | `{ settings: PlayerSettings }` | Persist user settings | Clamp numbers, valid enums | 1 / s |
| `MatchSnapshot` | RemoteEvent | S → C | `MatchSnapshot` | Full sync on join / state transition | Server-only broadcast | On change |
| `InteractionRequest` | RemoteEvent | C → S | `{ action: "Start"\|"Cancel", targetId: string, kind: string }` | Begin/stop interacting | Alive state, dist `≤ 9` st, LOS/slot free | 8 / s |
| `PulseCheckResult` | RemoteEvent | C → S | `{ relayId: string, checkId: number, timing: "Great"\|"Good"\|"Miss" }` | Submit Pulse Check | Active checkId match, server window check | 3 / s |
| `VaultRequest` | RemoteEvent | C → S | `{ targetId: string, speed: "Fast"\|"Med"\|"Slow" }` | Initiate vault | Dist `≤ 8` st, Window Seal check, not downed | 3 / s |
| `HunterAttack` | RemoteEvent | C → S | `{ isLunge: boolean, aimDir: Vector3 }` | Swing / lunge | Is Hunter, off recovery, unit vector check | 4 / s |
| `AbilityRequest` | RemoteEvent | C → S | `{ slot: "Primary"\|"Secondary", aimDir: Vector3?, pos: Vector3? }` | Fire Hunter power / snare | Is Hunter, off cooldown, tokens `>0`, sane pos | 5 / s |
| `ItemUse` | RemoteEvent | C → S | `{ aimDir: Vector3? }` | Trigger Survivor item | Has item & charges `>0`, valid state | 3 / s |
| `WiggleInput` | RemoteEvent | C → S | `{ side: number }` | Wiggle while carried | State == `Carried`, cooldown `≥ 0.35s` | 4 / s |
| `TeamPing` | RemoteEvent | C → S | `{ pingType: string, pos: Vector3 }` | Quick ping to alive allies | Alive Survivor, off `4s` cooldown | 1 / 4s |
| `NoisePing` | RemoteEvent | S → C | `{ pos: Vector3, kind: string }` | Visual/audio threat ring | Server-originated | Event |
| `AuraUpdate` | RemoteEvent | S → C | `{ targets: { { id, kind, dur } } }` | Authorized aura silhouettes | Server-filtered per recipient! | Event |
| `EffectCue` | RemoteEvent | S → C | `{ cue: string, pos: Vector3, dir: Vector3?, data: any }` | VFX/SFX playback cue | Server-originated | Event |
| `ResultsPayload` | RemoteEvent | S → C | `MatchResults` | End-of-match rewards screen | Server-originated | Once/match |

### 5.3 Anti-Exploit Defenses
- **Speed / Teleport Sanity Check:** Every `0.25s`, `CharacterService` compares horizontal displacement against `maxAllowedSpeed * dt * 1.35 + latencySlack`. Violations rubber-band the character to last valid server CFrame (logged, never instant-bans false positives).
- **Aura Filtering:** `AuraUpdate` is sent *individually* (`FireClient`) only to players whose perk/power/state authorizes seeing that silhouette — wallhackers cannot scrape hidden survivor positions from remote payloads.
- **Cooldown & Token Enforcement:** Every remote hits a per-player token bucket rate limiter before executing business logic.

---

## 6. Explicit State Machines
Every state machine owns explicit `Entry`, `Exit`, `Permitted`, and `Cleanup` handlers:
1. **Overall GameState:** `BOOT` → `LOBBY` ↔ `IN_MATCH` (plus `SHUTDOWN`).
2. **MatchState:** Defined fully in `GAME_DESIGN.md` §2.2 (`LOBBY_WAITING` → `MAP_LOADING` → `INTRO_PAN` → `ACTIVE_PLAY` → `GATES_POWERED` / `LAST_STAND` → `MIDNIGHT_COLLAPSE` → `MATCH_ENDING` → `RESULTS` → `CLEANUP`).
3. **Survivor HealthState:** `Healthy` ↔ `Injured` ↔ `DeepWound` → `Downed` ↔ `Carried` ↔ `Captured (Stage 1/2)` → `Eclipsed` / `Escaped`.
4. **Hunter SubState:** `Free` | `AttackWindup` | `AttackRecover` | `PowerActive` | `Carrying` | `Stunned` | `Vaulting` | `Breaking` | `Kicking` | `PickingUp` | `Caging`.
5. **InteractionState:** `None` | `Calibrating` | `Healing` | `SelfHealing` | `Mending` | `Rescuing` | `OpeningGate` | `Hiding` | `Disarming`.
6. **AbilityState:** `Ready` | `Charging` | `Active` | `ChainWindow` | `Cooldown` | `Disabled`.
7. **ObjectiveState (Solar Relay):** `Dormant` → `Active` ↔ `Regressing` → `Blocked` → `Completed`.
8. **SpectatorState:** `Inactive` | `Watching (targetUserId)` | `FreeOrbitFallback`.

**Deadlock Guarantee:** Every timed/locked state (`Vaulting`, `PickingUp`, `Stunned`, `AttackRecover`, `Interaction`) stores a server `expiresAt` timestamp. A watchdog in `GameService` forcefully resets any lock exceeding `duration + 1.5s` back to `Free` / `None`.

---

## 7. Data Persistence (`DataService.lua`)
- Uses native **`DataStoreService`** (`ProfileStore_v1`, key = `"player_" .. userId`) with **session locking** (`lockJobId` + `lockTimestamp` stale after `120s`), exponential retry backoff (`3` retries), **autosave every `180s`**, and `game:BindToClose()` flush (`25s` max).

```lua
--!strict
export type PlayerProfile = {
    schemaVersion: number,
    amberShards: number,
    xp: number,
    level: number,
    ownedCharacters: { [string]: boolean },
    ownedCosmetics: { [string]: boolean },
    mastery: { [string]: { level: number, xp: number } },
    loadouts: {
        [string]: { perks: { string }, itemId: string?, skinId: string? },
    },
    stats: {
        matchesPlayed: number,
        survivorEscapes: number,
        hunterKills: number,
        relaysCompleted: number,
        rescues: number,
    },
    settings: {
        sensitivity: number,
        uiScale: number,
        colorblindMode: string,
        visualHeartbeat: boolean,
        musicVolume: number,
        sfxVolume: number,
    },
    achievements: { [string]: boolean },
    sessionLock: { jobId: string, updatedAt: number }?,
}
```
- **Default Starter Unlocks:** `clara_vance`, `malik_osei` (Survivors), `bellman` (Hunter). Remaining characters unlocked cleanly via Amber Shards (`1,800` per Survivor, `2,400` per Hunter — ~`10–14` matches each, or `~4–6` hours casual play, zero P2W).

---

## 8. Performance Targets & Optimization Strategy
| Metric | Desktop Target | Low-End Mobile Target |
|---|---|---|
| Frame Rate | `60 FPS` sustained | `30+ FPS` sustained |
| Active Map Instance Count | `< 4,500` parts | `< 4,500` parts |
| Server Heartbeat Time | `< 4 ms` / frame | N/A |
| Client Memory | `< 650 MB` | `< 450 MB` |
| Active Particle Emitters | `< 25` in view | `< 12` in view |
| Network Bandwidth / Player | `< 8 KB/s` avg | `< 8 KB/s` avg |

- **Per-Frame (`RenderStepped` / `Heartbeat`) Only:** Camera boom, Heartbeat volume lerp, active Interaction/Pulse Check needle, active Dash sweep, active Carry wiggle.
- **Event-Driven Everything Else:** Relays update at `4 Hz`, AFK checks at `1 Hz`, Aura updates only on trigger, Footsteps only on `AnimationTrack:GetMarkerReachedSignal("Footstep")`.
- **Object Pooling:** Client `EffectsController` pools `60` Fade Trail parts and `20` Noise Ping billboards (zero GC spikes during chases).
- **StreamingEnabled:** `Disabled` for v1.0 maps (`260–300` studs is small & compact, making instant loading & reliable cross-map raycasts far cleaner than streaming pop-in).
- **Round Cleanup:** `Maid` cleans every `RBXScriptConnection`, tween, highlight, pooled trail, and `ActiveMap` clone after each match; test 10 consecutive matches verifying flat memory delta (`< 5 MB` variance).
