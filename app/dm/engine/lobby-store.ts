// Pure in-memory store for the single persistent Constant Strike 2 Public Deathmatch Lobby.
// No browser state. Combat and presence are shared by every client in the lobby.

import { WEAPONS } from "../../cs2/engine/weapons.ts";
import type { WeaponId } from "../../cs2/engine/types.ts";

export const LOBBY_ID = "public";
export const LOBBY_MAP = "Switchyard";
export const LOBBY_MODE = "deathmatch";
export const LOBBY_MAX_PLAYERS = 12;
export const LOBBY_STALE_MS = 30000;
export const LOBBY_EVENT_BUFFER = 512;
export const LOBBY_BATCH_LIMIT = 32;
export const LOBBY_RESPAWN_MS = 1350;
const SPAWN_PROTECTION_MS = 1100;

export interface DmLobbyVec3 {
  x: number;
  y: number;
  z: number;
}

export interface DmLobbyPlayerSummary {
  id: string;
  name: string;
  score: number;
  kills: number;
  deaths: number;
  colorIndex: number;
  avatarUrl?: string | null;
}

export interface DmLobbyStatus {
  mode: "deathmatch";
  map: string;
  playerCount: number;
  maxPlayers: number;
  players: DmLobbyPlayerSummary[];
}

export interface DmLobbyPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  weaponId: string;
  crouch: boolean;
}

type Shot = {
  type: "shot";
  origin: DmLobbyVec3;
  dir: DmLobbyVec3;
  weaponId: string;
  end?: DmLobbyVec3;
};

type Hit = {
  type: "hit";
  targetId: string;
  targetLife: number;
  headshot: boolean;
  weaponId: string;
};

type Kill = {
  type: "kill";
  victimId: string;
  victimName: string;
  weaponId: string;
  headshot: boolean;
};

export type DmLobbyAction = Shot | Hit;
export type DmLobbyEventPayload = DmLobbyAction | Kill;

export interface DmLobbyRemotePlayer extends DmLobbyPose, DmLobbyPlayerSummary {
  alive: boolean;
  hp: number;
  life: number;
  respawnMs: number;
}

export interface DmLobbySelf extends DmLobbyRemotePlayer {
  armor: number;
  protectedMs: number;
  lastDeath: { killerName: string; weaponId: string; headshot: boolean } | null;
}

export interface DmLobbySyncInput {
  playerId?: string;
  token?: string;
  pose?: Partial<DmLobbyPose>;
  lastEventId?: number;
  life?: number;
  spawn?: Partial<DmLobbyPose>;
  batch?: { id: number; actions: DmLobbyAction[] };
}

export interface DmLobbyEvent {
  id: number;
  ts: number;
  actorId: string;
  actorName: string;
  type: DmLobbyEventPayload["type"];
  payload: DmLobbyEventPayload;
}

export interface DmLobbyJoinResult {
  ok: true;
  playerId: string;
  token: string;
  status: DmLobbyStatus;
  serverTime: number;
  lastEventId: number;
  me: DmLobbySelf;
}

export interface DmLobbyErrorResult {
  ok: false;
  error: string;
  status?: DmLobbyStatus;
}

export interface DmLobbySyncResult {
  ok: true;
  serverTime: number;
  players: DmLobbyRemotePlayer[];
  events: DmLobbyEvent[];
  me: DmLobbySelf;
  lastEventId: number;
  playerCount: number;
  maxPlayers: number;
}

export interface DmLobbyEventResult {
  ok: true;
  eventId: number;
  serverTime: number;
}

export interface DmLobbyLeaveResult {
  ok: true;
  removed: boolean;
  status: DmLobbyStatus;
}

interface LobbyPlayerRecord {
  id: string;
  token: string;
  name: string;
  avatarUrl?: string | null;
  score: number;
  kills: number;
  deaths: number;
  colorIndex: number;
  lastSeenMs: number;
  pose: DmLobbyPose;
  hp: number;
  armor: number;
  life: number;
  respawnAt: number;
  protectedUntil: number;
  lastDeath: DmLobbySelf["lastDeath"];
  lastBatchId: number;
}

const players = new Map<string, LobbyPlayerRecord>();
const eventRing: DmLobbyEvent[] = [];
let nextEventId = 1;
let nextColorSlot = 0;

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    out += buf[i].toString(16).padStart(2, "0");
  }
  return out;
}

function finiteOr(v: unknown, fallback: number, min = -10000, max = 10000): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : n > max ? max : n;
}

function sanitizeCallsign(raw: unknown): string {
  if (typeof raw !== "string") {
    return `Guest-${randomHex(2).toUpperCase()}`;
  }
  const cleaned = raw.replace(/[^a-zA-Z0-9 _.-]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
  return cleaned.length >= 2 ? cleaned : `Guest-${randomHex(2).toUpperCase()}`;
}

function sanitizeWeaponId(raw: unknown): string {
  if (typeof raw !== "string") return "m4a4";
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
  return cleaned || "m4a4";
}

function sanitizeVec3(raw: unknown): DmLobbyVec3 | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    x: finiteOr(r.x, 0, -500, 500),
    y: finiteOr(r.y, 0, -500, 500),
    z: finiteOr(r.z, 0, -500, 500),
  };
}

function sanitizePose(raw: unknown, prev: DmLobbyPose): DmLobbyPose {
  if (!raw || typeof raw !== "object") return prev;
  const r = raw as Record<string, unknown>;
  return {
    x: finiteOr(r.x, prev.x, -500, 500),
    y: finiteOr(r.y, prev.y, -200, 200),
    z: finiteOr(r.z, prev.z, -500, 500),
    yaw: finiteOr(r.yaw, prev.yaw, -Math.PI * 100, Math.PI * 100),
    pitch: finiteOr(r.pitch, prev.pitch, -1.6, 1.6),
    weaponId: sanitizeWeaponId(r.weaponId ?? prev.weaponId),
    crouch: typeof r.crouch === "boolean" ? r.crouch : prev.crouch,
  };
}

function defaultPose(): DmLobbyPose {
  return {
    x: 0,
    y: 0.1,
    z: 18,
    yaw: 0,
    pitch: 0,
    weaponId: "m4a4",
    crouch: false,
  };
}

function pruneStale(nowMs: number): void {
  for (const [id, rec] of players.entries()) {
    if (nowMs - rec.lastSeenMs > LOBBY_STALE_MS) {
      players.delete(id);
    }
  }
}

function pushEvent(actor: LobbyPlayerRecord, payload: DmLobbyEventPayload, nowMs: number): DmLobbyEvent {
  const evt: DmLobbyEvent = {
    id: nextEventId++,
    ts: nowMs,
    actorId: actor.id,
    actorName: actor.name,
    type: payload.type,
    payload,
  };
  eventRing.push(evt);
  if (eventRing.length > LOBBY_EVENT_BUFFER) {
    eventRing.splice(0, eventRing.length - LOBBY_EVENT_BUFFER);
  }
  return evt;
}

function buildStatus(): DmLobbyStatus {
  const list: DmLobbyPlayerSummary[] = [];
  for (const rec of players.values()) {
    list.push({
      id: rec.id,
      name: rec.name,
      score: rec.score,
      kills: rec.kills,
      deaths: rec.deaths,
      colorIndex: rec.colorIndex,
      avatarUrl: rec.avatarUrl ?? null,
    });
  }
  list.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (a.deaths !== b.deaths) return a.deaths - b.deaths;
    return a.name.localeCompare(b.name);
  });
  return {
    mode: LOBBY_MODE,
    map: LOBBY_MAP,
    playerCount: players.size,
    maxPlayers: LOBBY_MAX_PLAYERS,
    players: list,
  };
}

export function getLobbyStatus(nowMs = Date.now()): DmLobbyStatus {
  pruneStale(nowMs);
  return buildStatus();
}

function playerSnapshot(player: LobbyPlayerRecord, nowMs: number): DmLobbyRemotePlayer {
  return {
    ...player.pose,
    id: player.id,
    name: player.name,
    score: player.score,
    kills: player.kills,
    deaths: player.deaths,
    colorIndex: player.colorIndex,
    avatarUrl: player.avatarUrl ?? null,
    alive: player.hp > 0,
    hp: player.hp,
    life: player.life,
    respawnMs: Math.max(0, player.respawnAt - nowMs),
  };
}

function ownSnapshot(player: LobbyPlayerRecord, nowMs: number): DmLobbySelf {
  return {
    ...playerSnapshot(player, nowMs),
    armor: player.armor,
    protectedMs: Math.max(0, player.protectedUntil - nowMs),
    lastDeath: player.lastDeath,
  };
}

export function joinLobby(
  input: { name?: string; avatarUrl?: string | null; existingId?: string; existingToken?: string; pose?: Partial<DmLobbyPose> } = {},
  nowMs = Date.now(),
): DmLobbyJoinResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const name = sanitizeCallsign(input.name);
  const avatarUrl = typeof input.avatarUrl === "string" && input.avatarUrl.startsWith("/") ? input.avatarUrl : null;

  if (typeof input.existingId === "string" && input.existingId.length > 0) {
    const existing = players.get(input.existingId);
    if (existing && existing.token === input.existingToken) {
      existing.name = name;
      if (avatarUrl) existing.avatarUrl = avatarUrl;
      existing.lastSeenMs = nowMs;
      return {
        ok: true,
        playerId: existing.id,
        token: existing.token,
        status: buildStatus(),
        serverTime: nowMs,
        lastEventId: nextEventId - 1,
        me: ownSnapshot(existing, nowMs),
      };
    }
  }

  if (players.size >= LOBBY_MAX_PLAYERS) {
    return {
      ok: false,
      error: "Public lobby is full (12/12).",
      status: buildStatus(),
    };
  }

  const id = `p_${randomHex(6)}`;
  const token = randomHex(16);
  const colorIndex = nextColorSlot++ % 8;
  const rec: LobbyPlayerRecord = {
    id,
    token,
    name,
    avatarUrl,
    score: 0,
    kills: 0,
    deaths: 0,
    colorIndex,
    lastSeenMs: nowMs,
    pose: sanitizePose(input.pose, defaultPose()),
    hp: 100,
    armor: 100,
    life: 1,
    respawnAt: 0,
    protectedUntil: nowMs + SPAWN_PROTECTION_MS,
    lastDeath: null,
    lastBatchId: 0,
  };
  players.set(id, rec);

  return {
    ok: true,
    playerId: id,
    token,
    status: buildStatus(),
    serverTime: nowMs,
    lastEventId: nextEventId - 1,
    me: ownSnapshot(rec, nowMs),
  };
}

export function syncLobby(input: DmLobbySyncInput, nowMs = Date.now()): DmLobbySyncResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const me = players.get(input.playerId ?? "");
  if (!me || me.token !== input.token) return { ok: false, error: "Invalid lobby session." };

  me.lastSeenMs = nowMs;
  if (input.life === me.life) {
    if (me.hp > 0) {
      if (input.pose) me.pose = sanitizePose(input.pose, me.pose);
      const batch = input.batch;
      if (batch && Number.isSafeInteger(batch.id) && batch.id > me.lastBatchId && Array.isArray(batch.actions)) {
        me.lastBatchId = batch.id;
        for (const action of batch.actions.slice(0, LOBBY_BATCH_LIMIT)) {
          applyAction(me, action, nowMs);
        }
      }
    } else if (input.spawn && nowMs >= me.respawnAt) {
      me.pose = sanitizePose(input.spawn, me.pose);
      me.hp = 100;
      me.armor = 100;
      me.life++;
      me.respawnAt = 0;
      me.protectedUntil = nowMs + SPAWN_PROTECTION_MS;
      me.lastDeath = null;
    }
  }

  const lastEventId = typeof input.lastEventId === "number" && Number.isSafeInteger(input.lastEventId) ? input.lastEventId : 0;
  return {
    ok: true,
    serverTime: nowMs,
    players: Array.from(players.values())
      .filter((player) => player !== me)
      .map((player) => playerSnapshot(player, nowMs)),
    events: eventRing.filter((event) => event.id > lastEventId && (event.actorId !== me.id || event.type !== "shot")),
    lastEventId: nextEventId - 1,
    me: ownSnapshot(me, nowMs),
    playerCount: players.size,
    maxPlayers: LOBBY_MAX_PLAYERS,
  };
}

function applyAction(actor: LobbyPlayerRecord, event: unknown, nowMs: number): DmLobbyEvent | null {
  if (actor.hp <= 0 || !event || typeof event !== "object") return null;
  const raw = event as Record<string, unknown>;
  const weaponId = sanitizeWeaponId(raw.weaponId);
  if (!Object.hasOwn(WEAPONS, weaponId)) return null;

  if (raw.type === "shot") {
    const origin = sanitizeVec3(raw.origin);
    const dir = sanitizeVec3(raw.dir);
    if (!origin || !dir) return null;
    actor.protectedUntil = 0;
    return pushEvent(actor, { type: "shot", origin, dir, weaponId, end: sanitizeVec3(raw.end) ?? undefined }, nowMs);
  }
  if (raw.type !== "hit" || typeof raw.targetId !== "string") return null;

  const target = players.get(raw.targetId);
  if (!target || target === actor || target.life !== raw.targetLife) return null;
  actor.protectedUntil = 0;
  if (target.hp <= 0 || target.protectedUntil > nowMs) return null;

  const headshot = raw.headshot === true;
  const weapon = WEAPONS[weaponId as WeaponId];
  const damage = Math.round(weapon.damage * (headshot ? weapon.headshotMult : 1));
  const absorbed = Math.min(target.armor, Math.round(damage * 0.45));
  target.armor -= absorbed;
  target.hp = Math.max(0, target.hp - Math.max(1, damage - Math.round(absorbed * 0.65)));
  const hit = pushEvent(actor, { type: "hit", targetId: target.id, targetLife: target.life, weaponId, headshot }, nowMs);
  if (target.hp === 0) {
    target.deaths++;
    target.respawnAt = nowMs + LOBBY_RESPAWN_MS;
    target.lastDeath = { killerName: actor.name, weaponId, headshot };
    actor.kills++;
    actor.score += headshot ? 12 : 10;
    actor.hp = Math.min(100, actor.hp + 25);
    actor.armor = Math.min(100, actor.armor + 15);
    pushEvent(actor, { type: "kill", victimId: target.id, victimName: target.name, weaponId, headshot }, nowMs);
  }
  return hit;
}

export function postLobbyEvent(
  input: { playerId?: string; token?: string; event?: unknown },
  nowMs = Date.now(),
): DmLobbyEventResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const actor = players.get(input.playerId ?? "");
  if (!actor || actor.token !== input.token) return { ok: false, error: "Invalid lobby session." };
  actor.lastSeenMs = nowMs;
  const event = applyAction(actor, input.event, nowMs);
  if (!event) return { ok: false, error: "Invalid lobby action." };
  return { ok: true, eventId: event.id, serverTime: nowMs };
}

export function leaveLobby(
  playerId: unknown,
  token: unknown,
  nowMs = Date.now(),
): DmLobbyLeaveResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  if (typeof playerId !== "string" || typeof token !== "string") {
    return { ok: false, error: "Invalid lobby session." };
  }
  const existing = players.get(playerId);
  if (!existing || existing.token !== token) {
    return { ok: true, removed: false, status: buildStatus() };
  }
  players.delete(playerId);
  return { ok: true, removed: true, status: buildStatus() };
}

/** Test-only helper to clear in-memory lobby state cleanly. */
export function resetLobbyForTests(): void {
  players.clear();
  eventRing.length = 0;
  nextEventId = 1;
  nextColorSlot = 0;
}
