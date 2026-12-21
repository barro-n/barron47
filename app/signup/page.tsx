"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not create account.");
        return;
      }
      window.location.assign("/account");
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
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>barron47.com &mdash; Create Account</span>
          <Link href="/" style={{ color: "#ffffff", fontSize: "11px" }}>
            Home
          </Link>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "18px", display: "grid", gap: "12px" }}>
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
            Password (10+ characters)
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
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

          <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
            Confirm Password
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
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
            {submitting ? "Creating account..." : "Create Account"}
          </button>

          <div style={{ fontSize: "11px", textAlign: "center" }}>
            Already have an account?{" "}
            <Link href="/login" style={{ color: "#0000ee", fontWeight: "bold" }}>
              Sign in
            </Link>
          </div>
        </form>
      </section>
    </main>
  );
}
