"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getFlagLabel, getFlagOptions, getFlagUrl } from "@/app/lib/flags";

type AccountUser = {
  id: string;
  tier: "t1" | "t2";
  username: string;
  email: string | null;
  role: "admin" | "user";
  emailVerified: boolean;
  avatarUrl?: string | null;
  color?: string | null;
  flag?: string | null;
  bio?: string | null;
  tvPassphrase?: string | null;
  visibleScores?: { tetris?: boolean; typesite?: boolean; highcard?: boolean };
  createdAt?: string;
};

const COLOR_SWATCHES = [
  "#6d1a2c",
  "#cc0000",
  "#1d4ed8",
  "#0284c7",
  "#15803d",
  "#b45309",
  "#7e22ce",
  "#111827",
];

/** Center-crop and downscale an uploaded image file to a small 96x96 JPEG data URL. */
function downscaleAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const SIZE = 96;
        const canvas = document.createElement("canvas");
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        const side = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - side) / 2);
        const sy = Math.floor((img.height - side) / 2);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read image file."));
    };
    img.src = objectUrl;
  });
}

export default function AccountPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upgradeEmail, setUpgradeEmail] = useState("");
  const [draftColor, setDraftColor] = useState("#6d1a2c");
  const [draftAvatar, setDraftAvatar] = useState<string | null>(null);
  const [draftFlag, setDraftFlag] = useState<string | null>(null);
  const [draftBio, setDraftBio] = useState("");
  const [draftVisibleScores, setDraftVisibleScores] = useState({
    tetris: true,
    typesite: true,
    highcard: true,
  });
  const [busy, setBusy] = useState(false);

  const flagOptions = useMemo(() => getFlagOptions(), []);
  const draftFlagUrl = getFlagUrl(draftFlag);
  const draftFlagLabel = getFlagLabel(draftFlag);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const data = (await res.json()) as { user?: AccountUser };
      setUser(data.user ?? null);
      if (data.user) {
        setDraftColor(data.user.color || "#6d1a2c");
        setDraftAvatar(data.user.avatarUrl || null);
        setDraftFlag(data.user.flag || null);
        setDraftBio(data.user.bio || "");
        setDraftVisibleScores({
          tetris: data.user.visibleScores?.tetris !== false,
          typesite: data.user.visibleScores?.typesite !== false,
          highcard: data.user.visibleScores?.highcard !== false,
        });
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("verified") === "1") {
        setStatus("Your email address has been verified.");
      } else if (params.get("verify_error")) {
        setError("Verification link is invalid or expired. Please request a new one.");
      }
      void loadSession();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadSession]);

  async function sendVerification() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/send-verification", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        alreadyVerified?: boolean;
        sentTo?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not send verification email.");
        return;
      }
      if (data.alreadyVerified) {
        setStatus("Your email is already verified.");
        void loadSession();
      } else {
        setStatus(`Verification link sent to ${data.sentTo ?? user?.email ?? "your email"}.`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUpgrade(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/upgrade-t2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: upgradeEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        emailSent?: boolean;
        user?: AccountUser;
      };
      if (!res.ok) {
        setError(data.error || "Could not upgrade account.");
        return;
      }
      if (data.user) setUser(data.user);
      setUpgradeEmail("");
      setStatus(
        data.emailSent
          ? "Upgraded to T2! Check your email for the verification link."
          : "Upgraded to T2! Click Send Link to verify your email.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAvatarChange(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await downscaleAvatar(file);
      setDraftAvatar(dataUrl);
    } catch {
      setError("Could not process that image. Try a JPG, PNG, or WebP file.");
    }
  }

  async function handleSaveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          color: draftColor,
          avatarUrl: draftAvatar,
          flag: draftFlag,
          bio: draftBio,
          visibleScores: draftVisibleScores,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; user?: AccountUser };
      if (!res.ok) {
        setError(data.error || "Could not save profile.");
        return;
      }
      if (data.user) {
        setUser(data.user);
        setDraftColor(data.user.color || "#6d1a2c");
        setDraftAvatar(data.user.avatarUrl || null);
        setDraftFlag(data.user.flag || null);
        setDraftBio(data.user.bio || "");
        setDraftVisibleScores({
          tetris: data.user.visibleScores?.tetris !== false,
          typesite: data.user.visibleScores?.typesite !== false,
          highcard: data.user.visibleScores?.highcard !== false,
        });
      }
      setStatus("Profile saved!");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "#e8e8ec",
        color: "#000000",
        fontFamily: "Tahoma, Verdana, Arial, sans-serif",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: "460px",
          background: "#f8f8fa",
          border: "2px solid #4a0f1c",
          borderRadius: "6px 6px 0 0",
          boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            background: "linear-gradient(180deg, #a23049 0%, #7d1d32 18%, #6d1a2c 82%, #4a0f1c 100%)",
            color: "#ffffff",
            fontWeight: "bold",
            fontSize: "12px",
            padding: "6px 10px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>barron47.com &mdash; Account</span>
          <Link href="/" style={{ color: "#ffffff", fontSize: "11px" }}>
            Home
          </Link>
        </div>

        <div style={{ padding: "18px", display: "grid", gap: "14px", fontSize: "12px" }}>
          {loading && <div>Loading account...</div>}

          {!loading && !user && (
            <div style={{ display: "grid", gap: "10px" }}>
              <p style={{ margin: 0 }}>You are not currently signed in.</p>
              <Link
                href="/login?next=/account"
                style={{
                  display: "inline-block",
                  textAlign: "center",
                  padding: "7px 14px",
                  background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                  color: "#ffffff",
                  border: "1px solid #4a0f1c",
                  textDecoration: "none",
                  fontWeight: "bold",
                }}
              >
                Sign In
              </Link>
            </div>
          )}

          {!loading && user && (
            <>
              <div
                style={{
                  background: "#ffffff",
                  border: "1px solid #a87b86",
                  padding: "12px",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <b>Username:</b>
                  <span>{user.username}</span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                  <b>Account Tier:</b>
                  <span
                    style={{
                      padding: "2px 7px",
                      fontSize: "10px",
                      fontWeight: "bold",
                      color: "#ffffff",
                      background: user.tier === "t2" && user.emailVerified ? "#1d4ed8" : "#4b5563",
                      borderRadius: "2px",
                    }}
                  >
                    {user.tier === "t2" && user.emailVerified
                      ? "T2 · FULL"
                      : user.tier === "t2"
                        ? "T2 (UNVERIFIED → TREATED AS T1)"
                        : "T1 · BASIC"}
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <b>Email:</b>
                  <span>{user.email || "None (T1 basic account)"}</span>
                </div>

                {user.tier === "t2" && user.email && (
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                    <b>Email Status:</b>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span
                        style={{
                          padding: "2px 7px",
                          fontSize: "10px",
                          fontWeight: "bold",
                          color: "#ffffff",
                          background: user.emailVerified ? "#15803d" : "#b45309",
                          borderRadius: "2px",
                        }}
                      >
                        {user.emailVerified ? "VERIFIED" : "UNVERIFIED"}
                      </span>
                      {!user.emailVerified && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void sendVerification()}
                          style={{
                            padding: "2px 7px",
                            fontSize: "10px",
                            fontWeight: "bold",
                            cursor: "pointer",
                            border: "1px solid #4a0f1c",
                            background: "#ffffff",
                            color: "#4a0f1c",
                          }}
                        >
                          Send Link
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <b>Role:</b>
                  <span style={{ textTransform: "uppercase" }}>{user.role}</span>
                </div>

                {user.createdAt && (
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <b>Created:</b>
                    <span>{new Date(user.createdAt).toLocaleDateString()}</span>
                  </div>
                )}

                {user.tvPassphrase && (
                  <div
                    style={{
                      display: "grid",
                      gap: "4px",
                      paddingTop: "8px",
                      marginTop: "4px",
                      borderTop: "1px solid #e8e8ec",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <b>Univision Passphrase:</b>
                      <button
                        type="button"
                        onClick={() => {
                          if (user.tvPassphrase && navigator.clipboard) {
                            void navigator.clipboard.writeText(user.tvPassphrase);
                            setStatus("Univision passphrase copied.");
                          }
                        }}
                        style={{
                          padding: "2px 8px",
                          fontSize: "10px",
                          fontWeight: "bold",
                          cursor: "pointer",
                          border: "1px solid #4a0f1c",
                          background: "#ffffff",
                          color: "#4a0f1c",
                        }}
                      >
                        Copy
                      </button>
                    </div>
                    <code
                      style={{
                        display: "block",
                        padding: "6px 8px",
                        background: "#f4f4f6",
                        border: "1px solid #d4d4d8",
                        fontSize: "12px",
                        wordBreak: "break-word",
                      }}
                    >
                      {user.tvPassphrase}
                    </code>
                    {!user.emailVerified && (
                      <span style={{ fontSize: "10px", color: "#52525b" }}>
                        Requires a verified Tier 2 email to unlock Univision.
                      </span>
                    )}
                  </div>
                )}
              </div>

              {status && (
                <div style={{ background: "#ecfdf5", border: "1px solid #15803d", color: "#065f46", padding: "8px" }}>
                  {status}
                </div>
              )}
              {error && (
                <div role="alert" style={{ background: "#fef2f2", border: "1px solid #cc0000", color: "#991b1b", padding: "8px" }}>
                  {error}
                </div>
              )}

              {user.tier === "t1" && (
                <form
                  onSubmit={handleUpgrade}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "12px",
                    display: "grid",
                    gap: "8px",
                  }}
                >
                  <b>Upgrade to T2 (add &amp; verify your email)</b>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <input
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={upgradeEmail}
                      onChange={(e) => setUpgradeEmail(e.target.value)}
                      style={{ flex: 1, height: "28px", padding: "0 6px", border: "1px solid #a87b86" }}
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      style={{
                        height: "28px",
                        padding: "0 12px",
                        background: "#6d1a2c",
                        color: "#ffffff",
                        border: "1px solid #4a0f1c",
                        fontWeight: "bold",
                        cursor: "pointer",
                      }}
                    >
                      Upgrade
                    </button>
                  </div>
                </form>
              )}

              <form
                onSubmit={handleSaveProfile}
                style={{
                  background: "#ffffff",
                  border: "1px solid #a87b86",
                  padding: "12px",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <b>Profile Customization</b>

                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: "50%",
                      overflow: "hidden",
                      border: "2px solid #4a0f1c",
                      background: "#e8e8ec",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      fontWeight: "bold",
                      fontSize: "18px",
                      color: draftColor,
                    }}
                  >
                    {draftAvatar ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={draftAvatar}
                        alt="Profile preview"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    ) : (
                      user.username.slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <div style={{ display: "grid", gap: "5px", minWidth: 0 }}>
                    <span style={{ fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                      Preview:{" "}
                      {draftFlagUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={draftFlagUrl}
                          alt={draftFlagLabel || ""}
                          width={18}
                          height={12}
                          style={{
                            width: 18,
                            height: 12,
                            imageRendering: "pixelated",
                            border: "1px solid rgba(0,0,0,0.25)",
                          }}
                        />
                      )}
                      <b style={{ color: draftColor }}>&lt;{user.username}&gt;</b> hello!
                    </span>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                      <label
                        style={{
                          padding: "3px 8px",
                          fontSize: "11px",
                          fontWeight: "bold",
                          border: "1px solid #404040",
                          background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                          cursor: "pointer",
                        }}
                      >
                        Upload Photo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          style={{ display: "none" }}
                          onChange={(e) => void handleAvatarChange(e.target.files?.[0])}
                        />
                      </label>
                      {draftAvatar && (
                        <button
                          type="button"
                          onClick={() => setDraftAvatar(null)}
                          style={{ fontSize: "10px", padding: "3px 6px", cursor: "pointer" }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <b style={{ fontSize: "11px" }}>Flag:</b>
                  {draftFlagUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={draftFlagUrl}
                      alt={draftFlagLabel || ""}
                      title={draftFlagLabel || undefined}
                      width={24}
                      height={16}
                      style={{
                        width: 24,
                        height: 16,
                        imageRendering: "pixelated",
                        border: "1px solid #404040",
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <span
                      style={{
                        display: "inline-grid",
                        placeItems: "center",
                        width: 24,
                        height: 16,
                        border: "1px dashed #999",
                        fontSize: "9px",
                        color: "#666",
                        flexShrink: 0,
                      }}
                    >
                      --
                    </span>
                  )}
                  <select
                    aria-label="Select flag"
                    value={draftFlag || ""}
                    onChange={(e) => setDraftFlag(e.target.value || null)}
                    style={{
                      flex: 1,
                      minWidth: "150px",
                      height: "26px",
                      fontSize: "11px",
                      border: "1px solid #a87b86",
                      background: "#ffffff",
                      color: "#000000",
                    }}
                  >
                    <option value="">No flag</option>
                    {flagOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.name} ({opt.code.toUpperCase()})
                      </option>
                    ))}
                  </select>
                  {draftFlag && (
                    <button
                      type="button"
                      onClick={() => setDraftFlag(null)}
                      style={{ fontSize: "10px", padding: "3px 6px", cursor: "pointer" }}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <b style={{ fontSize: "11px" }}>Username color:</b>
                  {COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      aria-label={`Set color ${sw}`}
                      onClick={() => setDraftColor(sw)}
                      style={{
                        width: 18,
                        height: 18,
                        border: draftColor.toLowerCase() === sw ? "2px solid #000" : "1px solid #666",
                        background: sw,
                        cursor: "pointer",
                        padding: 0,
                      }}
                    />
                  ))}
                  <input
                    type="color"
                    value={draftColor}
                    aria-label="Custom username color"
                    onChange={(e) => setDraftColor(e.target.value)}
                    style={{ width: 24, height: 22, padding: 0, border: "1px solid #666", cursor: "pointer" }}
                  />
                </div>

                <label style={{ display: "grid", gap: "4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px" }}>
                    <b>Description / Bio:</b>
                    <span style={{ color: "#666666" }}>{draftBio.length}/300</span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={300}
                    placeholder="Write a short bio for your public profile…"
                    value={draftBio}
                    onChange={(e) => setDraftBio(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      border: "1px solid #a87b86",
                      background: "#ffffff",
                      color: "#000000",
                      fontSize: "12px",
                      fontFamily: "inherit",
                      resize: "vertical",
                    }}
                  />
                </label>

                <div style={{ display: "grid", gap: "5px", fontSize: "11px" }}>
                  <span style={{ fontWeight: "bold", color: "#333333" }}>Scores shown on profile</span>
                  <div style={{ display: "flex", gap: "14px", flexWrap: "wrap" }}>
                    {([
                      ["tetris", "Tetris"],
                      ["typesite", "TypeSite"],
                      ["highcard", "HIGHCARD"],
                    ] as const).map(([key, label]) => (
                      <label key={key} style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={draftVisibleScores[key]}
                          onChange={(e) =>
                            setDraftVisibleScores((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <button
                    type="submit"
                    disabled={busy}
                    style={{
                      flex: 1,
                      height: "28px",
                      background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                      color: "#ffffff",
                      border: "1px solid #4a0f1c",
                      fontWeight: "bold",
                      cursor: "pointer",
                    }}
                  >
                    {busy ? "Saving..." : "Save Profile"}
                  </button>
                  <Link
                    href={`/u/${encodeURIComponent(user.username)}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      height: "28px",
                      padding: "0 10px",
                      border: "1px solid #404040",
                      background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                      color: "#000000",
                      fontSize: "11px",
                      fontWeight: "bold",
                      textDecoration: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Preview Profile ↗
                  </Link>
                </div>
              </form>

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  style={{
                    height: "28px",
                    padding: "0 12px",
                    border: "1px solid #404040",
                    background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                    fontWeight: "bold",
                    cursor: "pointer",
                  }}
                >
                  Sign Out
                </button>
              </div>

              <div
                style={{
                  fontSize: "10px",
                  textAlign: "center",
                  color: "#555555",
                  paddingTop: "8px",
                  borderTop: "1px solid #d4d4d8",
                  lineHeight: 1.35,
                }}
              >
                Your data is safe.{" "}
                <a
                  href="https://docs.barron47.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#6d1a2c", fontWeight: "bold", textDecoration: "underline" }}
                >
                  Here&apos;s how you know.
                </a>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
