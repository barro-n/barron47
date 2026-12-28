import assert from "node:assert/strict";
import test from "node:test";
import { getGroundHeightAt, resolveHorizontalCollision } from "../app/cs2/engine/collision.ts";
import {
  RELAYS, RELAY_DURATION, SWITCHYARD, YARD_SPAWNS, createRelayNavigation, isOnRelay,
} from "../app/dm/engine/switchyard.ts";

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
