# Dead by Dawnlight — UI/UX, Wireframes & Cross-Platform Controls

> **Document Version:** 1.0  
> **UI System:** Native Roblox `ScreenGui` / `UIListLayout` / `UIAspectRatioConstraint` / `UIScale` managed by `UIController.lua`  
> **Design Goal:** Atmospheric, ultra-readable at a glance during intense chases, first-class on Mobile, Console, and Desktop.

---

## 1. Visual Design Tokens

### 1.1 Color Palette (Gothic Dusk & Brass)
| Token | Hex | Usage |
|---|---|---|
| `BgObsidian` | `#0F1117` | Panel backgrounds (90% opacity) |
| `BgSlate` | `#1A1F2B` | Cards, slots, subtle containers |
| `BorderBrass` | `#8C6F3F` | Crisp `1px` structural borders & accents |
| `AccentDawn` | `#F2A93B` | Solar Relays, primary CTA buttons, active progress |
| `AccentEmber` | `#D94A38` | Hunter threat, Downed/Captured state, alerts |
| `AccentHeal` | `#52B788` | Healing progress, Dawn Shield / Endurance |
| `TextIvory` | `#F3EFE6` | Primary readable text |
| `TextMuted` | `#9AA2B2` | Secondary labels, cooldown text |
| `StatusSafe` | `#64A6BD` | Escaped / Calm / Stealth indicators |

### 1.2 Typography & Iconography
- **Display / Titles:** `Enum.Font.Antique` or `Enum.Font.Garamond` (sparingly for map titles, banners, match outcomes).
- **UI Body & Numbers:** `Enum.Font.GothamMedium` / `Enum.Font.GothamBold` (crisp legibility at small mobile sizes).
- **Iconography:** Bold monochrome silhouettes (`ImageLabel` white tintable vectors inside `256×256` atlas sprites) — color-coded strictly by state token (`Dawn`, `Ember`, `Heal`, `Ivory`). Never rely on color alone (add crisp symbol/shape distinction for colorblind accessibility).

### 1.3 Accessibility & Scaling
- Root `UIScale` adjusts cleanly against `1280×720` baseline across Phone (`~667×375` safe zone), Tablet, Desktop (`1080p–4K`), and Console TV overscan (`5%` safe margins).
- Settings toggles: **Colorblind Aura Preset** (`Default`, `Deuteranopia`, `Protanopia`, `Tritanopia`), **Heartbeat Visual Ring** (accessibility radar pulse on HUD edges for deaf/low-volume players!), **Camera Sensitivity**, **UI Scale (`85%–115%`)**, **Music/SFX/Voice Volumes**.

---

## 2. Screen Inventory & Conceptual Wireframes

### 2.1 Loading Screen (`ReplicatedFirst`)
```
+----------------------------------------------------------+
|                                                          |
|                   [ Lantern Emblem ]                     |
|                   DEAD BY DAWNLIGHT                      |
|                                                          |
|           [████████████░░░░░░░░░] 62%                    |
|                                                          |
+----------------------------------------------------------+
```

### 2.2 Main Menu & Lobby Overlay
```
+----------------------------------------------------------+
| [Lvl 14]  AMBER SHARDS: 2,450               [⚙] [?]      |
|                                                          |
|   +------------------+                                   |
|   |   > PLAY (QUEUE) |     ( Live 3D Lobby Bonfire )     |
|   |   CHARACTERS     |     ( Selected Character Stand )  |
|   |   LOADOUT        |                                   |
|   |   SHOP           |                                   |
|   +------------------+                                   |
|                                                          |
|   Role: [SURVIVOR] [HUNTER] [ANY +25%]    Queue: 3 / 5   |
+----------------------------------------------------------+
```

### 2.3 Character Selection & Loadout Editor
- Left panel: Role tab (`Survivors` / `Hunters`) + portrait grid (locked characters display Amber Shard price & unlock progress).
- Center: Live rotating character turntable with skin selector.
- Right panel: `4` hexagonal **Perk Slots** + `1` **Item Slot** (Survivor) + searchable/filterable perk grid showing clear concise numbers (`+30% heal speed`, `40s Exhaustion`).

### 2.4 Survivor Gameplay HUD
```
+----------------------------------------------------------+
| [☀ 3/5]  (Relays Left)                    [01:42] (Only  |
|                                            during Coll.) |
| [🙂 Clara  - HEALTHY ]                                   |
| [🩸 Malik  - INJURED ]  (small portrait stack top-left)  |
| [⛓ Jun    - CAPTURED] (red bar drains)                  |
| [✔ Elena  - ESCAPED ]                                    |
|                                                          |
|                  (  [E] CALIBRATE  )                     |
|                  (  Pulse Check Ring )                   |
|                                                          |
| [Item: Med-Kit 2]   [P1][P2][P3][P4]      [Ping Wheel]   |
| (Status icons above bottom-left bar)                     |
+----------------------------------------------------------+
```
- **Mobile Add-On Controls (Right Thumb Arc):** Context-sensitive large touch buttons (`Interact`, `Crouch`, `Sprint`, `Vault/Drop`, `Use Item`, `Ping`). Buttons dynamically hide when irrelevant to cut clutter!

### 2.5 Hunter Gameplay HUD
```
+----------------------------------------------------------+
| [☀ 3/5]  (Relays Left)                  [01:42 Collapse] |
|                                                          |
|  (4 compact survivor health icons — no names clutter)    |
|                                                          |
|                        ( + )                             |
|                     subtle reticle                       |
|                                                          |
|  [POWER: Toll of Dread] [12s]   [P1][P2][P3][P4]         |
|  [Bloodlust: I]                                          |
+----------------------------------------------------------+
```
- **Mobile Hunter Controls:** Right-side thumb arc has `Attack (Tap/Hold Lunge)`, `Power`, and contextual `Kick / Break / Pickup / Cage / Vault`.

### 2.6 Interaction Prompts & World Indicators
- Custom screen-space Billboard/ScreenGui anchor (NOT default `ProximityPrompt` look) displaying: action verb, platform glyph (`E` / `X` / Tap icon), and clean radial/bar progress.
- **Pulse Check Ring:** Centered slightly below crosshair (`radius 90px`), rotating brass needle sweeping across a crisp Ivory `Hit` arc and glowing Dawn `Great` zone. Works via `Space` / `RT` / Tap anywhere inside prompt button.

### 2.7 Spectator Interface
- Bottom minimal bar: `[◄ Prev Survivor]   SPECTATING: MALIK   [Next Survivor ►]   [RETURN TO LOBBY]`.
- Mirrors alive Survivor's HUD status badges cleanly.

### 2.8 Match Results Screen
```
+----------------------------------------------------------+
|              ESCAPED  /  ECLIPSED  /  VICTORY            |
|  Map: Ashwood Belfry              Duration: 09:14        |
|                                                          |
|  [Objective]  +420 XP     [Altruism]  +310 XP            |
|  [Evasion]    +280 XP     [Survival]  +500 XP            |
|  ──────────────────────────────────────────────          |
|  Total: +1,510 XP    +185 Amber Shards (+25% ANY bonus)  |
|  Mastery Level 4 ──► [██████████░░░░] 74%                |
|                                                          |
|                    [ CONTINUE (14s) ]                    |
+----------------------------------------------------------+
```

### 2.9 Shop, Settings & Interactive Tutorial
- **Shop:** Tabs for `Characters`, `Outfits`, `Weapon/Lantern Skins`, `Bundles`. Zero pay-to-win stats.
- **Tutorial:** Optional 3-minute **Solo Training Ground** interactive flow covering: (1) Calibrate a Relay + Hit a Pulse Check, (2) Carry a Suncore, (3) Vault a Window & Drop a Barricade, (4) Rescue a Dummy from a Lantern Cage.

---

## 3. Cross-Platform Control Mapping

| Action | Keyboard & Mouse | Controller (Xbox/PS) | Mobile / Tablet |
|---|---|---|---|
| Move | `WASD` | Left Stick | Virtual Thumbstick (Left) |
| Look / Camera | Mouse | Right Stick | Touch Drag (Right Half) |
| Sprint (Survivor) | Hold `Shift` (or toggle) | Press/Hold `L3` | Dedicated Toggle Button |
| Crouch (Survivor) | `C` / `Ctrl` | `B` / `Circle` | Dedicated Toggle Button |
| Primary Interact / Vault / Drop | `E` (or `Space` for Vault) | `X` / `Square` | Context Button (large) |
| Pulse Check | `Space` | `RB` / `R1` | Big Tap Zone / Prompt |
| Use Item (Survivor) | `Q` / Right Click | `LT` / `L2` | Item Slot Button |
| Basic Attack / Lunge (Hunter) | Left Click (Tap/Hold) | `RT` / `R2` | Attack Button (Hold=Lunge) |
| Unique Power (Hunter) | Right Click / `Q` | `LT` / `L2` | Power Button |
| Quick Ping Wheel (Survivor) | Hold `F` / `G` | `D-Pad Up` | Ping Icon Button |
| Wiggle (Carried) | Alternate `A`/`D` or `Space` | Alternate `L3`/`R3` or `A` | Rhythm Tap Zones |
| Menu / Settings | `Esc` / `Tab` | `Start` / `View` | Top-Right Gear Icon |

### 3.1 Mobile Competitiveness & Input Switching
- **Soft Aim Assist (Hunter melee on Mobile/Controller):** Within `8.5` studs and `35°` camera cone, slight yaw magnetism helps land fair strikes on turning Survivors without warping camera sharply.
- **Auto-Contextual Prioritization:** If standing near a downed Survivor *and* a Vault Window, `Interact` prioritizes `Rescue/Heal` when crouched/looking at ally, and `Vault` when sprinting/looking at window.
- **Dynamic Input Switching:** `UserInputService.LastInputTypeChanged` updates button glyphs and mobile button visibility instantaneously.

---

## 4. Transitions & Juice
- Panel open/close: `0.18s` `Quad Out` slide + fade.
- Damage vignette: Instant crimson/amber flash fading over `0.45s` (`Health` state pulse when Injured).
- Heartbeat UI ring (accessibility): Synced directly to Hunter Presence proximity radius.
- Notification toasts (e.g., *Dawn Gates Powered*, *Eclipse Ward Ready*): Slide from top-center, `2.6s` hold, clean non-blocking dismiss.
