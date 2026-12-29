import crypto from "node:crypto";
import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";

export type RoleBadgeStyle = "pill" | "tag" | "outline";

export type DisplayRole = {
  id: string;
  name: string;
  color: string;
  textColor: string;
  borderColor?: string | null;
  style: RoleBadgeStyle;
  uppercase: boolean;
  bold: boolean;
  rainbow?: boolean;
  icon?: string | null;
  description?: string | null;
  createdAt: string;
};

export type RoleBadgeData = {
  id: string;
  name: string;
  color: string;
  textColor: string;
  borderColor?: string | null;
  style: RoleBadgeStyle;
  uppercase: boolean;
  bold: boolean;
  rainbow?: boolean;
  icon?: string | null;
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function rolesFilePath(): string {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "roles.json");
}

function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const s = raw.trim();
  return HEX_COLOR_RE.test(s) ? s.toLowerCase() : fallback;
}

function normalizeStyle(raw: unknown): RoleBadgeStyle {
  return raw === "tag" || raw === "outline" ? raw : "pill";
}

function sanitizeRoleRecord(raw: unknown): DisplayRole | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 24) : "";
  if (!id || !name) return null;
  const color = normalizeHex(r.color, "#6d1a2c");
  const textColor = normalizeHex(r.textColor, "#ffffff");
  const borderColor =
    typeof r.borderColor === "string" && HEX_COLOR_RE.test(r.borderColor.trim())
      ? r.borderColor.trim().toLowerCase()
      : null;
  const icon =
    typeof r.icon === "string" && r.icon.trim()
      ? r.icon.trim().slice(0, 4)
      : null;
  const description =
    typeof r.description === "string" && r.description.trim()
      ? r.description.trim().slice(0, 120)
      : null;
  return {
    id,
    name,
    color,
    textColor,
    borderColor,
    style: normalizeStyle(r.style),
    uppercase: r.uppercase !== false,
    bold: r.bold !== false,
    rainbow: Boolean(r.rainbow),
    icon,
    description,
    createdAt: typeof r.createdAt === "string" ? r.createdAt : new Date().toISOString(),
  };
}

export function loadRoles(): DisplayRole[] {
  const res = readJsonSafe<unknown[]>(rolesFilePath());
  if (res.status !== "ok" || !Array.isArray(res.value)) return [];
  return res.value
    .map(sanitizeRoleRecord)
    .filter((r): r is DisplayRole => Boolean(r));
}

export function saveRoles(roles: DisplayRole[]): void {
  writeJsonAtomic(rolesFilePath(), roles, 2);
}

export function toRoleBadge(role: DisplayRole | null | undefined): RoleBadgeData | null {
  if (!role) return null;
  return {
    id: role.id,
    name: role.name,
    color: role.color,
    textColor: role.textColor,
    borderColor: role.borderColor ?? null,
    style: role.style,
    uppercase: role.uppercase,
    bold: role.bold,
    rainbow: Boolean(role.rainbow),
    icon: role.icon ?? null,
  };
}

export function getRoleMap(): Map<string, DisplayRole> {
  const map = new Map<string, DisplayRole>();
  for (const r of loadRoles()) map.set(r.id, r);
  return map;
}

export function getRoleBadgeById(roleId: string | null | undefined): RoleBadgeData | null {
  if (!roleId) return null;
  const role = loadRoles().find((r) => r.id === roleId);
  return toRoleBadge(role);
}

export function createRole(input: Record<string, unknown>): {
  ok: true;
  role: DisplayRole;
  roles: DisplayRole[];
} | {
  ok: false;
  error: string;
} {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 24) : "";
  if (name.length < 1) {
    return { ok: false, error: "Role name is required." };
  }
  const roles = loadRoles();
  if (roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: "A role with that name already exists." };
  }
  const role: DisplayRole = {
    id: `role-${crypto.randomBytes(6).toString("hex")}`,
    name,
    color: normalizeHex(input.color, "#6d1a2c"),
    textColor: normalizeHex(input.textColor, "#ffffff"),
    borderColor:
      typeof input.borderColor === "string" && HEX_COLOR_RE.test(input.borderColor.trim())
        ? input.borderColor.trim().toLowerCase()
        : null,
    style: normalizeStyle(input.style),
    uppercase: input.uppercase !== false,
    bold: input.bold !== false,
    rainbow: Boolean(input.rainbow),
    icon:
      typeof input.icon === "string" && input.icon.trim()
        ? input.icon.trim().slice(0, 4)
        : null,
    description:
      typeof input.description === "string" && input.description.trim()
        ? input.description.trim().slice(0, 120)
        : null,
    createdAt: new Date().toISOString(),
  };
  const next = [...roles, role];
  saveRoles(next);
  return { ok: true, role, roles: next };
}

export function updateRole(
  id: string,
  input: Record<string, unknown>,
): {
  ok: true;
  role: DisplayRole;
  roles: DisplayRole[];
} | {
  ok: false;
  error: string;
} {
  const roles = loadRoles();
  const idx = roles.findIndex((r) => r.id === id);
  if (idx === -1) return { ok: false, error: "Role not found." };
  const curr = roles[idx];
  const name =
    "name" in input && typeof input.name === "string"
      ? input.name.trim().slice(0, 24)
      : curr.name;
  if (!name) return { ok: false, error: "Role name cannot be empty." };
  if (
    name.toLowerCase() !== curr.name.toLowerCase() &&
    roles.some((r, i) => i !== idx && r.name.toLowerCase() === name.toLowerCase())
  ) {
    return { ok: false, error: "Another role already uses that name." };
  }
  const updated: DisplayRole = {
    ...curr,
    name,
    color: "color" in input ? normalizeHex(input.color, curr.color) : curr.color,
    textColor:
      "textColor" in input ? normalizeHex(input.textColor, curr.textColor) : curr.textColor,
    borderColor:
      "borderColor" in input
        ? typeof input.borderColor === "string" && HEX_COLOR_RE.test(input.borderColor.trim())
          ? input.borderColor.trim().toLowerCase()
          : null
        : curr.borderColor ?? null,
    style: "style" in input ? normalizeStyle(input.style) : curr.style,
    uppercase: "uppercase" in input ? Boolean(input.uppercase) : curr.uppercase,
    bold: "bold" in input ? Boolean(input.bold) : curr.bold,
    rainbow: "rainbow" in input ? Boolean(input.rainbow) : Boolean(curr.rainbow),
    icon:
      "icon" in input
        ? typeof input.icon === "string" && input.icon.trim()
          ? input.icon.trim().slice(0, 4)
          : null
        : curr.icon ?? null,
    description:
      "description" in input
        ? typeof input.description === "string" && input.description.trim()
          ? input.description.trim().slice(0, 120)
          : null
        : curr.description ?? null,
  };
  const next = [...roles];
  next[idx] = updated;
  saveRoles(next);
  return { ok: true, role: updated, roles: next };
}

export function deleteRole(id: string): {
  ok: true;
  roles: DisplayRole[];
} | {
  ok: false;
  error: string;
} {
  const roles = loadRoles();
  const next = roles.filter((r) => r.id !== id);
  if (next.length === roles.length) return { ok: false, error: "Role not found." };
  saveRoles(next);
  return { ok: true, roles: next };
}
