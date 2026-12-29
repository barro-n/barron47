"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RoleBadge } from "@/app/components/RoleBadge";
import type { DisplayRole, RoleBadgeStyle } from "@/app/lib/roles-store";

type SimpleUser = {
  id: string;
  username: string;
  role: "admin" | "user";
  customRoleId?: string | null;
};

const COLOR_PRESETS = [
  "#6d1a2c",
  "#000000",
  "#1d4ed8",
  "#0f766e",
  "#15803d",
  "#b45309",
  "#b91c1c",
  "#6d28d9",
  "#3f3f46",
];

export function RolesEditor() {
  const [roles, setRoles] = useState<DisplayRole[]>([]);
  const [users, setUsers] = useState<SimpleUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#6d1a2c");
  const [textColor, setTextColor] = useState("#ffffff");
  const [borderColor, setBorderColor] = useState("");
  const [style, setStyle] = useState<RoleBadgeStyle>("pill");
  const [uppercase, setUppercase] = useState(true);
  const [bold, setBold] = useState(true);
  const [rainbow, setRainbow] = useState(false);
  const [icon, setIcon] = useState("");
  const [description, setDescription] = useState("");

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setColor("#6d1a2c");
    setTextColor("#ffffff");
    setBorderColor("");
    setStyle("pill");
    setUppercase(true);
    setBold(true);
    setRainbow(false);
    setIcon("");
    setDescription("");
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesRes, usersRes] = await Promise.all([
        fetch("/api/admin/roles", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/admin/users", { credentials: "same-origin", cache: "no-store" }),
      ]);
      if (rolesRes.ok) {
        const rd = (await rolesRes.json()) as { roles?: DisplayRole[] };
        if (Array.isArray(rd.roles)) setRoles(rd.roles);
      }
      if (usersRes.ok) {
        const ud = (await usersRes.json()) as { users?: SimpleUser[] };
        if (Array.isArray(ud.users)) setUsers(ud.users);
      }
    } catch {
      setError("Failed to load roles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      const payload = {
        name,
        color,
        textColor,
        borderColor: borderColor.trim() || null,
        style,
        uppercase,
        bold,
        rainbow,
        icon: icon.trim() || null,
        description: description.trim() || null,
      };
      const url = editingId
        ? `/api/admin/roles/${encodeURIComponent(editingId)}`
        : "/api/admin/roles";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        roles?: DisplayRole[];
      };
      if (!res.ok) {
        setError(data.error || "Could not save role.");
        return;
      }
      if (Array.isArray(data.roles)) setRoles(data.roles);
      setStatus(editingId ? `Updated role "${name}".` : `Created role "${name}".`);
      resetForm();
    } catch {
      setError("Network error while saving role.");
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = (r: DisplayRole) => {
    setEditingId(r.id);
    setName(r.name);
    setColor(r.color);
    setTextColor(r.textColor);
    setBorderColor(r.borderColor || "");
    setStyle(r.style);
    setUppercase(r.uppercase);
    setBold(r.bold);
    setRainbow(Boolean(r.rainbow));
    setIcon(r.icon || "");
    setDescription(r.description || "");
    setError(null);
    setStatus(null);
  };

  const handleDelete = async (r: DisplayRole) => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/admin/roles/${encodeURIComponent(r.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        roles?: DisplayRole[];
        users?: SimpleUser[];
      };
      if (!res.ok) {
        setError(data.error || "Could not delete role.");
        return;
      }
      if (Array.isArray(data.roles)) setRoles(data.roles);
      if (Array.isArray(data.users)) setUsers(data.users);
      if (editingId === r.id) resetForm();
      setStatus(`Deleted role "${r.name}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignUser = async (userId: string, customRoleId: string | null) => {
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customRoleId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        users?: SimpleUser[];
      };
      if (!res.ok) {
        setError(data.error || "Could not assign role.");
        return;
      }
      if (Array.isArray(data.users)) setUsers(data.users);
      setStatus("Updated user role.");
    } catch {
      setError("Network error while assigning role.");
    }
  };

  const previewBadge = {
    id: "preview",
    name: name.trim() || "Role Name",
    color,
    textColor,
    borderColor: borderColor.trim() || null,
    style,
    uppercase,
    bold,
    rainbow,
    icon: icon.trim() || null,
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        style={{
          paddingBottom: "10px",
          borderBottom: "1px solid #d4d4d8",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "18px", color: "#000000" }}>Display Roles</h2>
        <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#52525b" }}>
          Create colored role badges and assign them to users. Badges appear next to names across the site (except leaderboards).
        </p>
      </div>

      {status && (
        <div style={{ background: "#ecfdf5", border: "1px solid #15803d", color: "#065f46", padding: "8px 10px", fontSize: "13px" }}>
          {status}
        </div>
      )}
      {error && (
        <div role="alert" style={{ background: "#fef2f2", border: "1px solid #cc0000", color: "#991b1b", padding: "8px 10px", fontSize: "13px" }}>
          {error}
        </div>
      )}

      {/* Role Editor Form */}
      <form
        onSubmit={handleSubmit}
        style={{
          background: "#f8f8fa",
          border: "1px solid #d4d4d8",
          padding: "14px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <strong style={{ fontSize: "13px" }}>
            {editingId ? "Edit Role" : "Create New Role"}
          </strong>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px" }}>
            <span style={{ color: "#52525b" }}>Preview:</span>
            <span style={{ fontWeight: 700, color: "#000000" }}>username</span>
            <RoleBadge role={previewBadge} size="sm" />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
          <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Role Name
            <input
              type="text"
              maxLength={24}
              placeholder="Founder, VIP, Mod…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Prefix / Icon (optional)
            <input
              type="text"
              maxLength={4}
              placeholder="e.g. *, +, #"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
            />
          </label>
          <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
            Style
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value as RoleBadgeStyle)}
            >
              <option value="pill">Pill (rounded)</option>
              <option value="tag">Tag (square)</option>
              <option value="outline">Outline</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600 }}>
            Color
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              style={{ width: "32px", height: "26px", padding: 0, border: "1px solid #d4d4d8", cursor: "pointer" }}
            />
          </label>
          <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
            {COLOR_PRESETS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Use color ${hex}`}
                onClick={() => setColor(hex)}
                style={{
                  width: "18px",
                  height: "18px",
                  borderRadius: "3px",
                  background: hex,
                  border: color.toLowerCase() === hex ? "2px solid #000000" : "1px solid rgba(0,0,0,0.25)",
                  cursor: "pointer",
                  padding: 0,
                }}
              />
            ))}
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600 }}>
            Text
            <input
              type="color"
              value={textColor}
              onChange={(e) => setTextColor(e.target.value)}
              style={{ width: "32px", height: "26px", padding: 0, border: "1px solid #d4d4d8", cursor: "pointer" }}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px" }}>
            <input
              type="checkbox"
              checked={uppercase}
              onChange={(e) => setUppercase(e.target.checked)}
            />
            Uppercase
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px" }}>
            <input
              type="checkbox"
              checked={bold}
              onChange={(e) => setBold(e.target.checked)}
            />
            Bold
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px" }}>
            <input
              type="checkbox"
              checked={rainbow}
              onChange={(e) => setRainbow(e.target.checked)}
            />
            Rainbow
          </label>
        </div>

        <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
          Description (optional)
          <input
            type="text"
            maxLength={120}
            placeholder="Internal note about this role"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <div style={{ display: "flex", gap: "8px" }}>
          <button type="submit" className="admin-btn-primary" disabled={busy}>
            {busy ? "Saving…" : editingId ? "Save Changes" : "Create Role"}
          </button>
          {editingId && (
            <button type="button" className="admin-btn-ghost" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {/* Existing Roles */}
      <div style={{ background: "#ffffff", border: "1px solid #d4d4d8", padding: "14px", display: "grid", gap: "10px" }}>
        <strong style={{ fontSize: "13px" }}>Roles ({roles.length})</strong>
        {loading ? (
          <div style={{ fontSize: "12px", color: "#52525b" }}>Loading…</div>
        ) : roles.length === 0 ? (
          <div style={{ fontSize: "12px", color: "#52525b" }}>No custom roles yet. Create one above.</div>
        ) : (
          <div style={{ display: "grid", gap: "8px" }}>
            {roles.map((r) => {
              const members = users.filter((u) => u.customRoleId === r.id);
              return (
                <div
                  key={r.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                    padding: "8px 10px",
                    border: "1px solid #e8e8ec",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "grid", gap: "3px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <RoleBadge role={r} size="md" />
                      <span style={{ fontSize: "11px", color: "#52525b" }}>
                        {members.length} {members.length === 1 ? "user" : "users"}
                      </span>
                    </div>
                    {r.description && (
                      <div style={{ fontSize: "11px", color: "#52525b" }}>{r.description}</div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      className="admin-btn-ghost"
                      onClick={() => handleEdit(r)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="admin-btn-danger"
                      onClick={() => void handleDelete(r)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Assign Roles to Users */}
      <div style={{ background: "#ffffff", border: "1px solid #d4d4d8", padding: "14px", display: "grid", gap: "10px" }}>
        <strong style={{ fontSize: "13px" }}>Assign Roles to Users</strong>
        <div style={{ display: "grid", gap: "6px", maxHeight: "320px", overflowY: "auto" }}>
          {users.map((u) => (
            <div
              key={u.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                padding: "6px 8px",
                borderBottom: "1px solid #e8e8ec",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "13px", fontWeight: 600 }}>{u.username}</span>
                {u.customRoleId ? (
                  <RoleBadge
                    role={roles.find((r) => r.id === u.customRoleId) ?? null}
                    size="xs"
                  />
                ) : null}
              </div>
              <select
                value={u.customRoleId || ""}
                onChange={(e) =>
                  void handleAssignUser(u.id, e.target.value ? e.target.value : null)
                }
                style={{ fontSize: "12px", padding: "4px 6px" }}
              >
                <option value="">No role</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
