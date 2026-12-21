"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

function getNextPath(): string {
  if (typeof window === "undefined") return "/";
  const raw = new URLSearchParams(window.location.search).get("next") ?? "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.startsWith("/login")) {
    return "/";
  }
  return raw;
}

export default function LoginPage() {
  const [step, setStep] = useState<"credentials" | "mfa">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleCredentials(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        mfaRequired?: boolean;
      };
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      if (data.mfaRequired) {
        setStep("mfa");
        setPassword("");
        return;
      }
      window.location.assign(getNextPath());
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMfa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Invalid verification code.");
        return;
      }
      window.location.assign(getNextPath());
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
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
          maxWidth: "360px",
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
            textShadow: "1px 1px 0 rgba(0,0,0,0.45)",
          }}
        >
          barron47.com &mdash; {step === "credentials" ? "Sign In" : "Two-Factor Verification"}
        </div>

        {step === "credentials" ? (
          <form onSubmit={handleCredentials} style={{ padding: "18px", display: "grid", gap: "12px" }}>
            <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  height: "30px",
                  padding: "0 8px",
                  border: "1px solid #a87b86",
                  background: "#ffffff",
                  color: "#000000",
                  fontSize: "12px",
                  fontFamily: "inherit",
                }}
              />
            </label>

            <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{
                  height: "30px",
                  padding: "0 8px",
                  border: "1px solid #a87b86",
                  background: "#ffffff",
                  color: "#000000",
                  fontSize: "12px",
                  fontFamily: "inherit",
                }}
              />
            </label>

            {error && (
              <p role="alert" style={{ margin: 0, fontSize: "11px", color: "#991b1b", fontWeight: "bold" }}>
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              style={{
                height: "30px",
                border: "1px solid #4a0f1c",
                borderRadius: "2px",
                background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                color: "#ffffff",
                fontSize: "12px",
                fontWeight: "bold",
                fontFamily: "inherit",
                cursor: submitting ? "wait" : "pointer",
              }}
            >
              {submitting ? "Signing in..." : "Sign in"}
            </button>

            <div style={{ fontSize: "11px", textAlign: "center" }}>
              Need an account?{" "}
              <Link href="/signup" style={{ color: "#0000ee", fontWeight: "bold" }}>
                Create account
              </Link>
            </div>
          </form>
        ) : (
          <form onSubmit={handleMfa} style={{ padding: "18px", display: "grid", gap: "12px" }}>
            <p style={{ margin: 0, fontSize: "12px", lineHeight: 1.4 }}>
              Enter the 6-digit code from your authenticator app for <b>{email}</b>, or use a one-time recovery code.
            </p>

            <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
              Verification Code
              <input
                type="text"
                inputMode="text"
                autoComplete="one-time-code"
                required
                placeholder="123456 or ABCD-1234"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                style={{
                  height: "32px",
                  padding: "0 8px",
                  border: "1px solid #a87b86",
                  background: "#ffffff",
                  color: "#000000",
                  fontSize: "13px",
                  letterSpacing: "1px",
                  fontFamily: "monospace",
                }}
              />
            </label>

            {error && (
              <p role="alert" style={{ margin: 0, fontSize: "11px", color: "#991b1b", fontWeight: "bold" }}>
                {error}
              </p>
            )}

            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  flex: 1,
                  height: "30px",
                  border: "1px solid #4a0f1c",
                  borderRadius: "2px",
                  background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                  color: "#ffffff",
                  fontSize: "12px",
                  fontWeight: "bold",
                  fontFamily: "inherit",
                  cursor: submitting ? "wait" : "pointer",
                }}
              >
                {submitting ? "Verifying..." : "Verify"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setCode("");
                  setError(null);
                }}
                style={{
                  height: "30px",
                  padding: "0 12px",
                  border: "1px solid #404040",
                  borderRadius: "2px",
                  background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                  color: "#000000",
                  fontSize: "12px",
                  fontFamily: "inherit",
                  cursor: "pointer",
                }}
              >
                Back
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
