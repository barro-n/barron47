# Dead by Dawnlight — Game Design Document

> **Document Version:** 1.0  
> **Scope:** Authoritative Game Design Specification (MVP, Initial Release v1.0, Post-Launch)  
> **Engine & Language:** Roblox Studio, Luau (`--!strict`), Roblox-native services only  
> **Directory:** `dead-by-dawnlight/`

---

## 1. Game Vision

### 1.1 Core Gameplay Concept
**Dead by Dawnlight** is a 1v4 asymmetric survival-horror game built natively in Roblox. Four **Survivors** are trapped inside a decaying, dusk-lit landmark before nightfall becomes permanent. To escape, they must restore power to **5 of 7 Solar Relays** scattered across the grounds—either by manually calibrating them or by carrying **Suncore Batteries** found in high-risk interiors—then unlock one of two **Dawn Gates** and flee before the **Midnight Collapse** claims the map. Standing against them is one **Hunter**, an imposing supernatural stalker equipped with a unique lethal power, heightened movement speed, and tracking instincts designed to isolate, incapacitate, and capture Survivors inside **Iron Lantern Cages**.

### 1.2 Player Experience
- **Survivors** experience escalating vulnerability, spatial tension, clutch coordination, and high-adrenaline escapes. The core emotional arc moves from *cautious scouting* → *quiet dread as the Hunter's presence approaches* → *kinetic chase using vaults and barricades* → *desperate rescue or endgame sprint through the Dawn Gate*.
- **Hunters** experience predatory control, information mastery, and strategic pressure. Playing the Hunter feels heavy, readable, and dangerous—rewarding map prediction, cutting off escape lines, and juggling objective pressure across four independent targets.

### 1.3 Game Identity
Rather than mimicking gritty slasher horror or dark generic Roblox corridor simulators, *Dead by Dawnlight* establishes a **Gothic Dusk & Brass-Lantern** identity: warm amber light fighting back cold slate-indigo fog. Every gameplay mechanic ties into the *light vs. eclipse* motif—Solar Relays, Suncores, Iron Lantern Cages, Fade Trails, Presence Radii, and Dawn Gates. This keeps the game unmistakably distinct, readable on mobile screens, and fully compliant with Roblox content standards (atmospheric dread and glowing capture cages instead of gore or graphic execution).

### 1.4 Design Philosophy
1. **Readable Horror Over Pitch Black:** Atmosphere comes from fog density, silhouette framing, lighting contrast, and sound design—never from crushing the player's screen to `#000000`.
2. **Every Action Creates a Choice:** Sprinting is fast but leaves `7.0s` Fade Trails; carrying a Suncore accelerates a Relay by `+35%` but emits a visible amber glow and hum; rescuing a teammate grants them `10s` Endurance but reveals your position for a brief window if mistimed.
3. **Counterplay Is Mandatory:** No damage is unavoidable, no chase loop is infinite, and no capture turns into helpless waiting.
4. **Small-Team Discipline:** One polished core loop beats ten shallow features. All content (characters, perks, items, maps) is data-driven so additions never require rewriting core services.

### 1.5 Target Audience
- **Primary:** Ages 13–24 Roblox players who enjoy tense multiplayer games (*Dead by Daylight*, *Identity V*, *Flee the Facility*, *Forsaken*, *DOORS*) and replayable competitive loops with friends.
- **Secondary:** Casual solo players joining quick matches on mobile, tablet, or console who want a 10-minute match with clear visual goals.

### 1.6 Gameplay Pillars
1. **Light as Resource & Risk:** Objectives, items, and Hunter telegraphs all communicate through light, glow, and sound.
2. **Spatial Mind Games:** Sightline blockers, breakable **Timber Barricades**, vault windows, and elevation turn chases into fast tactical duels.
3. **Asymmetric Pressure:** Survivors win by splitting attention and buying time; the Hunter wins by collapsing space and forcing altruistic mistakes.
4. **Fair, Skill-Expressive Mechanics:** Timing Pulse Checks, fast-vault angles, body-block trades, and cooldown discipline visibly separate beginners from veterans.

### 1.7 Intended Atmosphere
- Moody twilight transitioning toward deep eclipse indigo as relays complete.
- Audio-first dread: distant bell tolls, wind rattling glass, muffled heartbeats scaling smoothly with Hunter proximity.
- Clean, minimal horror UI with warm brass/amber accents and crisp silhouettes.

### 1.8 Target Match Duration
- **Ideal Match Length:** `8–12 minutes` (hard upper cap via Midnight Collapse / anti-stall rules).
- **Short Sweep (dominant Hunter or fast rush):** `4–6 minutes`.
- **Full Lobby-to-Next-Lobby Cycle:** `~30–45 seconds` between matches.

### 1.9 Skill Floor & Skill Ceiling
- **Skill Floor (Accessible):** Within 30 seconds, a new Survivor sees highlighted dormant Relays, a clear contextual Interact button, and a pulsing heartbeat warning. A new Hunter sees glowing incomplete Relays, clear Fade Trails left by sprinting Survivors, and a generous auto-assisted melee lunge.
- **Skill Ceiling (Deep):** Veteran Survivors optimize Suncore routing, fake vault directions, coordinate Endurance body-blocks, time barricades to force stun saves, and trigger Pulse Checks cleanly under chase pressure. Veteran Hunters track spawn logic, zone Survivors away from connected tiles, mind-game vaults, manage anti-camp thresholds intelligently, and interrupt Suncore carriers across multiple lanes.

### 1.10 Sources of Replayability
- Role asymmetry (playing Survivor feels completely different from playing Hunter).
- 3 mechanically distinct Hunters × 5 Survivors × 30 perks × 6 items (build variety).
- Randomized placement of Relays (5/7 active required), Suncores (8), Barricades, Cages, and Spawn zones across 3 maps.
- Dynamic human psychology—every chase and rescue plays out differently.
- Account progression, Character Mastery, weekly/daily challenges, and cosmetic unlocks.

### 1.11 Differentiation from Existing Roblox Horror Games
| Aspect | Typical Roblox Horror | Dead by Dawnlight |
|---|---|---|
| Structure | Scripted linear hallway or basic tag | Strategic 1v4 asymmetric objective-and-chase loop |
| Objective | Hold `E` on static boxes | Dual-path **Solar Relays** (manual calibration + carryable **Suncore Batteries** + Pulse Checks) |
| Visibility | Pitch black requiring flashlight spam | Tuned dusk lighting + amber/indigo contrast readable on mobile |
| Anti-Toxicity | Unchecked camping & tunneling | Built-in **Eclipse Ward** anti-camp meter & **Dawn Shield** anti-tunnel protections |
| Content Rating | Relies on cheap jumpscares/gore | Atmospheric dread, Iron Lantern Cages, high-tension audio |
| Cross-Platform | PC-first, awkward mobile controls | Unified context-sensitive controls designed for Mobile, Console, and PC |

---

## 2. Core Gameplay Loop

### 2.1 End-to-End Player Journey
1. **Loading Screen (`ReplicatedFirst`):** Lightweight branded dusk screen preloads core UI icons, fonts, and essential SFX (target `< 4s`).
2. **Main Menu / Title Overlay:** Camera orbits the Lobby bonfire diorama. Options: `PLAY`, `CHARACTERS`, `LOADOUT`, `SHOP`, `SETTINGS`, `TUTORIAL`.
3. **Lobby (Single Place, Elevated Interior at `Y = +500`):** Social staging room where players walk around, inspect character stands, preview cosmetics, and queue.
4. **Role Selection:** Players select preferred queue role: `SURVIVOR`, `HUNTER`, or `ANY` (bonus `+25% Amber Shards` for `ANY` when one role needs players).
5. **Character Selection & Loadout Customization:** Pick unlocked Survivor/Hunter, equip up to `4` perks, `1` item (Survivors), and cosmetic skin. Loadout locked at `T - 5s` before match start.
6. **Matchmaking (In-Server Queue):** Lightweight server-side queue (no external backend). As soon as `5` players are ready (or `4` minimum after `45s` queue wait if host enables quick-fill? **Decision:** Strict `1v4 = 5 players` for ranked/standard; in private/small servers with `2–4` players, an optional **Practice/Custom Match** mode runs `1v(N-1)` with proportionally adjusted Relay requirement: `N-1` relays needed, minimum `2`).
7. **Map Selection:** Server rotates randomly between unlocked maps weighted against repeating the last played map (tie-break: optional 10s lobby map vote from 2 candidates).
8. **Match Initialization (`Loading` state):** Active map cloned from `ServerStorage/Maps/<MapId>` into `Workspace/ActiveMap` at `Y = 0`. `MapService` runs procedural placement (7 Relays, 8 Suncores, 12 Lantern Cages, 14–18 Barricades, 2 Dawn Gates, 1 Sunwell Shaft). Server validates every placed object has valid Nav/reachability clearance.
9. **Spawn Sequence (`8s` Intro Pan):** Players placed using minimum separation rules (`≥ 90` studs between Hunter and any Survivor). Camera performs a smooth `6s` orbit pan revealing the map title, atmospheric sting, and player silhouette. Control unlocks simultaneously after `2s` settle fade.
10. **Early Game (`0:00–2:30`):** Survivors locate Suncores and split across outer Relays. Hunter sweeps central sightlines to establish first chase and claim a Cage capture.
11. **Mid Game (`2:30–7:30`):** Active push-and-pull of captures, rescues, healing, Barricade depletion, and protecting the last 2–3 Relays (avoiding "3-Relay lock").
12. **Endgame (`7:30–12:00`):** 5th Relay lit → **Dawn Gates** powered (highlighted to all players for `6s`). First Gate opened triggers **120s Midnight Collapse**. If only `1` Survivor remains alive and uncaptured, the **Sunwell Escape Shaft** opens at a random preset marker.
13. **Escape & Elimination Conditions:**
    - Survivor crosses past the inner plane of an open Dawn Gate or interacts with the open Sunwell Shaft → `Escaped`.
    - Survivor reaches Stage 3 Cage (`120s` total or 3rd capture) or bleeds out (`240s` downed timer) or Midnight Collapse hits `0:00` → `Eclipsed` (Eliminated).
14. **Spectating:** Escaped or Eclipsed players enter `Spectating` mode cycling smoothly through remaining alive Survivors (camera lock, basic HUD, no voice/ping leak to prevent coaching exploit—only alive players see teammate pings).
15. **Results Screen:** Displays match summary, individual category scores (Objective, Altruism, Evasion, Survival / Pressure, Chase, Capture, Disruption), Amber Shards & XP breakdown, Challenge progress, and Mastery bar.
16. **Rewards & Return to Lobby:** Server commits rewards atomically via `DataService`, destroys `Workspace/ActiveMap`, clears transient states/pools/connections, and teleports all participants cleanly back to the Lobby spawn ring.

### 2.2 Match States & Transitions
```
LOBBY_WAITING
  └─[≥5 queued (or Custom ≥2) & countdown done]──► MAP_LOADING
MAP_LOADING
  ├─[map cloned + spawns validated]──────────────► INTRO_PAN
  └─[load error / players dropped < min]─────────► ABORT_CLEANUP ──► LOBBY_WAITING
INTRO_PAN (8s)
  └─[timer == 0]─────────────────────────────────► ACTIVE_PLAY
ACTIVE_PLAY
  ├─[5 relays completed]─────────────────────────► GATES_POWERED
  ├─[1 survivor left alive]──────────────────────► LAST_STAND (Sunwell opens)
  ├─[all survivors escaped or eliminated]────────► MATCH_ENDING
  └─[hunter disconnects / abort condition]───────► MATCH_ENDING (reason="HunterLeft")
GATES_POWERED
  ├─[any gate opened OR sunwell opened]──────────► MIDNIGHT_COLLAPSE (120s)
  └─[all survivors escaped or eliminated]────────► MATCH_ENDING
LAST_STAND
  ├─[gate opened OR sunwell closed by hunter]────► MIDNIGHT_COLLAPSE (120s)
  └─[last survivor escaped or eliminated]────────► MATCH_ENDING
MIDNIGHT_COLLAPSE
  └─[timer == 0 OR all resolved]─────────────────► MATCH_ENDING
MATCH_ENDING (4s freeze + banner)
  └─[rewards finalized]──────────────────────────► RESULTS (20s)
RESULTS
  └─[timer == 0 OR all clicked return]───────────► CLEANUP ──► LOBBY_WAITING
```

### 2.3 Edge-Case & Fault Handling
- **Survivor Disconnect:**
  - *Before Intro finishes:* Match aborts gracefully, returns everyone to lobby with zero penalty, requeues remaining players with priority.
  - *During Active Play:* Survivor immediately leaves the arena (character cleaned up, carried Suncore drops cleanly onto ground at last valid nav position, Cage frees if occupied). Hunter receives compensatory **Disconnect Bonus** (`+400` XP, `+60` Amber Shards). Remaining Survivors keep the current Relay count (no unfair sudden increase).
- **Hunter Disconnect:**
  - Match ends immediately in `MATCH_ENDING` (`HunterLeft`). All remaining Survivors count as `Escaped (Interrupted)` and receive base participation + earned score rewards so nobody wastes 8 minutes.
- **Insufficient Players:** Matchmaking pauses at `Waiting for players (X/5)`. Players may roam the Lobby or enter a **Solo Training Ground** dummy mode while waiting.
- **AFK Detection:**
  - No movement/interaction/camera delta for `60s` → warning pulse + **AFK Crow/Moth** indicator above player (Hunter sees quiet ping after `90s` to prevent stalling/hiding forever).
  - No input for `150s` during Lobby queue → auto-unqueue.
  - No input for `180s` in active match → flagged AFK (receives `0` XP/currency).
- **Interrupted Match / Studio Shutdown:** `game:BindToClose()` flushes pending `DataService` dirty profiles within a `25s` budget; match state is never persisted across server restarts.

---

## 3. Survivor Gameplay

### 3.1 Core Verbs & Numerical Parameters
All exact numeric constants live in `ReplicatedStorage/Shared/Config.lua` and are cross-referenced in `BALANCE.md`.

| Parameter | Proposed Value | Design Rationale |
|---|---|---|
| Walk Speed | `11.5` st/s | Deliberate stealth pace; allows navigating tight indoor geometry comfortably |
| Sprint Speed | `16.0` st/s | Baseline chase speed (`100%` Survivor reference); leaves Fade Trails |
| Crouch Speed | `7.2` st/s | Quiet repositioning without feeling painfully sluggish |
| Downed Crawl Speed | `3.2` st/s | Allows reaching nearby barricades/cover without crossing half the map |
| Fade Trail Duration | `7.0` s | Long enough for Hunter to track fresh runners, short enough to reward losing LOS |
| Presence Heartbeat Start | `64` studs (standard) | Gives ~`3.5s` warning against an `18.2` st/s Hunter approaching in the open |
| Fast Vault Duration | `0.62` s | Rewards straight approach angle while sprinting |
| Medium Vault Duration | `0.90` s | Punishes shallow/angled vaults slightly |
| Slow Vault Duration | `1.40` s | Silent stealth option; risky under pressure |
| Barricade Drop Time | `0.35` s | Responsive emergency defense; triggers `1.5s` Hunter stun if intersecting |
| Barricade Vault (Survivor) | `0.78` s | Slightly slower than fast window vault |
| Solar Relay Manual Calibration | `75.0` s solo | Core pacing anchor (~`1.25 min` solo; matches 1v4 asymmetric genre standards) |
| Suncore Battery Boost | `+35%` (`26.25` s) | Huge time save justifying carrying risk and cross-map routing |
| Suncore Carry Speed | `14.8` st/s (`-7.5%`) | Meaningful tradeoff while remaining able to escape to a nearby vault |
| Pulse Check Interval | `8–14` s | Keeps calibration engaging without becoming a rhythm spam mini-game |
| Pulse Check Hit / Great / Miss | `+4%` / `+8%` / `-7%` + `2.0s` stall | Risk/reward skill expression; missed checks ping the Hunter |
| Healing (Self / Ally) | `16.0` s (ally), `24.0` s (self w/ kit) | Rewards grouping up safely; solo self-care is costly |
| Recovery (Downed self-cap) | `95%` (takes `30.4` s) | Prevents infinite self-pickup without perks while minimizing ally wait |
| Cage Rescue Duration | `1.2` s | Fast enough to contest; still interruptible by Hunter strike |
| Locker Enter / Exit | `0.65` s | Quick to commit, dangerous if Hunter saw you enter |
| Dawn Gate Unlock | `18.0` s (locked at 33/66/100%) | Prevents frustrating 99% resets; creates tense final-gate holds |
| Bleed-Out Timer (Downed) | `240` s | Eliminates indefinite slugging while allowing rescue plays |
| Capture Stage Duration | `60` s (Stage 1) + `60` s (Stage 2) | `120s` total; Stage 3 or 3rd capture = Eclipsed |
| Dawn Shield (Post-Rescue) | `10` s Endurance, `3` s Haste (`+12%`) | Strong anti-tunnel protection without granting invincibility |
| Hit Speed Burst (On Injury) | `1.8` s at `23.5` st/s | Lets injured Survivor break line of sight to start a real chase |

### 3.2 Camera Behavior
- **Perspective:** Third-person over-the-shoulder / free orbit (`11–14` stud default boom, clamped cleanly by spring-arm raycast so walls never clip or reveal behind solid geometry unfairly).
- **Sensitivity & FOV:** Base FOV `72°`; Sprint FOV smoothly eases to `78°`; Hit Burst briefly widens to `84°` for visceral feedback.
- **No Unfair Wall-Peeking:** Boom distance tightens immediately when pressed against walls. On mobile, touch-drag on the right half orbits smoothly.

### 3.3 Original Primary Objective: Solar Relays & Suncores
- **7 Dormant Solar Relays** spawn across distinct map quadrants (minimum `60` studs apart). **5 must reach 100%** to power the Dawn Gates.
- **8 Suncore Batteries** spawn inside medium-to-high-risk interior rooms (away from outer map corners).
- **Decision Space:**
  - *Safe/Quiet route:* Go straight to an outer Relay and manually calibrate (`75s`), staying alert for Pulse Checks.
  - *High-Reward/Risk route:* Run into a central landmark, grab a glowing Suncore (`14.8` st/s, soft hum, visible amber pack), deliver it to a contested Relay for an instant `+35%` burst (`48.75s` remaining if unassisted).
  - *Co-op Calibration:* 2 Survivors = `1.70×` total speed (`~44.1s`); 3 Survivors = `2.25×` (`~33.3s`). Diminishing returns punish 4-stacking one Relay.
  - *Hunter Disruption:* Hunter can kick a partially charged Relay (`1.8s` action) causing an instant `-5%` drop and `-0.25%/s` decay until a Survivor touches it again (never drops below `0%`). Max `8` kicks per Relay prevents infinite stall games.

### 3.4 Health States
```
HEALTHY (2 hits to down)
  ──[basic/special hit]──► INJURED (audible whimpers, amber/crimson blood droplets every 2s, 1 hit to down)
INJURED
  ──[hit w/ Dawn Shield or Endurance]──► DEEP_WOUND (18s mend timer, stops while running/chased; 0s = DOWNED)
  ──[normal hit]────────────────────────► DOWNED (crawl at 3.2 st/s, 240s bleed-out, can be Captured)
DOWNED
  ──[Hunter pickup]────────────────────► CARRIED ──[Cage]──► CAPTURED (Stage 1 → 2 → 3 ECLIPSED)
```

### 3.5 Hiding, Traversal & Team Communication
- **Wardrobes / Tall Cabinets (`Hiding`):** Enter in `0.65s`. Mutes whimpers & hides Aura from general tracking, but Hunter can open occupied cabinet to **instant-grab** the Survivor. Sitting inside `> 45s` attracts AFK moths.
- **Traversal:** Vault Windows (never breakable; blocked for `18s` only to the *same* Survivor who vaults it `3` times in a `30s` chase — anti-infinite loop **Window Seal**). Timber Barricades (one-time drop, breakable by Hunter in `2.6s`).
- **Quick Team Communication (No Toxic Chat Required):** Contextual quick-ping wheel (`4` options: *I'm calibrating!*, *Going for rescue!*, *Hunter on me!*, *Need healing!*) sends an icon + subtle directional chime to alive teammates only (`4s` cooldown).

---

## 4. Hunter Gameplay

### 4.1 Perspective & Movement
- **Perspective:** **First-person** (FOV `82°`, locked yaw/pitch mouse/touch/stick look) for immersive predation and natural blind-spot counterplay when Survivors crouch low or juke around barricades.
- **Speed & Weight:** Higher base speed (`17.6–18.6` st/s) with deliberate turning momentum and distinct weapon sway/bob.
- **Bloodlust Escalation (Anti-Infinite Loop):** Maintaining active chase without breaking LOS or hitting/breaking a barricade grants:
  - Tier 1 (`15s`): `+0.8` st/s (`+4.4%`)
  - Tier 2 (`27s`): `+1.5` st/s (`+8.2%`)
  - Resets immediately upon hitting a Survivor, breaking a Barricade, or losing chase for `4s`.

### 4.2 Combat Timing (Basic Attack)
- **Quick Strike:** Tap Attack → `0.18s` wind-up → `0.12s` active arc (`8.5` studs, `70°` cone) → hit/miss recovery.
- **Lunge Strike:** Hold Attack (up to `0.50s` at `25.5` st/s) → automatically releases at hit contact or `0.50s`.
- **Attack Recovery:**
  - *Successful Hit:* `2.6s` wipe/recovery (`5.0` st/s walk during wipe).
  - *Missed Swing:* `1.5s` recovery (`8.5` st/s walk during recovery).
- **Pickup / Carry / Cage:**
  - Pickup Downed Survivor: `2.4s` lock (Hunter vulnerable to flash/flare stun during pickup).
  - Carry Speed: `15.4` st/s (Wiggle meter fills in `16.0s` of struggling; at `100%` Survivor breaks free with `1.5s` Hunter stun).
  - Cage Placement: `1.5s` lock.

### 4.3 Tracking & Detection
- **Fade Trails:** Sprinting Survivors leave faint glowing amber footprints/wisps visible only to the Hunter for `7.0s`.
- **Noise Pings:** Fast vaults while in chase, dropped barricades, missed Pulse Checks, completed Relays, and rushed cabinet entries emit a `2.5s` radial world ring visible through walls.
- **Aura Reads:** Triggered cleanly by perks, powers, downed/captured silhouettes, and Gate powering.

### 4.4 Explicit Anti-Frustration Safeguards
| Problem | Concrete Mechanic | Numeric Rule |
|---|---|---|
| **Camping** | **Eclipse Ward** self-rescue meter | Fills in `12s` when Hunter stays `< 28` studs from occupied Cage without another Survivor `< 32` studs or active chase. Grants `100%` self-release + Dawn Shield. |
| **Tunneling** | **Dawn Shield** post-rescue buff | `10s` Endurance + `3s` Haste (`+12%`) + `6s` hidden Fade Trails & blood suppression on rescue. |
| **Infinite Loops** | **Window Seal** + **Bloodlust** | Vaulting same window `3×` in `30s` seals it for that Survivor for `18s`. Bloodlust Tier 1 at `15s` / Tier 2 at `27s`. |
| **Unavoidable Damage** | Mandatory wind-up & telegraphs | All ranged/dash powers have `≥ 0.35s` audio+visual anticipation before active hit frames; `0.15s` grace window prevents point-blank instant dash hits. |
| **Excessive CC** | Diminishing Stun & Hinder Cap | Max Hindered cap is `-25%`. Survivor stun/snare never removes basic vaulting after `1.5s`. Hunter cannot be chain-stunned within `2.0s` after stun recovery. |
| **Unfair Ability Combos** | Single-source perk stacking rules | Haste/Repair/Heal modifiers obey hard global caps defined in `BALANCE.md`. Power cooldowns never reduce below `60%` of base. |
| **Snowballing** | Comeback pacing | Capturing a survivor does *not* regress relays. When `1` Survivor left, **Sunwell Shaft** opens automatically. Carry wiggle caps at `16.0s`. |
| **Stalling / Holding Hostage** | **AFK Moths** + **Midnight Collapse** + **Kick Cap** | Hidden/AFK Survivors get revealed at `90s`; `120s` Collapse ends Endgame decisively; max `8` kicks per Relay prevents infinite 3-gen stalemates. |

---

## 5. MVP vs. Initial Release (v1.0) vs. Post-Launch Scope

| Tier | Characters | Maps | Systems |
|---|---|---|---|
| **MVP (Playable Vertical Slice — Phase 8)** | 1 Hunter (*The Bellman*), 1 Survivor (*Clara Vance* archetype, generic rig) | 1 Greybox test map | Core 1v4 loop, Relays + Suncores, basic combat, Barricades/Vaults, Cages, Dawn Gates, basic HUD |
| **Initial Release v1.0 (Phase 15)** | 3 Hunters, 5 Survivors | 3 Maps (*Ashwood Belfry*, *Mirehaven Pier*, *Vesper Conservatory*) | Full 15+15 Perks, 6 Items, Progression, DataStore persistence, Mobile/Console/PC support, Audio/VFX polish |
| **Post-Launch Expansions** | Additional Hunters/Survivors (data-driven drops) | Seasonal map variants + new landmarks | Ranked/Seasonal rewards, Spectator replays, Clan/Party queues, Event cosmetics |
