# Dead by Dawnlight — Character Roster Specification

> **Document Version:** 1.0  
> **Scope:** 3 Launch Hunters + 5 Launch Survivors  
> **Data Source:** `ReplicatedStorage/Shared/Data/Characters.lua`  
> **Design Constraint:** All powers use reliable Roblox-native queries (sphere/box casts, raycasts, server-timed state transitions) — no fragile ragdolls, custom physics vehicles, or complex AI minions.

---

## 1. Hunters (3 Launch Roster)

### 1.1 The Bellman (`bellman`)
- **Appearance:** Tall (`8.2` studs), hunched gothic warden in a tattered soot-black cassock draped with oxidized bronze chains. A cracked iron belfry lantern hangs over his chest where his face should be, glowing harsh ember-orange. Heavy leather gauntlets and brass shoulder plates create an unmistakable broad-shouldered silhouette in fog.
- **Backstory:** Once the bell-ringer of Ashwood Belfry who refused to stop ringing during the great eclipse of 1894. When the morning never came, his bronze bell fused to his marrow—now every toll hunts the living.
- **Gameplay Archetype:** **Pursuit / Area Control** (Beginner-friendly flagship Hunter; ideal MVP implementation).
- **Primary Weapon:** **Iron Clapper Mace** (heavy single-hand bronze pendulum club).
- **Unique Power — *Toll of Dread*:**
  - *Activation:* Hold Ability (`0.65s` charge, slows Hunter to `12.5` st/s with rising bronze chime telegraph), release to emit a `42`-stud forward sonic shockwave (`12`-stud width, `5`-stud height, blocked by solid full-height walls but passes through low cover and vaults).
  - *Effect:* Survivors hit suffer **Aura Reveal** for `3.0s`, **Deafened** (muffled audio) for `3.5s`, and **Hindered `-15%`** for `2.5s`.
  - *Cooldown:* `18.0s` (begins on release).
  - *Cancel:* Canceling during charge drops cooldown to `4.0s`.
- **Secondary Mechanic — *Resonant Mark*:**
  - Survivors currently marked by *Toll of Dread* emit a subtle bronze ringing pulse every `1.0s` that makes their next vault `0.15s` slower (`+15%` duration).
- **Passive Ability — *Heavy Knell*:**
  - Kicking a Solar Relay creates a bonus **-2% shock drop** (total `-7%` instead of `-5%`) and plays a map-wide low bell echo.
- **Strengths:** Reliable mid-range anti-looping, strong information gain, punishing against grouped Survivors, easy to pick up.
- **Weaknesses:** Telegraphed charge slows him down, countered by full-height walls and tight corners, large visible silhouette.
- **Counterplay:** Break LOS behind stone pillars or walls as the bell chime rises; crouch low behind cover to dodge the cone; split up across opposite Relays so one sonic wave only catches a single player.
- **Difficulty:** Low (★☆☆)
- **Proposed Statistics:**
  - Base Speed: `18.2` st/s (`113.75%`)
  - Presence Radius: `64` studs
  - Height: `8.2` studs
  - Attack Lunge: `0.50s` @ `25.5` st/s
  - Wipe Recovery: `2.6s` | Miss Recovery: `1.5s`
- **Animation Requirements:** Heavy idle sway, stride, lunge overhead swing, mace wipe, kick stomp, bell raise/charge loop, bell strike release, stun recoil, pickup, carry walk, cage slam.
- **Sound Requirements:** Distant iron chain rattle, heavy bootsteps, rising resonant bell charge (`0.65s`), deep shockwave boom, mace impact thud, muffled ringing overlay on affected Survivors.
- **Implementation Complexity:** **Low** (1 forward box/sweep query + debuff application + client ring VFX).

---

### 1.2 The Lantern Keeper (`lantern_keeper`)
- **Appearance:** Slender, elongated watchman (`8.6` studs) wearing a weathered oilskin stormcoat, wide-brimmed sou'wester hat, and driftwood barnacle trim. Carries a crooked iron **Gaff Hook** and a swinging glass storm lantern whose flame shifts from pale gold (lit) to cold ash-smoke (snuffed).
- **Backstory:** Keeper of Mirehaven Pier who guided fishing trawlers through black fog—until a storm swallowed the harbor and he began extinguishing every lantern that wasn't his own.
- **Gameplay Archetype:** **Stealth / Ambush / Map Pressure** (Trap-and-stalk tactical Hunter).
- **Primary Weapon:** **Wicked Gaff Hook**.
- **Unique Power — *Snuffed Wick*:**
  - *Toggle (`1.2s` snuff / `1.8s` relight):* Drops lantern flame. While **Wickless**:
    - Presence Radius shrinks from `48` → `12` studs.
    - Movement speed increases from `17.6` → `19.2` st/s.
    - Silhouette gains translucent smoke shimmer (`65%` transparency past `20` studs).
    - **Restriction:** Cannot attack or pick up while Wickless; must relight first (`1.8s` visible orange flare + metallic striker sound, slowed to `11.0` st/s during relight).
- **Secondary Mechanic — *Ember Snare*:**
  - Carries up to **`4` active Ember Snares** (placing a 5th destroys the oldest). Placement time: `1.6s`.
  - When a Survivor steps within `4.5` studs of an armed snare: flares amber, deals **no damage**, triggers an **alert ping**, applies **Hindered `-20%`** for `3.0s`, and reveals the Survivor's Aura for `4.0s`.
  - Survivors can **crouch-disarm** an Ember Snare in `1.8s` without triggering it.
- **Passive Ability — *Dim Harbor*:**
  - Base Presence Radius while lit is already tighter (`48` studs instead of `64`).
- **Strengths:** Exceptional ambush potential, terrifying map pressure around chokepoints and Suncores, rewards patient macro play.
- **Weaknesses:** Slowest base chase speed when lit (`17.6` st/s), relight delay gives alert Survivors head starts, Snares can be disarmed cleanly.
- **Counterplay:** Always visually scan dark doorways for faint amber embers before sprinting; listen for the metallic *clink-whoosh* of relighting; disarm snares near unlit Relays while crouched; look around actively while calibrating.
- **Difficulty:** Medium (★★☆)
- **Proposed Statistics:**
  - Base Speed (Lit): `17.6` st/s (`110%`)
  - Stealth Speed (Wickless): `19.2` st/s (`120%`)
  - Presence Radius: `48` studs (Lit) / `12` studs (Wickless)
  - Height: `8.6` studs
  - Snare Limit: `4` active
- **Animation Requirements:** Lantern-held stride, hunched Wickless stalk, striker relight flick, crouch-place snare, gaff hook sweep, hook wipe, stun recoil, carry/cage.
- **Sound Requirements:** Subtle creaking oilskin, metallic flint striker on relight, soft ember hiss on snare trigger, muffled water-logged boots.
- **Implementation Complexity:** **Medium** (stateful toggle + transparent shader/part fade + max-4 ground trap array with server overlap checks).

---

### 1.3 The Choreographer (`choreographer`)
- **Appearance:** Eerie porcelain-and-brass clockwork automaton (`8.0` studs) dressed in frayed burgundy stage velvet, delicate exposed clock gears spinning slowly in the torso, cracked mask face with subtle painted eyes, and a slender curved **Brass Scythe-Blade** grafted to the right forearm.
- **Backstory:** Centerpiece performer of Vesper Conservatory's grand gala. Wound too tightly on the night the estate fell silent, it still dances through the glasshouses, demanding every guest hit their mark.
- **Gameplay Archetype:** **High-Mobility Dash / Anti-Loop** (High skill-cap aggressive Hunter).
- **Primary Weapon:** **Brass Scythe-Blade**.
- **Unique Power — *Clockwork Waltz*:**
  - Holds **`3` Dash Tokens** (each regenerates in `6.5s`).
  - *Activation:* Press Ability to execute a `0.35s` telegraph wind-up (gears lock + violin screech), then dash straight along aim direction: `22` studs at `38` st/s over `0.58s`.
  - *Chain Window:* After a dash stops, a **`1.1s` turn-chain window** opens (slowed to `8.0` st/s) allowing the player to re-aim and spend another token immediately.
  - *Hit Rule:* Cannot damage during the first `0.15s` of dash (prevents point-blank unavoidable hits). Hitting a Survivor inflicts normal damage (1 health state) and immediately ends the chain with `2.8s` wipe recovery.
  - *Wall Collide:* Colliding head-on with solid geometry halts the dash smoothly and imposes a `0.6s` mini-stumble.
- **Secondary Mechanic — *Encore Momentum*:**
  - Completing a dash without hitting a Survivor or wall grants a brief `+10%` turn smoothness on the next chained token.
- **Passive Ability — *Ticking Cadence*:**
  - Audible faint clockwork ticking plays inside the Presence Radius (`64` studs), speeding up slightly when `3` tokens are full.
- **Strengths:** Unmatched map traversal, shuts down open corridors and wide transitions, exhilarating skill expression.
- **Weaknesses:** Steep learning curve, sharp corners and windows break straight dash lines, whiffing 3 tokens leaves long downtime (`19.5s` full refill).
- **Counterplay:** Bait the first dash beside a pillar or vault window, step perpendicular during the `0.35s` violin telegraph, play tight interior loops rather than long straight hallways.
- **Difficulty:** High (★★★)
- **Proposed Statistics:**
  - Base Speed: `18.4` st/s (`115%`)
  - Dash Speed: `38.0` st/s (`22` studs / `0.58s`)
  - Presence Radius: `64` studs
  - Height: `8.0` studs
  - Token Max / Regen: `3` / `6.5s` each
- **Animation Requirements:** Rigid graceful idle, sweeping waltz stride, spring wind-up pose, horizontal spin-dash blur pose, chain pause pirouette, scythe slash, gear-jam stumble, pickup/carry/cage.
- **Sound Requirements:** Delicate brass ticking, sharp bow-on-string telegraph screech, spinning gear whoosh, crisp porcelain chime on stun, sweeping blade cut.
- **Implementation Complexity:** **Medium-High** (authoritative linear sweep raycast validation for dash + token queue + collision clamping).

---

## 2. Survivors (5 Launch Roster)

> **Design Note:** All Survivors share the exact same base physical hitbox, height (`5.6` studs), health states, and movement speeds. Each Survivor brings **3 signature starting perks** (automatically unlocked on that character and teachable/shared across other Survivors once reaching Character Mastery Level 5 — keeping progression exciting without locking power behind paywalls).

### 2.1 Clara Vance (`clara_vance`) — *Lantern Technician*
- **Appearance:** Practical olive utility jacket with brass buckle pockets, dark denim trousers, rolled sleeves, short chestnut ponytail, leather satchel carrying tiny glass lenses.
- **Backstory:** Municipal electrical inspector called to repair a dead grid near Ashwood the evening the sky stayed dark.
- **Gameplay Identity:** **Objective Specialist / Efficiency Lead.**
- **Signature Perks:**
  1. `Steady Calibration` — Pulse Check success zone is `+25%` wider; Great checks grant `+2%` extra progress.
  2. `Grid Sense` — Reveals the Aura of the **2 closest** dormant Solar Relays within `90` studs (always on while healthy).
  3. `Spare Fuse` — When carrying a Suncore Battery, movement penalty drops from `-7.5%` to `-2.5%` and slotting grants `+40%` instead of `+35%`.
- **Strengths:** Accelerates early game, minimizes missed Pulse Checks, maximizes Suncore value.
- **Weaknesses:** No built-in chase escape or self-defense perks; prime tunnel target for smart Hunters.
- **Intended Playstyle:** Scout Suncores early, chain fast Relays, hand off chases to team runners.

### 2.2 Malik Osei (`malik_osei`) — *Field Medic*
- **Appearance:** Deep teal rainbreaker with white cross-stitch reflector stripes, worn medical sling bag, dark joggers, short cropped hair, glowing warm wrist-lantern.
- **Backstory:** Night-shift paramedic who followed an emergency flare across Mirehaven Pier and ended up locked inside the fog.
- **Gameplay Identity:** **Altruism / Healer & Rescuer.**
- **Signature Perks:**
  1. `Triage Hands` — Healing allies is `+30%` faster (`12.3s` instead of `16.0s`) and reveals the healer/patient Aura to *no one*.
  2. `Beacon Call` — Reveals Auras of Injured or Downed allies within `120` studs (global range when someone is Captured).
  3. `Borrowed Dawn` — Rescuing an ally extends their **Dawn Shield** Endurance from `10s` → `14s` and grants the rescuer `+10%` Haste for `3.0s`.
- **Strengths:** Single-handedly reverses Hunter momentum, sustains late-game team health, enables safe endgame unhooks.
- **Weaknesses:** Encourages heroic risk-taking; slower solo objective contribution.
- **Intended Playstyle:** Track injured teammates, reset health states rapidly, anchor safe rescues.

### 2.3 Jun Park (`jun_park`) — *Urban Runner*
- **Appearance:** Sleek charcoal windbreaker with crimson trim, fingerless gloves, lightweight high-top sneakers, athletic tapered pants, messy dark hair.
- **Backstory:** Rooftop courier and parkour runner who slipped past Vesper's iron gates seeking shelter from a sudden eclipse storm.
- **Gameplay Identity:** **Chase Specialist / Distractor.**
- **Signature Perks:**
  1. `Second Wind` — *Exhaustion (`40s`):* Starting a sprint after standing still or crouching for `2.0s` grants **`+22%` Haste (`19.5` st/s)** for `3.0s`.
  2. `Clean Vault` — Fast vaults are `15%` quicker (`0.53s` instead of `0.62s`) and grant `+1.5s` brief trail suppression once per `30s`.
  3. `Ghost Step` — Fade Trails expire `2.5s` faster (`4.5s` instead of `7.0s`).
- **Strengths:** Wastes huge amounts of Hunter time, excels around tight vault chains, forgiving escape tool.
- **Weaknesses:** Minimal team utility if left unchased; over-reliance on Exhaustion perks leaves gaps when caught off cooldown.
- **Intended Playstyle:** Draw Hunter attention away from Relays, chain vaults cleanly, break LOS abruptly.

### 2.4 Elena Morales (`elena_morales`) — *Archivist*
- **Appearance:** Structured burgundy tweed coat over cream turtleneck, round brass spectacles, satchel stuffed with rolled maps, dark ankle boots.
- **Backstory:** Folklore historian obsessed with old solstice architecture; she brought her sketches to Ashwood expecting ruins, not a living prison.
- **Gameplay Identity:** **Stealth / Information Broker.**
- **Signature Perks:**
  1. `Quiet Study` — Crouching movement speed increased by `+20%` (`8.64` st/s) and cabinet enter/exit noise reduced by `70%`.
  2. `Keen Eye` — Whenever the Hunter kicks a Relay or enters within `36` studs while you are crouched, the Hunter's Aura is revealed to you for `4.0s` (`25s` cooldown).
  3. `Breadcrumb` — Team Aura visibility: while calibrating a Relay, all alive teammates see that Relay's exact progress percentage color-coded at any range.
- **Strengths:** Superb survival odds, prevents ambush surprises, coordinates solo-queue teams implicitly without voice chat.
- **Weaknesses:** Weaker in raw open chases than Jun; excessive hiding hurts team Relay pace if misplayed.
- **Intended Playstyle:** Track Hunter rotation, slip onto abandoned Relays immediately after Hunter leaves, relay silent intel.

### 2.5 Tomasz Nowak (`tomasz_nowak`) — *Night Watchman*
- **Appearance:** Broad-shouldered navy security parka with brass buttons, worn leather belt, sturdy steel-toe boots, short grey-streaked beard, weathered cap.
- **Backstory:** Veteran harbor security guard who stood his post when the tide turned black and now refuses to leave anyone behind.
- **Gameplay Identity:** **Protector / Body-Blocker & Disruptor.**
- **Signature Perks:**
  1. `Iron Shoulder` — While **Healthy**, taking a hit within `18` studs of an Injured or Carried ally grants **`+2.8s`** Hit Speed Burst (instead of `1.8s`) and reveals the protected ally's path with `+8%` Haste for `3.0s`.
  2. `Watchman's Grit` — Wiggle speed while Carried increased by `+25%` (`12.8s` break-free instead of `16.0s`) and grants brief stun resistance on pickup saves.
  3. `Decoy Flare` — Once per `60s`, crouching next to an obstacle lets you place a small fizzling flare that triggers a **fake noise ping** to the Hunter `4.0s` later.
- **Strengths:** Exceptional anti-tunnel body-blocker, creates mind-games around captures, keeps frail teammates alive.
- **Weaknesses:** Frequently draws aggro and takes hits intentionally; relies heavily on timing and map awareness.
- **Intended Playstyle:** Shadow vulnerable allies, bait Hunter strikes on carries, disrupt chases with decoy pings.
