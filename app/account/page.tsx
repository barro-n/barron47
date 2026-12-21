"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type AccountUser = {
  id: string;
  email: string;
  username: string;
  role: "admin" | "user";
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  recoveryCodesRemaining?: number;
  createdAt?: string;
};

type MfaSetupState = {
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
};

export default function AccountPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mfaSetup, setMfaSetup] = useState<MfaSetupState | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [busy, setBusy] = useState(false);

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

  async function startMfaSetup() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/mfa/setup", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Partial<MfaSetupState> & { error?: string };
      if (!res.ok || !data.secret || !data.otpauthUri) {
        setError(data.error || "Could not start MFA setup.");
        return;
      }
      setMfaSetup({
        secret: data.secret,
        otpauthUri: data.otpauthUri,
        recoveryCodes: Array.isArray(data.recoveryCodes) ? data.recoveryCodes : [],
      });
    } finally {
      setBusy(false);
    }
  }

  async function enableMfa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mfaSetup) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/mfa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: mfaSetup.secret,
          code: mfaCode,
          recoveryCodes: mfaSetup.recoveryCodes,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; user?: AccountUser };
      if (!res.ok) {
        setError(data.error || "Could not enable MFA.");
        return;
      }
      if (data.user) setUser(data.user);
      setMfaSetup(null);
      setMfaCode("");
      setStatus("Two-factor authentication is now enabled.");
    } finally {
      setBusy(false);
    }
  }

  async function disableMfa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: disablePassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; user?: AccountUser };
      if (!res.ok) {
        setError(data.error || "Could not disable MFA.");
        return;
      }
      if (data.user) setUser(data.user);
      setDisablePassword("");
      setStatus("Two-factor authentication has been disabled.");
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
        background: "#ece9d8",
        color: "#000000",
        fontFamily: "Tahoma, Verdana, Arial, sans-serif",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: "480px",
          background: "#ece9d8",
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
                  <b>Email:</b>
                  <span>{user.email}</span>
                </div>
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
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <b>Role:</b>
                  <span style={{ textTransform: "uppercase" }}>{user.role}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                  <b>2FA / MFA:</b>
                  <span
                    style={{
                      padding: "2px 7px",
                      fontSize: "10px",
                      fontWeight: "bold",
                      color: "#ffffff",
                      background: user.mfaEnabled ? "#15803d" : "#6b7280",
                      borderRadius: "2px",
                    }}
                  >
                    {user.mfaEnabled ? "ENABLED" : "NOT ENABLED"}
                  </span>
                </div>
                {user.createdAt && (
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <b>Created:</b>
                    <span>{new Date(user.createdAt).toLocaleDateString()}</span>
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

              {!user.mfaEnabled && !mfaSetup && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startMfaSetup()}
                  style={{
                    height: "30px",
                    border: "1px solid #4a0f1c",
                    background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                    color: "#ffffff",
                    fontWeight: "bold",
                    cursor: "pointer",
                  }}
                >
                  Enable Two-Factor Auth (MFA)
                </button>
              )}

              {mfaSetup && (
                <form
                  onSubmit={enableMfa}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "12px",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  <b>1. Add this key to your authenticator app:</b>
                  <code style={{ background: "#f3f4f6", padding: "6px", wordBreak: "break-all", fontSize: "11px" }}>
                    {mfaSetup.secret}
                  </code>
                  <div style={{ fontSize: "10px", color: "#555", wordBreak: "break-all" }}>
                    URI: {mfaSetup.otpauthUri}
                  </div>
                  <b>2. Save these one-time recovery codes now:</b>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "4px",
                      fontFamily: "monospace",
                      fontSize: "11px",
                      background: "#f3f4f6",
                      padding: "6px",
                    }}
                  >
                    {mfaSetup.recoveryCodes.map((c) => (
                      <span key={c}>{c}</span>
                    ))}
                  </div>
                  <label style={{ display: "grid", gap: "4px", fontWeight: "bold" }}>
                    3. Confirm 6-digit code:
                    <input
                      type="text"
                      required
                      placeholder="123456"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      style={{
                        height: "28px",
                        padding: "0 6px",
                        border: "1px solid #a87b86",
                        fontFamily: "monospace",
                      }}
                    />
                  </label>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="submit"
                      disabled={busy}
                      style={{
                        flex: 1,
                        height: "28px",
                        background: "#6d1a2c",
                        color: "#ffffff",
                        border: "1px solid #4a0f1c",
                        fontWeight: "bold",
                        cursor: "pointer",
                      }}
                    >
                      Verify &amp; Enable
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaSetup(null);
                        setMfaCode("");
                      }}
                      style={{ height: "28px", padding: "0 10px", cursor: "pointer" }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {user.mfaEnabled && (
                <form
                  onSubmit={disableMfa}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "10px",
                    display: "flex",
                    gap: "6px",
                    alignItems: "center",
                  }}
                >
                  <input
                    type="password"
                    required
                    placeholder="Current password to disable MFA"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    style={{ flex: 1, height: "26px", padding: "0 6px", border: "1px solid #a87b86" }}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    style={{ height: "26px", padding: "0 10px", cursor: "pointer", fontSize: "11px" }}
                  >
                    Disable MFA
                  </button>
                </form>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "11px", color: "#555" }}>
                  Recovery codes left: {user.recoveryCodesRemaining ?? 0}
                </span>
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
            </>
          )}
        </div>
      </section>
    </main>
  );
}
