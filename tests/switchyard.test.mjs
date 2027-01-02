import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Raycaster, Vector3 } from "three";
import { getGroundHeightAt, resolveHorizontalCollision } from "../app/cs2/engine/collision.ts";
import { WeaponViewModelSystem } from "../app/cs2/engine/viewmodels.ts";
import {
  RELAYS, RELAY_DURATION, SWITCHYARD, YARD_SPAWNS, containerRoofTrimCenterY, createRelayNavigation, isOnRelay,
} from "../app/dm/engine/switchyard.ts";

test("container roof trim is recessed below the roof to avoid z-fighting", () => {
  const containers = SWITCHYARD.blocks.filter(({ surface, aabb }) =>
    surface === "teal" || surface === "rust" || (surface === "steel" && aabb.maxY - aabb.minY >= 2));
  for (const { id, aabb, surface } of containers) {
    const thickness = surface === "steel" ? 0.14 : 0.15;
    const top = containerRoofTrimCenterY(aabb.maxY, thickness) + thickness / 2;
    assert.ok(aabb.maxY - top >= 0.02, id + " roof trim is too close to the roof");
    assert.ok(top - thickness > aabb.minY, id + " roof trim is outside the block height");
  }
});

test("bots can reach each rotating relay from every spawn and previous relay", () => {
  const navigate = createRelayNavigation();
  const dt = 1 / 60;
  for (const [index, relay] of RELAYS.entries()) {
    for (const start of [...YARD_SPAWNS, ...RELAYS]) {
      let pos = { ...start };
      let waypoint = navigate(pos, index);
      for (let tick = 0; tick < RELAY_DURATION / dt && !isOnRelay(pos, relay); tick++) {
        if (tick % 30 === 0 || Math.hypot(waypoint.x - pos.x, waypoint.z - pos.z) < 0.55) {
          waypoint = navigate(pos, index);
        }
        const dx = waypoint.x - pos.x;
        const dz = waypoint.z - pos.z;
        const step = Math.min(1, 4.65 * dt / (Math.hypot(dx, dz) || 1));
        pos = resolveHorizontalCollision(SWITCHYARD, {
          x: pos.x + dx * step,
          y: pos.y,
          z: pos.z + dz * step,
        }, 0.27, 1.08);
        const ground = getGroundHeightAt(SWITCHYARD, pos.x, pos.y, pos.z, 0.28);
        pos.y += (ground - pos.y) * dt * 16;
      }
      assert.ok(isOnRelay(pos, relay), `${relay.name} unreachable from ${JSON.stringify(start)}`);
    }
  }
});

test("the raised deck only scores for players inside its ring at deck height", () => {
  const relay = RELAYS[1];
  assert.equal(isOnRelay(relay, relay), true);
  assert.equal(isOnRelay({ ...relay, y: 0 }, relay), false);
  assert.equal(isOnRelay({ ...relay, x: 3.6 }, relay), false);
});

test("holographic sights leave a clear view on both sides of the center dot", (t) => {
  const view = new WeaponViewModelSystem(new PerspectiveCamera());
  t.after(() => view.dispose());
  view.setDepthClearMode(true);
  const ray = new Raycaster();
  const eye = new Vector3();
  for (const id of ["m4a4", "p90"]) {
    view.setWeapon(id);
    for (let tick = 0; tick < 20; tick++) {
      view.update(1 / 60, { moveSpeed: 0, sprinting: false, grounded: true, aimBlend: 1 });
    }
    view.viewScene.updateMatrixWorld(true);
    const visibleMeshes = [];
    view.viewScene.traverseVisible((object) => { if (object.isMesh) visibleMeshes.push(object); });
    for (const side of [-1, 1]) {
      ray.set(eye, new Vector3(side * 0.011, 0, -1).normalize());
      const surfaces = ray.intersectObjects(visibleMeshes).map(({ object }) => object.material);
      assert.ok(surfaces.length > 0, id + " ray should pass through the lens");
      assert.ok(surfaces.every((mat) => mat.transparent && mat.opacity < 0.5), id + " sight picture is obstructed");
    }
  }
});
