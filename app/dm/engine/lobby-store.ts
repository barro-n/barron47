// Pure in-memory store for the single persistent Constant Strike 2 Public Deathmatch Lobby.
// Zero React/DOM/Node-only imports so Node tests can run it directly with --experimental-strip-types.

export const LOBBY_ID = "public";
export const LOBBY_MAP = "Switchyard";
export const LOBBY_MODE = "deathmatch";
export const LOBBY_MAX_PLAYERS = 12;
export const LOBBY_STALE_MS = 8000;
export const LOBBY_EVENT_BUFFER = 100;

export interface DmLobbyVec3 {
  x: number;
  y: number;
  z: number;
}

export interface DmLobbyPlayerSummary {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  colorIndex: number;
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
  alive: boolean;
  hp: number;
  firing: boolean;
  pingTs?: number;
}

export interface DmLobbyRemotePlayer extends DmLobbyPose {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  colorIndex: number;
  lastSeenMs: number;
}

export type DmLobbyEventPayload =
  | {
      type: "shot";
      origin: DmLobbyVec3;
      dir: DmLobbyVec3;
      weaponId: string;
      end?: DmLobbyVec3;
    }
  | {
      type: "hit";
      targetId: string;
      damage: number;
      headshot: boolean;
      weaponId: string;
    }
  | {
      type: "kill";
      victimId: string;
      weaponId: string;
      headshot: boolean;
    }
  | {
      type: "respawn";
    };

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
  me: {
    id: string;
    name: string;
    kills: number;
    deaths: number;
    colorIndex: number;
  };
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
  kills: number;
  deaths: number;
  colorIndex: number;
  lastSeenMs: number;
  pose: DmLobbyPose;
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
    alive: typeof r.alive === "boolean" ? r.alive : prev.alive,
    hp: Math.round(finiteOr(r.hp, prev.hp, 0, 100)),
    firing: typeof r.firing === "boolean" ? r.firing : false,
    pingTs: typeof r.pingTs === "number" && Number.isFinite(r.pingTs) ? r.pingTs : prev.pingTs,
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
    alive: true,
    hp: 100,
    firing: false,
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
      kills: rec.kills,
      deaths: rec.deaths,
      colorIndex: rec.colorIndex,
    });
  }
  list.sort((a, b) => {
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

export function joinLobby(
  input: { name?: string; existingId?: string; existingToken?: string } = {},
  nowMs = Date.now(),
): DmLobbyJoinResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const name = sanitizeCallsign(input.name);

  if (typeof input.existingId === "string" && input.existingId.length > 0) {
    const existing = players.get(input.existingId);
    if (existing && (!input.existingToken || existing.token === input.existingToken)) {
      existing.name = name;
      existing.lastSeenMs = nowMs;
      return {
        ok: true,
        playerId: existing.id,
        token: existing.token,
        status: buildStatus(),
        serverTime: nowMs,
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
    kills: 0,
    deaths: 0,
    colorIndex,
    lastSeenMs: nowMs,
    pose: defaultPose(),
  };
  players.set(id, rec);

  return {
    ok: true,
    playerId: id,
    token,
    status: buildStatus(),
    serverTime: nowMs,
  };
}

export function syncLobby(
  input: {
    playerId?: string;
    token?: string;
    pose?: Partial<DmLobbyPose>;
    lastEventId?: number;
  },
  nowMs = Date.now(),
): DmLobbySyncResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const playerId = typeof input.playerId === "string" ? input.playerId : "";
  const token = typeof input.token === "string" ? input.token : "";
  const me = players.get(playerId);
  if (!me || me.token !== token) {
    return { ok: false, error: "Invalid lobby session." };
  }

  me.lastSeenMs = nowMs;
  if (input.pose) {
    me.pose = sanitizePose(input.pose, me.pose);
  }

  const lastEventId =
    typeof input.lastEventId === "number" && Number.isFinite(input.lastEventId)
      ? Math.max(0, Math.floor(input.lastEventId))
      : 0;

  const others: DmLobbyRemotePlayer[] = [];
  for (const rec of players.values()) {
    if (rec.id === me.id) continue;
    others.push({
      id: rec.id,
      name: rec.name,
      kills: rec.kills,
      deaths: rec.deaths,
      colorIndex: rec.colorIndex,
      lastSeenMs: rec.lastSeenMs,
      ...rec.pose,
    });
  }

  const events: DmLobbyEvent[] = [];
  for (const evt of eventRing) {
    if (evt.id > lastEventId && evt.actorId !== me.id) {
      events.push(evt);
    }
  }

  return {
    ok: true,
    serverTime: nowMs,
    players: others,
    events,
    me: {
      id: me.id,
      name: me.name,
      kills: me.kills,
      deaths: me.deaths,
      colorIndex: me.colorIndex,
    },
    playerCount: players.size,
    maxPlayers: LOBBY_MAX_PLAYERS,
  };
}

export function postLobbyEvent(
  input: {
    playerId?: string;
    token?: string;
    event?: unknown;
  },
  nowMs = Date.now(),
): DmLobbyEventResult | DmLobbyErrorResult {
  pruneStale(nowMs);
  const playerId = typeof input.playerId === "string" ? input.playerId : "";
  const token = typeof input.token === "string" ? input.token : "";
  const actor = players.get(playerId);
  if (!actor || actor.token !== token) {
    return { ok: false, error: "Invalid lobby session." };
  }
  actor.lastSeenMs = nowMs;

  if (!input.event || typeof input.event !== "object") {
    return { ok: false, error: "Invalid event payload." };
  }
  const raw = input.event as Record<string, unknown>;
  const type = raw.type;

  let payload: DmLobbyEventPayload | null = null;
  if (type === "shot") {
    const origin = sanitizeVec3(raw.origin);
    const dir = sanitizeVec3(raw.dir);
    if (!origin || !dir) return { ok: false, error: "Invalid shot event." };
    const end = sanitizeVec3(raw.end) ?? undefined;
    payload = {
      type: "shot",
      origin,
      dir,
      weaponId: sanitizeWeaponId(raw.weaponId),
      end,
    };
  } else if (type === "hit") {
    const targetId = typeof raw.targetId === "string" ? raw.targetId : "";
    if (!targetId || targetId === actor.id || !players.has(targetId)) {
      return { ok: false, error: "Invalid hit target." };
    }
    payload = {
      type: "hit",
      targetId,
      damage: Math.round(finiteOr(raw.damage, 0, 1, 250)),
      headshot: Boolean(raw.headshot),
      weaponId: sanitizeWeaponId(raw.weaponId),
    };
  } else if (type === "kill") {
    const victimId = typeof raw.victimId === "string" ? raw.victimId : "";
    const victim = players.get(victimId);
    if (!victim || victim.id === actor.id) {
      return { ok: false, error: "Invalid kill victim." };
    }
    actor.kills += 1;
    victim.deaths += 1;
    victim.pose.alive = false;
    victim.pose.hp = 0;
    payload = {
      type: "kill",
      victimId,
      weaponId: sanitizeWeaponId(raw.weaponId),
      headshot: Boolean(raw.headshot),
    };
  } else if (type === "respawn") {
    actor.pose.alive = true;
    actor.pose.hp = 100;
    payload = { type: "respawn" };
  } else {
    return { ok: false, error: "Unknown event type." };
  }

  const evt = pushEvent(actor, payload, nowMs);
  return {
    ok: true,
    eventId: evt.id,
    serverTime: nowMs,
  };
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
