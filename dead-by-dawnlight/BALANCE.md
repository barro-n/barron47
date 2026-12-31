# Dead by Dawnlight — Balance, Perks, Items & Mathematical Model

> **Document Version:** 1.0  
> **Data Modules:** `Config.lua`, `Perks.lua`, `Items.lua`  
> **Tuning Note:** Values marked **[ESTIMATE]** are analytical baseline targets for Phase 1–8. Values marked **[PLAYTEST]** require empirical telemetry adjustments in Phase 15.

---

## 1. Loadout Rules & Restrictions
- **Slots per Player:**
  - **Survivors:** `4` Perk Slots + `1` Active Item Slot (`0` addons at v1.0 to keep economy clean; item modifiers are handled via rarity tiers & perks).
  - **Hunters:** `4` Perk Slots + `0` Item Slots (powers are intrinsic; power feel stays consistent and readable).
- **Duplicate Rule:** Cannot equip the same perk twice.
- **Exhaustion Rule:** Only **1** `Exhaustion` perk may be active on cooldown at a time; triggering any Exhaustion perk puts all Exhaustion perks on a shared cooldown (`40s` base). Exhaustion only recovers while **not sprinting**.
- **Unlocking:** Character signature perks start unlocked on their owning character. Reaching **Character Mastery Level 5** unlocks those 3 perks for *all* characters in that role. Generic perks unlock via Account Level or Amber Shards.
- **Rarity Tiers (Cosmetic/Label clarity for v1.0; no P2W stat inflation):** `Common`, `Uncommon`, `Rare`, `Signature`.
- **Global Stacking Caps (Anti-Abuse):**
  - Survivor **Haste** max bonus: `+30%` total (except brief Hit Speed Burst override).
  - Survivor **Repair/Calibration** max bonus: `+45%` total additive from perks/items.
  - Survivor **Heal Speed** max bonus: `+60%` total additive.
  - Hunter **Hindered** on Survivor max penalty: `-25%` total (cannot stack multiplicatively to freeze players).
  - Hunter **Power Cooldown** minimum floor: `60%` of base cooldown.
  - **Priority:** `Hit Speed Burst` overrides both Haste and Hindered for its `1.8s` duration.

---

## 2. Survivor Perks Catalog (15 Launch Perks)

| # | ID | Name | Source / Rarity | Exact Effect & Numerical Values | Activation / Limitation | Balance Concern |
|---|---|---|---|---|---|---|
| 1 | `steady_calibration` | Steady Calibration | Clara (Signature) | Pulse Check success zone `+25%` wider; Great check `+2%` bonus progress (total `+10%`). | Passive while calibrating. | Watch synergy with `Precision Toolkit`. |
| 2 | `grid_sense` | Grid Sense | Clara (Signature) | Reveals Auras of `2` closest dormant Solar Relays within `90` studs. | Always active while Healthy. | Minimal; pure QOL/info. |
| 3 | `spare_fuse` | Spare Fuse | Clara (Signature) | Suncore carry penalty reduced (`-7.5%` → `-2.5%`); slotting grants `+40%` instead of `+35%`. | Active while carrying Suncore. | Caps fast-rush if 4 stacks bring it; only 8 cores exist. |
| 4 | `triage_hands` | Triage Hands | Malik (Signature) | Heal allies `+30%` faster (`12.3s` base); hides healing Aura from Hunter tracking perks. | Active while healing an ally. | Combined with `Med-Satchel`, heals in `~9.5s` — verify cap. |
| 5 | `beacon_call` | Beacon Call | Malik (Signature) | See Auras of Injured/Downed allies within `120` studs; global range for Captured allies. | Always active. | Strong solo-queue equalizer. |
| 6 | `borrowed_dawn` | Borrowed Dawn | Malik (Signature) | Rescued ally gains `14s` Dawn Shield (vs `10s`); rescuer gains `+10%` Haste for `3.0s`. | On completing Cage rescue. | Cannot stack duration with itself on multi-rescues. |
| 7 | `second_wind` | Second Wind | Jun (Signature) | After standing still/crouched `2.0s`, sprinting triggers **`+22%` Haste (`19.5` st/s)** for `3.0s`. | **Exhaustion (`40s`).** | Best chase perk; watch map loops on open maps. |
| 8 | `clean_vault` | Clean Vault | Jun (Signature) | Fast vaults `15%` faster (`0.53s` vs `0.62s`); hides Fade Trails for `1.5s` after vault. | `30s` cooldown per trigger. | Check latency hit registration during fast vaults. |
| 9 | `ghost_step` | Ghost Step | Jun (Signature) | Fade Trails expire `2.5s` faster (`4.5s` vs `7.0s`). | Passive. | Strong indoors; fair outdoors. |
| 10 | `quiet_study` | Quiet Study | Elena (Signature) | Crouch speed `+20%` (`8.64` st/s); cabinet enter/exit noise `-70%`. | Passive. | Safe stealth option; low chase impact. |
| 11 | `keen_eye` | Keen Eye | Elena (Signature) | Hunter Aura revealed for `4.0s` when kicking a Relay or entering `< 36` studs while crouched. | `25s` cooldown. | Prevents surprise ambushes reliably. |
| 12 | `breadcrumb` | Breadcrumb | Elena (Signature) | While calibrating, alive allies see Relay exact % icon globally. | Active while calibrating. | Purely coordinates solo players. |
| 13 | `iron_shoulder` | Iron Shoulder | Tomasz (Signature) | Hit taken while Healthy `< 18` studs from Injured/Carried ally gives **`2.8s` burst** & allies `+8%` Haste (`3.0s`). | Protection hit only. | Rewards selfless body-blocking. |
| 14 | `watchmans_grit` | Watchman's Grit | Tomasz (Signature) | Wiggle speed `+25%` (`12.8s` break-free vs `16.0s`). | Active while Carried. | Check corner Cage dead-zones. |
| 15 | `decoy_flare` | Decoy Flare | Tomasz (Signature) | Crouched beside obstacle: place flare creating fake Hunter noise ping after `4.0s`. | `60s` cooldown. | Cannot trigger inside Gates. |

---

## 3. Hunter Perks Catalog (15 Launch Perks)

| # | ID | Name | Source / Rarity | Exact Effect & Numerical Values | Activation / Limitation | Balance Concern |
|---|---|---|---|---|---|---|
| 1 | `resonant_echo` | Resonant Echo | Bellman (Signature) | Kicking a Relay triggers `+3%` extra regression (`-8%` base) and reveals nearby Survivors within `16` studs for `2.5s`. | `30s` cooldown. | Respects max 8 kicks/Relay. |
| 2 | `heavy_shackles` | Heavy Shackles | Bellman (Signature) | Survivors within `20` studs of a Captured ally suffer `-15%` heal speed. | Passive. | Does not accelerate camp timer. |
| 3 | `toll_mastery` | Toll Mastery | Bellman (Signature) | Missed Pulse Checks anywhere on map reveal the offender's Aura for `3.0s`. | On missed Pulse Check. | Punishes rushing; gentle on veterans. |
| 4 | `lantern_sweep` | Lantern Sweep | Lantern Keeper (Signature) | On capturing a Survivor, reveal all Survivors `> 80` studs away for `3.5s`. | On Cage capture. | Encourages *leaving* the Cage (anti-camp!). |
| 5 | `shadow_snuff` | Shadow Snuff | Lantern Keeper (Signature) | Reduces Presence Radius by `8` studs (`64→56`, `48→40`). | Passive. | Strong on foggy maps; verify heartbeat fairness. |
| 6 | `wasted_wick` | Wasted Wick | Lantern Keeper (Signature) | Survivors who fail to disarm or step in a Snare/power suffer `+10%` slower calibration for `20s`. | Triggered by power hit. | Mild slowdown, non-stacking. |
| 7 | `tempo_surge` | Tempo Surge | Choreographer (Signature) | After Downing a Survivor, Hunter gains `+8%` Haste (`~19.7` st/s) for `6.0s`. | `25s` cooldown. | Helps pivot away from down to next objective. |
| 8 | `curtain_call` | Curtain Call | Choreographer (Signature) | Breaking a Barricade or vaulting a window is `15%` faster (`2.21s` / `1.45s`). | Passive. | Very solid chase QoL. |
| 9 | `final_bow` | Final Bow | Choreographer (Signature) | During **Midnight Collapse**, Dawn Gate progress slows by `-25%` (`24.0s` open) and attack miss recovery `-20%`. | Collapse phase only. | Watch extreme endgame stalling. |
| 10 | `hunters_instinct` | Hunter's Instinct | Generic (Common) | Match start: reveals the `2` farthest Relays and faintly pings any Survivor within `18` studs of them for `4.0s`. | Once at match start. | Accelerates slow early game. |
| 11 | `swift_wipe` | Swift Wipe | Generic (Uncommon) | Basic attack hit recovery `-15%` (`2.6s` → `2.21s`). | Always active. | Strong on *all* Hunters; monitor pick rate. |
| 12 | `bitter_grasp` | Bitter Grasp | Generic (Uncommon) | Carry speed `+10%` (`15.4` → `16.9` st/s); reduces Survivor wiggle effectiveness by `-15%`. | Active while Carrying. | Don't exceed `18s` break-free cap. |
| 13 | `dusk_seal` | Dusk Seal | Generic (Rare) | When a Relay finishes, the nearest incomplete Relay is blocked from calibration for `18s`. | Triggers on Relay completion (`4×` max). | Keeps pacing crisp without permanent lock. |
| 14 | `blood_lantern` | Blood Lantern | Generic (Rare) | Injured Survivors leave brighter blood trails visible up to `24` studs (vs `14`). | Passive. | Aids mobile Hunter visibility. |
| 15 | `relentless_pace` | Relentless Pace | Generic (Rare) | Bloodlust Tier 1 triggers `3s` sooner (`12s` instead of `15s`). | Active chase only. | Verify against strong loops; test on *Choreographer*. |

---

## 4. Survivor Items Catalog (6 Launch Items)

| # | ID | Name | Charges / Duration | Exact Effect | Limitations | Balance Concern |
|---|---|---|---|---|---|---|
| 1 | `field_medkit` | Field Med-Kit | `2` Self-Heals (`32` charge) | Allows self-healing (`24s` each) or heals allies `+20%` faster (`13.3s`). | Consumed at `0` charges. | Prevents endless solo sustain. |
| 2 | `precision_toolkit` | Precision Toolkit | `20` s boost charge | Increases calibration speed by **`+25%`** while held/activated. | `+30%` more Pulse Check frequency while active. | Combined w/ Clara perks, watch max `+45%` cap. |
| 3 | `flare_torch` | Flare Torch | `3` charges (`1.8s` beam) | Shine at Hunter's face (`22`-stud cone) to blind & stun for `2.2s` (can force drop during `2.4s` Pickup!). | `2.0s` cooldown between bursts; immune `2.0s` post-stun. | High skill rescue tool; must have clear cone. |
| 4 | `smoke_ampoule` | Smoke Ampoule | `2` charges | Shatter at feet to spawn a `12`-stud thick fog cloud for `6.0s`, masking Fade Trails & LOS. | Blocks teammate sight inside cloud too. | Great escape tool on open maps. |
| 5 | `compass_charm` | Compass Charm | Passive (`1` match) | Soft directional dial points toward nearest unlit Relay (`<110` studs) or active Suncore (`<75` studs). | Emits soft click when facing Hunter `< 40` studs. | Best beginner item. |
| 6 | `adrenaline_vial` | Adrenaline Vial | `1` instant charge | Consume (`0.9s` lock) for instant **`+18%` Haste (`3.5s`)** & clears `Hindered`. | Cannot use while Downed/Captured; triggers `20s` Exhaustion. | Clutch emergency chase saver. |

---

## 5. Data-Driven Implementation Pattern
All perks and items are declared as typed Luau dictionary entries inside `ReplicatedStorage/Shared/Data/Perks.lua` and `Items.lua`. Core systems (`ObjectiveService`, `CombatService`, `MovementController`, `DamageService`) **never** hardcode perk names—instead they query `PerkService:GetModifier(player, statKey, context)`:
```lua
-- Example additive capped query
local speedMult = 1 + math.clamp(PerkService:GetAdditiveSum(player, "CalibrationSpeedBonus"), 0, Config.Caps.MaxCalibrationBonus)
```
This ensures adding Perk #16 or Item #7 requires **zero edits** to core services.

---

## 6. Mathematical Balance Model

### 6.1 Core Time Benchmarks [ESTIMATE]
- **Hunter closing a `24`-stud gap (open ground, `18.2` vs `16.0` st/s):**
  - Speed differential = `2.2` st/s → Time to close = `24 / 2.2 = 10.9s` (`~13.8s` against *Lantern Keeper* lit).
- **Survivor Hit Burst separation:**
  - `1.8s × (23.5 - 5.0)` during `2.6s` wipe = `33.3` studs immediate burst + `0.8s × (16.0 - 5.0) = 8.8` studs → **`42.1` studs** total space created!
  - Time to re-close `42.1` studs open = `~19.1s`.
- **Single Chase Budget (2 hits to down, average 1 Barricade drop/break):**
  - Approach (`~11s`) + Hit 1 & Burst (`2.6s` wipe) + Re-chase w/ 1 Barricade (`~16s` + `2.6s` break) + Hit 2 = **`~36–48s` average chase** against competent Survivors.
- **Map Traversal Time (across `280`-stud diagonal = `~396` studs corner-to-corner, `~220` studs landmark-to-landmark):**
  - Survivor sprint: `~13.8s` landmark-to-landmark.
  - Hunter walk: `~12.1s` landmark-to-landmark (`~5.8s` *Choreographer* w/ 3 dashes).

### 6.2 Team Objective Math vs. Hunter Pressure
- **Best-Case 4-Survivor Split (Zero Hunter Pressure):**
  - 3 Survivors solo 3 Relays (`75s` manual; `~49s` w/ Suncore) + 1 fetches Suncore → First 3 Relays pop around **`0:55–1:15`**.
  - Total 5 Relays uncontested = **`~2:10–2:40`**.
- **Realistic Match (1 chased, 1 rescuing/healing, 2 on Relays):**
  - First down at `0:45`, first Cage at `1:00`.
  - 2 Survivors pop 2 Relays at `1:15–1:30`.
  - Mid-game rescues & rotations slow progress to ~`1 Relay per 85–110s` → 5th Relay at **`6:30–8:30`**.
  - Dawn Gate (`18s`) + Endgame rescues/escapes → **Average Match Duration: `8:30–10:30` [TARGET]**.

### 6.3 Target Outcome Distribution [PLAYTEST]
- **Overall Expected Outcomes:** Average `2.1` Survivors escaped / `1.9` Eclipsed per match (`~48–52%` Hunter kill rate).
- **New Players (Solo):** Slightly favors Hunter (`~58%` kill rate) until Survivors learn Heartbeat/Barricade basics.
- **Coordinated 4-Stack (Experienced):** Slightly favors Survivors (`~40–45%` kill rate) — acceptable at high MMR without punishing solo queues.
- **Mobile Players:** Aim assist on melee lunge & auto-orient vault prompts narrow desktop gap to `< 5%` win-rate variance.

### 6.4 Hypothetical Match Walkthrough & Risk Audit
- *Scenario A — Fast Suncore Rush:* Clara (`Spare Fuse`) + 2 allies grab 3 inner Suncores immediately. Risk: 3 Relays pop by `1:10`. **Mitigation:** `Hunters Instinct` gives immediate early ping, and inner Suncores sit along central high-visibility lanes where the Hunter patrols first.
- *Scenario B — Infinite Barricade Chain:* Skilled Jun chains 2 nearby vaults + 1 Barricade. Risk: `>90s` chase. **Mitigation:** Map generation guarantees minimum `28`-stud separation between major Barricades and `Window Seal` blocks the 4th vault within `30s`.
- *Scenario C — Endgame Gate Standoff:* 1 Survivor stands inside open Dawn Gate taunting. **Mitigation:** `Midnight Collapse` (`120s`) forces exit; Hunter gets hit-knockout edge toward exit zone.
