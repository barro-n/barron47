# Dead by Dawnlight — Maps & Level Design Specification

> **Document Version:** 1.0  
> **Scope:** 3 Launch Maps + Procedural Placement & Geometry Rules  
> **Storage:** `ServerStorage/Maps/<MapId>` cloned to `Workspace/ActiveMap` at `Y = 0`

---

## 1. Launch Maps Overview

| Map ID | Name | Dimensions (studs) | Theme | Dominant Sightline | Lighting Palette |
|---|---|---|---|---|---|
| `ashwood_belfry` | **Ashwood Belfry** | `280 × 280` | Gothic ruined monastery & graveyard | Mid-range arches & central tower | Slate-indigo dusk + warm torch amber |
| `mirehaven_pier` | **Mirehaven Pier** | `300 × 260` | Flooded coastal pier, boathouse & lighthouse | Long wooden dock lanes & fog banks | Deep teal-grey sea fog + sodium gold |
| `vesper_conservatory` | **Vesper Conservatory** | `260 × 260` | Abandoned Victorian glasshouse estate | Clear glass interiors & hedged rings | Pale violet twilight + brass lamp glow |

---

## 2. Map 1: Ashwood Belfry (`ashwood_belfry`)
- **Theme & Visual Identity:** Crumbled stone nave, mossy iron fencing, twisted ash trees, flickering cemetery braziers, central ruined Bell Tower rising `64` studs as the map compass landmark.
- **Dimensions:** `280 × 280` studs (playable perimeter enclosed by `14`-stud wrought-iron walls & rubble cliffs).
- **Major Landmarks:**
  1. **The Ruined Nave (Center):** Open-roof chapel with 2 vault windows, 2 Barricade doorways, and 2 Suncore alcoves. Basement **Belfry Vault** sits beneath the altar (3 Lantern Cages).
  2. **Clocktower Ruins (North):** Elevated stone walkway with drop-down vault.
  3. **Sunken Cloister (West):** Covered stone arcade with tight mind-game corners.
  4. **East Graveyard:** Headstone rows (low cover, crouch-friendly, broken sightlines).
  5. **Crypt Gatehouse (South):** Small stone shed with guaranteed 1 Barricade loop.
- **Interior vs. Exterior:** `~30%` interior / `70%` exterior.
- **Sightlines:** Central courtyard offers `85`-stud lines broken intermittently by dead trees and mausoleums.
- **Objective Locations:** `9` candidate Solar Relay pads → `7` spawned per match (`≥ 60` studs apart). `10` candidate Suncore pedestals → `8` spawned (at least `3` inside Nave/Cloister/Clocktower).
- **Spawn Locations:** `16` outer Survivor markers, `4` Hunter markers (server enforces `≥ 90` studs separation from all Survivors).
- **Chase Routes & Traversal:** Strong connected loops around the Cloister and Crypt Gatehouse; 2 drop-downs from Clocktower; `14–16` randomized Timber Barricades; `10` fixed Vault Windows.
- **Hiding Opportunities:** `12` iron-trimmed wooden Cabinets tucked in wall recesses.
- **Environmental Hazards:** Shallow knee-deep puddle ring in the East Graveyard produces louder splash footsteps (`+20%` audio range).
- **Escape Locations:** **North Dawn Gate** & **South Dawn Gate** (opposite edges, `≥ 220` studs apart). `4` preset Sunwell Shaft locations (1 activates on Last Stand).
- **Lighting & Ambient Audio:** `Ambient = (55, 62, 82)`, `OutdoorAmbient = (72, 78, 98)`, `Atmosphere.Density = 0.34`. Audio: distant wind whistling through arches, creaking iron gate hinges, occasional soft crow caw.

```
[ N ] ─────────── [ Dawn Gate N ] ───────────
│   (Grave NW)      [Clocktower]     (Tree NE) │
│   [Relay?]          (Vault)        [Relay?]  │
│                                              │
│  [Cloister] ──► [ RUINED NAVE ] ◄── [East    │
│  (Cabinets)      (Belfry Vault)     Graveyard]
│   [Relay?]        [Suncore x2]     [Relay?]  │
│                                              │
│   [Relay?]     [Crypt Gatehouse]   [Relay?]  │
│   (Wall SW)       (Barricade)      (Wall SE) │
[ S ] ─────────── [ Dawn Gate S ] ───────────
```

---

## 3. Map 2: Mirehaven Pier (`mirehaven_pier`)
- **Theme & Visual Identity:** Rain-slicked cedar boardwalks over dark tidal shallows, tilted boathouse, rusted cargo cranes, and a flickering harbor Lighthouse overlooking the map.
- **Dimensions:** `300 × 260` studs (`X = 300`, `Z = 260`).
- **Major Landmarks:**
  1. **The Boathouse (Center):** Large timber warehouse suspended over water, 3 doorways, 2 boat-slip vaults, central Suncore crate deck.
  2. **Harbor Lighthouse (East):** Cylindrical stone base with spiral outer ramp and basement **Anchor Vault** (3 Cages).
  3. **North Cargo Docks:** Stacked wooden crates, rope coils, shipping pallets (long chase lanes with spaced Barricades).
  4. **Fisherman's Shacks (West):** 3 small stilted huts linked by narrow boardwalk bridges.
  5. **South Breakwater:** Rocky seawall with glowing channel buoys.
- **Interior vs. Exterior:** `~25%` interior / `75%` exterior.
- **Sightlines:** Long `100+` stud sightlines along the dock spine (favors *Choreographer* & *Bellman*), offset by dense fog pockets near the water and shack clusters (favors *Lantern Keeper*).
- **Objective Locations:** `9` Relay pads → `7` spawned; `10` Suncore pedestals → `8` spawned (`3` inside Boathouse/Lighthouse).
- **Environmental Hazards:** Creaking loose boardwalk planks (`3` sections) emit a distinct hollow *thump* when sprinted over (silent when crouched).
- **Escape Locations:** **West Harbor Gate** & **East Causeway Gate**. `4` preset Sunwell Shaft locations.
- **Lighting & Ambient Audio:** `Ambient = (42, 62, 74)`, `Atmosphere.Density = 0.39`. Audio: lapping water, distant foghorn every `45–70s`, groaning dock pilings, subtle rain drizzle.

```
[ N ] ─────────── [ Cargo Docks ] ───────────
│   [Relay?]        (Crane Loop)      [Relay?] │
│                                              │
│ [Gate W]  [Shacks]  [BOATHOUSE]  [Lighthouse]│ [Gate E]
│          (Bridges)  (Suncore x2)   (Vault)   │
│                                              │
│   [Relay?]      [South Breakwater]  [Relay?] │
[ S ] ───────────── (Rock Cover) ────────────
```

---

## 4. Map 3: Vesper Conservatory (`vesper_conservatory`)
- **Theme & Visual Identity:** Victorian glass-and-wrought-iron botanical conservatory bathed in violet dusk. Cracked glass domes let pale moonlight pour onto overgrown fern beds, topiary hedges, and marble fountains.
- **Dimensions:** `260 × 260` studs (tightest, most intense launch map).
- **Major Landmarks:**
  1. **The Grand Atrium (Center):** High vaulted glasshouse dome surrounding a dry marble fountain; 4 arched entrances, 2 interior Suncore planters, basement **Root Cellar** (3 Cages).
  2. **Rose Hedge Maze (North-West & South-East):** Trimmed `7`-stud opaque hedges with rhythmic vault openings.
  3. **Orchid Annex (North-East):** Glass side-wing with semi-transparent panels allowing thrilling chase mind-games (you can glimpse silhouettes!).
  4. **Gardener's Workshop (South-West):** Brick utility building with tight Barricade doorway.
- **Interior vs. Exterior:** `~45%` interior / `55%` exterior.
- **Sightlines:** Semi-transparent glass panels allow visual tracking without free ranged hits (*Bellman* sonic wave still stops at glass framed walls).
- **Objective Locations:** `9` Relay pads → `7` spawned; `10` Suncore pedestals → `8` spawned.
- **Environmental Hazards:** Broken glass patch clusters (`3` small areas in Atrium wings) crunch loudly when sprinted through (silent when crouched).
- **Escape Locations:** **North Iron Arch** & **South Carriage Gate**. `4` preset Sunwell Shaft locations.
- **Lighting & Ambient Audio:** `Ambient = (64, 54, 86)`, `Atmosphere.Density = 0.30`. Audio: wind humming over glass panes, distant ticking grandfather clock, soft rustling leaves.

```
[ N ] ─────────── [ Dawn Gate N ] ───────────
│  [Hedge Maze]     (Planter Run)   [Orchid    │
│   [Relay?]                         Annex]    │
│                                              │
│  [Outer Walk] ── [GRAND ATRIUM] ── [Outer    │
│   [Relay?]       (Fountain/Vault)   Walk]    │
│                                              │
│  [Workshop]       (Courtyard)    [Hedge Maze]│
│   [Relay?]                         [Relay?]  │
[ S ] ─────────── [ Dawn Gate S ] ───────────
```

---

## 5. Handcrafted vs. Randomized Architecture
| Element | Handcrafted vs. Randomized | Reason |
|---|---|---|
| Perimeter walls, landmarks, floors, elevation | **Handcrafted** | Guarantees zero leaks, clean collision, memorable callouts |
| Vault Windows & basement entrance | **Handcrafted** | Critical to preventing infinite loops & broken navigation |
| Dawn Gates & main sightline anchors | **Handcrafted** | Ensures balanced opposite-edge escape routing |
| Solar Relay subset (`7` of `9` markers) | **Randomized** | Forces route adaptation every match; avoids memorized splits |
| Suncore Battery subset (`8` of `10` markers) | **Randomized** | Encourages scouting risky interiors each game |
| Timber Barricades (`14–18` of `24` slots) | **Randomized** | Alters chase loop strength slightly between rounds |
| Lantern Cages (`12` of `18` slots + `3` fixed basement) | **Randomized** | Prevents dead-zone exploitation |
| Cabinets / Hiding spots (`12` of `16` slots) | **Randomized** | Keeps stealth checks fresh |
| Spawn positions (Hunter & 4 Survivors) | **Randomized w/ constraints** | Enforces minimum separation rule |

---

## 6. Map Placement & Safety Rules (Enforced by `MapService`)
1. **Minimum Spawn Separation:** Hunter MUST spawn `≥ 90` studs from *every* Survivor (`110` ideal). Survivors spawn `≥ 24` studs from each other (prevents instant 4-stack spawn unless future offering added).
2. **Minimum Objective Distance:** Active Solar Relays must be `≥ 60` studs apart (horizontal XZ plane). No 3 Relays allowed inside a `65`-stud radius circle (**anti-3-gen rule**).
3. **Barricade Spacing:** Active Timber Barricades must be `≥ 28` studs apart to avoid chaining safe stun corridors.
4. **Dead Zones & Safe Areas:** Every map quadrant must contain at least `1` active Relay candidate and `≥ 2` escape tiles (Vault or Barricade) within `45` studs of each Relay.
5. **Boundaries & Anti-Escape:** Perimeter walls are `14` studs tall with invisible `CanCollide = true` sky-caps preventing parkour boosts out of bounds. Kill-plane safeguard at `Y = -40` teleports any glitched character safely back to the nearest valid Spawn Marker.
6. **Collision Geometry Rules:**
   - Every doorway width: `≥ 7.5` studs (comfortably fits `8.6`-stud Hunter + carried Survivor).
   - Ceiling height in navigable interiors: `≥ 11.5` studs (prevents Hunter head/camera clipping).
   - Floor props under `0.8` studs tall use `CanCollide = false` (no snagging during chases!).
   - Player-vs-Player collisions: Disabled on `HumanoidRootPart` inside match using `PhysicsService` collision groups (`Survivors` and `Hunter` pass slightly or use soft capsule separation only when alive standing — **Decision:** disable direct collision push between Survivors and Hunter *only* during Vault/Carry/Hit Burst to eliminate doorway grief body-block exploits).
7. **Accessibility Validation:** Before transitioning out of `MAP_LOADING`, `MapService` runs a clearance overlap check on every placed Relay, Suncore, Cage, and Dawn Gate (`4`-stud radius cylinder clear upward `9` studs). If any marker fails, it falls back deterministically to the next valid candidate marker.
