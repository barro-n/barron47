import assert from "node:assert/strict";
import test from "node:test";
import {
  getLobbyStatus,
  joinLobby,
  LOBBY_RESPAWN_MS,
  LOBBY_STALE_MS,
  resetLobbyForTests,
  syncLobby,
} from "../app/dm/engine/lobby-store.ts";

function enter(name) {
  const joined = joinLobby({ name }, 1000);
  assert.ok(joined.ok);
  return { playerId: joined.playerId, token: joined.token, life: joined.me.life };
}

function sync(player, now, extra = {}) {
  const response = syncLobby({ ...player, ...extra }, now);
  assert.ok(response.ok);
  return response;
}

function rifleHit(victim) {
  return { type: "hit", targetId: victim.playerId, targetLife: victim.life, weaponId: "m4a4", headshot: false };
}

test("an armored player stays visible after three hits and both clients agree when the fourth kills", () => {
  resetLobbyForTests();
  const shooter = enter("Shooter");
  const victim = enter("Victim");
  const hit = rifleHit(victim);

  const firstBurst = sync(shooter, 2200, { batch: { id: 1, actions: [hit, hit, hit] } });
  const stillAlive = sync(victim, 2210);
  assert.equal(stillAlive.me.hp, 19);
  assert.equal(stillAlive.me.armor, 49);
  assert.equal(stillAlive.me.alive, true);
  assert.equal(firstBurst.players[0].hp, stillAlive.me.hp);
  assert.equal(firstBurst.players[0].alive, stillAlive.me.alive);
  assert.equal(firstBurst.me.kills, 0);

  const lethalBatch = { id: 2, actions: [hit, hit] };
  const lethal = sync(shooter, 2300, { batch: lethalBatch });
  assert.equal(lethal.me.kills, 1);
  assert.equal(lethal.players[0].alive, false);
  assert.equal(lethal.players[0].deaths, 1);
  assert.equal(lethal.playerCount, 2);
  assert.equal(lethal.events.filter((event) => event.type === "kill").length, 1);
  const retry = sync(shooter, 2310, { batch: lethalBatch, lastEventId: lethal.lastEventId });
  assert.equal(retry.me.kills, 1);
  assert.deepEqual(retry.events, []);

  const early = sync(victim, 2350, {
    pose: { x: 99, hp: 100, alive: true },
    spawn: { x: -15, z: 22 },
  });
  assert.equal(early.me.alive, false);
  assert.equal(early.me.hp, 0);
  assert.equal(early.me.x, 0);
  assert.equal(early.me.lastDeath.killerName, "Shooter");

  const respawn = sync(victim, 2300 + LOBBY_RESPAWN_MS, { spawn: { x: -15, z: 22 } });
  assert.equal(respawn.me.life, victim.life + 1);
  assert.equal(respawn.me.hp, 100);
  assert.equal(respawn.me.armor, 100);
  assert.equal(respawn.me.deaths, 1);

  const observed = sync(shooter, 3700);
  assert.deepEqual(
    [observed.players[0].id, observed.players[0].alive, observed.players[0].x, observed.players[0].z],
    [victim.playerId, true, -15, 22],
  );

  const staleHit = sync(shooter, 5000, { batch: { id: 3, actions: [hit] } });
  assert.equal(staleHit.players[0].hp, 100);
  const stalePose = sync(victim, 5100, { pose: { x: 99, z: 99 } });
  assert.equal(stalePose.me.x, -15);
});

test("a retried nonlethal batch applies damage once and an idle client stays in the roster", () => {
  resetLobbyForTests();
  const shooter = enter("Shooter");
  const victim = enter("Victim");
  const batch = { id: 1, actions: [rifleHit(victim)] };
  sync(shooter, 2200, { batch });
  sync(shooter, 2400, { batch });
  assert.equal(sync(victim, 2500).me.hp, 73);
  assert.equal(sync(victim, 16000).playerCount, 2);
  assert.equal(sync(shooter, 18000).playerCount, 2);
  assert.equal(getLobbyStatus(16000 + LOBBY_STALE_MS + 1).playerCount, 1);
  assert.equal(syncLobby(victim, 16000 + LOBBY_STALE_MS + 2).ok, false);
});

test("spawn protection rejects a hit and new arrivals start from the current event cursor", () => {
  resetLobbyForTests();
  const shooter = enter("Shooter");
  const victim = enter("Victim");
  assert.equal(sync(shooter, 1500, { batch: { id: 1, actions: [rifleHit(victim)] } }).players[0].hp, 100);
  sync(shooter, 2200, { batch: { id: 2, actions: [rifleHit(victim)] } });
  const spectator = joinLobby({ name: "Spectator" }, 2300);
  assert.ok(spectator.ok);
  assert.ok(spectator.lastEventId > 0);
  const firstPoll = sync({ playerId: spectator.playerId, token: spectator.token, life: spectator.me.life },
    2400, { lastEventId: spectator.lastEventId });
  assert.deepEqual(firstPoll.events, []);
});
