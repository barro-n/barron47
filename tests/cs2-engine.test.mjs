import assert from "node:assert/strict";
import test from "node:test";
import {
  getGroundHeightAt,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  raycastWorld,
  raycastZombieHit,
  resolveHorizontalCollision,
} from "../app/cs2/engine/collision.ts";
import { DUST2_MAP, getMapZoneAt } from "../app/cs2/engine/map-dust2.ts";
import { findPath } from "../app/cs2/engine/pathfinding.ts";
import {
  applyPlayerDamage,
  computeShotDamage,
  computeWaveConfig,
  getComboMultiplier,
  rollUpgradeChoices,
} from "../app/cs2/engine/simulation.ts";
import { applyUpgradeToStats, createBasePlayerStats, UPGRADES } from "../app/cs2/engine/upgrades.ts";
import {
  createOwnedWeapon,
  getEffectiveWeaponStats,
  getPapCost,
  MAX_PAP_TIER,
} from "../app/cs2/engine/weapons.ts";

test("DUST2_MAP integrity: spawn is clear, nav graph connected, spawn gates valid, zones work", () => {
  const sp = DUST2_MAP.playerSpawn;
  const resolved = resolveHorizontalCollision(DUST2_MAP, sp, PLAYER_RADIUS, PLAYER_HEIGHT);
  assert.equal(resolved.x, sp.x);
  assert.equal(resolved.y, sp.y);
  assert.equal(resolved.z, sp.z);

  const byId = new Map(DUST2_MAP.navNodes.map((n) => [n.id, n]));
  assert.ok(byId.has(0), "Expected navNode 0 to exist");

  const visited = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    const curId = queue.shift();
    const cur = byId.get(curId);
    assert.ok(cur, `NavNode ${curId} missing`);
    for (const nb of cur.neighbors) {
      assert.ok(byId.has(nb), `Neighbor ${nb} referenced by node ${curId} missing`);
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  assert.equal(visited.size, DUST2_MAP.navNodes.length, "All navNodes should be reachable from node 0");

  for (const gate of DUST2_MAP.spawnGates) {
    assert.ok(byId.has(gate.navNodeId), `SpawnGate ${gate.id} references invalid navNodeId ${gate.navNodeId}`);
  }

  assert.equal(getMapZoneAt(DUST2_MAP, sp.x, sp.y, sp.z)?.id, "t_spawn");
  const aNode = DUST2_MAP.navNodes.find((n) => n.zone === "a_site");
  const bNode = DUST2_MAP.navNodes.find((n) => n.zone === "b_site");
  assert.ok(aNode, "Expected an a_site navNode");
  assert.ok(bNode, "Expected a b_site navNode");
  assert.equal(getMapZoneAt(DUST2_MAP, aNode.pos.x, aNode.pos.y, aNode.pos.z)?.id, "a_site");
  assert.equal(getMapZoneAt(DUST2_MAP, bNode.pos.x, bNode.pos.y, bNode.pos.z)?.id, "b_site");
});

test("collision: wall resolution, sliding, slope interpolation, raycasts, and headshot detection", () => {
  const testMap = {
    name: "test",
    bounds: { minX: -20, minY: 0, minZ: -20, maxX: 20, maxY: 10, maxZ: 20 },
    playerSpawn: { x: 0, y: 0, z: 0 },
    playerSpawnYaw: 0,
    blocks: [
      {
        id: "solid_wall",
        aabb: { minX: 2, minY: 0, minZ: -5, maxX: 4, maxY: 4, maxZ: 5 },
        materialId: "sandstone_wall",
        collidable: true,
      },
      {
        id: "ghost_wall",
        aabb: { minX: -4, minY: 0, minZ: -5, maxX: -2, maxY: 4, maxZ: 5 },
        materialId: "sandstone_wall",
        collidable: false,
      },
    ],
    ramps: [
      {
        id: "ramp_x",
        minX: 0,
        maxX: 10,
        minZ: 10,
        maxZ: 14,
        axis: "x",
        startY: 0,
        endY: 2,
        materialId: "concrete_trim",
      },
    ],
    zones: [],
    navNodes: [],
    spawnGates: [],
    props: [],
  };

  // Walking into wall pushes back along X while preserving Z slide.
  const pushed = resolveHorizontalCollision(testMap, { x: 1.9, y: 0, z: 1.25 }, 0.4, 1.75);
  assert.ok(pushed.x <= 1.6001, `Expected push outside wall, got x=${pushed.x}`);
  assert.equal(pushed.z, 1.25);

  // SlopeRamp interpolation along X axis.
  assert.ok(Math.abs(getGroundHeightAt(testMap, 0, 1, 12) - 0) < 1e-4);
  assert.ok(Math.abs(getGroundHeightAt(testMap, 5, 1.5, 12) - 1) < 1e-4);
  assert.ok(Math.abs(getGroundHeightAt(testMap, 10, 2.5, 12) - 2) < 1e-4);

  // raycastWorld hits collidable block and ignores collidable: false.
  const wallHit = raycastWorld(testMap, { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 20);
  assert.ok(wallHit);
  assert.equal(wallHit.blockId, "solid_wall");
  assert.ok(Math.abs(wallHit.dist - 2) < 1e-4);

  const ghostMiss = raycastWorld(testMap, { x: 0, y: 1, z: 0 }, { x: -1, y: 0, z: 0 }, 20);
  assert.equal(ghostMiss, null);

  // raycastZombieHit distinguishes headshot vs body hit.
  const zPos = { x: 0, y: 0, z: 10 };
  const headHit = raycastZombieHit({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 0, z: 1 }, 20, zPos, 0.48, 1.85, 1.62, 0.25);
  assert.ok(headHit);
  assert.equal(headHit.headshot, true);

  const bodyHit = raycastZombieHit({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: 1 }, 20, zPos, 0.48, 1.85, 1.62, 0.25);
  assert.ok(bodyHit);
  assert.equal(bodyHit.headshot, false);
});

test("pathfinding: findPath connects T Spawn to A Site and B Site", () => {
  const byId = new Map(DUST2_MAP.navNodes.map((n) => [n.id, n]));
  const tSpawnNode = DUST2_MAP.navNodes.find((n) => n.zone === "t_spawn");
  const aSiteNode = DUST2_MAP.navNodes.find((n) => n.zone === "a_site");
  const bSiteNode = DUST2_MAP.navNodes.find((n) => n.zone === "b_site");
  assert.ok(tSpawnNode && aSiteNode && bSiteNode);

  for (const goal of [aSiteNode, bSiteNode]) {
    const path = findPath(DUST2_MAP, tSpawnNode.id, goal.id);
    assert.ok(path.length >= 2, `Expected path from ${tSpawnNode.id} to ${goal.id}`);
    assert.equal(path[0], tSpawnNode.id);
    assert.equal(path[path.length - 1], goal.id);
    for (let i = 0; i < path.length - 1; i++) {
      const cur = byId.get(path[i]);
      assert.ok(cur?.neighbors.includes(path[i + 1]), `Disconnected step ${path[i]} -> ${path[i + 1]}`);
    }
  }
});

test("simulation: wave scaling, armor absorption, upgrade rolls, damage math, and combo multiplier", () => {
  const w1 = computeWaveConfig(1);
  const w5 = computeWaveConfig(5);
  const w10 = computeWaveConfig(10);
  assert.ok(w1.totalZombies < w5.totalZombies && w5.totalZombies < w10.totalZombies);
  assert.ok(w1.maxConcurrent <= w5.maxConcurrent && w5.maxConcurrent <= w10.maxConcurrent);
  assert.ok(w1.spawnIntervalSec >= w5.spawnIntervalSec && w5.spawnIntervalSec >= w10.spawnIntervalSec);
  assert.ok(w1.hpScale < w5.hpScale && w5.hpScale < w10.hpScale);
  assert.ok(w1.clearCashBonus < w10.clearCashBonus);
  assert.ok(w5.archetypeWeights.bomber > 0);

  // Armor absorbs 55% up to remaining armor.
  const dmg1 = applyPlayerDamage(100, 50, 40);
  assert.equal(dmg1.absorbed, 22);
  assert.equal(dmg1.armor, 28);
  assert.equal(dmg1.hp, 82);

  // Armor depletion clamps correctly.
  const dmg2 = applyPlayerDamage(100, 10, 40);
  assert.equal(dmg2.absorbed, 10);
  assert.equal(dmg2.armor, 0);
  assert.equal(dmg2.hp, 70);

  // rollUpgradeChoices returns unique non-maxed upgrades.
  const maxed = {};
  for (let i = 0; i < UPGRADES.length - 2; i++) {
    maxed[UPGRADES[i].id] = UPGRADES[i].maxStacks;
  }
  const choices = rollUpgradeChoices(maxed, 3, () => 0.25);
  assert.equal(choices.length, 2);
  assert.notEqual(choices[0].id, choices[1].id);
  for (const c of choices) {
    assert.ok((maxed[c.id] ?? 0) < c.maxStacks);
  }

  // computeShotDamage applies headshot and stat multipliers.
  const baseStats = createBasePlayerStats();
  const upgraded = applyUpgradeToStats(applyUpgradeToStats(baseStats, "hollow_point"), "deadshot");
  const bodyDmg = computeShotDamage(40, 2.5, false, baseStats);
  const hsDmg = computeShotDamage(40, 2.5, true, baseStats);
  const hsUpgraded = computeShotDamage(40, 2.5, true, upgraded);
  assert.equal(bodyDmg, 40);
  assert.equal(hsDmg, 100);
  assert.equal(hsUpgraded, 150);

  // getComboMultiplier grows monotonically and caps at 4.
  assert.equal(getComboMultiplier(0), 1);
  assert.equal(getComboMultiplier(1), 1);
  assert.ok(getComboMultiplier(6) > getComboMultiplier(3));
  assert.equal(getComboMultiplier(100), 4);
});

test("weapons: createOwnedWeapon, getEffectiveWeaponStats, and getPapCost scale across tiers", () => {
  const t0 = createOwnedWeapon("ak47", 0);
  const t1 = createOwnedWeapon("ak47", 1);
  const t2 = createOwnedWeapon("ak47", MAX_PAP_TIER);

  const s0 = getEffectiveWeaponStats(t0);
  const s1 = getEffectiveWeaponStats(t1);
  const s2 = getEffectiveWeaponStats(t2);

  assert.ok(s0.damage < s1.damage && s1.damage < s2.damage);
  assert.ok(s0.magSize < s1.magSize && s1.magSize < s2.magSize);
  assert.ok(s0.reserveMax < s1.reserveMax && s1.reserveMax < s2.reserveMax);
  assert.ok(s0.fireRateRpm < s1.fireRateRpm && s1.fireRateRpm < s2.fireRateRpm);
  assert.ok(s0.reloadSec > s1.reloadSec && s1.reloadSec > s2.reloadSec);
  assert.ok(s0.pierce < s1.pierce && s1.pierce < s2.pierce);
  assert.equal(t1.mag, s1.magSize);
  assert.equal(t2.reserve, s2.reserveMax);

  const cost0 = getPapCost(t0);
  const cost1 = getPapCost(t1);
  const cost2 = getPapCost(t2);
  assert.ok(cost0 !== null && cost1 !== null && cost1 > cost0);
  assert.equal(cost2, null);

  const knife = createOwnedWeapon("knife", 0);
  assert.equal(getPapCost(knife), null);
});
