"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type AccountUser = {
  id: string;
  tier: "t1" | "t2";
  username: string;
  email: string | null;
  role: "admin" | "user";
  emailVerified: boolean;
  createdAt?: string;
};

export default function AccountPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upgradeEmail, setUpgradeEmail] = useState("");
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
          maxWidth: "460px",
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
            </>
          )}
        </div>
      </section>
    </main>
  );
}
