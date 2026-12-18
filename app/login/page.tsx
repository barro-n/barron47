"use client";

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
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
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
        background: "var(--bg-alt, #f4f4f1)",
        color: "var(--fg, #141514)",
        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: "100%",
          maxWidth: "360px",
          background: "var(--bg, #ffffff)",
          border: "1px solid var(--rule-strong, #d4d4cf)",
          borderRadius: "8px",
          padding: "28px",
          display: "grid",
          gap: "16px",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 600, letterSpacing: "-0.3px" }}>
            barron47
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: "13px", opacity: 0.7 }}>
            Sign in to continue.
          </p>
        </div>

        <label style={{ display: "grid", gap: "6px", fontSize: "13px", fontWeight: 500 }}>
          Username
          <input
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            style={{
              height: "38px",
              padding: "0 10px",
              borderRadius: "5px",
              border: "1px solid var(--rule-strong, #d4d4cf)",
              background: "transparent",
              color: "inherit",
              fontSize: "14px",
            }}
          />
        </label>

        <label style={{ display: "grid", gap: "6px", fontSize: "13px", fontWeight: 500 }}>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{
              height: "38px",
              padding: "0 10px",
              borderRadius: "5px",
              border: "1px solid var(--rule-strong, #d4d4cf)",
              background: "transparent",
              color: "inherit",
              fontSize: "14px",
            }}
          />
        </label>

        {error && (
          <p role="alert" style={{ margin: 0, fontSize: "13px", color: "#c2410c" }}>
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          style={{
            height: "38px",
            borderRadius: "5px",
            border: "none",
            background: "var(--accent, #e05a2b)",
            color: "#ffffff",
            fontSize: "14px",
            fontWeight: 600,
            cursor: submitting ? "wait" : "pointer",
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
