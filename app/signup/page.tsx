"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  clearPendingScore,
  getSafeNextPath,
  loadPendingScore,
  type PendingTetrisScore,
} from "@/app/tetris/pending-score";

export default function SignupPage() {
  const [tier, setTier] = useState<"t1" | "t2">("t1");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingScore, setPendingScore] = useState<PendingTetrisScore | null>(null);
  const [nextPath, setNextPath] = useState<string>("/account");

  useEffect(() => {
    const id = window.setTimeout(() => {
      const pending = loadPendingScore();
      setPendingScore(pending);
      const rawNext = new URLSearchParams(window.location.search).get("next");
      setNextPath(getSafeNextPath(rawNext, pending ? "/tetris" : "/account"));
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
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
        body: JSON.stringify({
          tier,
          username,
          email: tier === "t2" ? email : undefined,
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not create account.");
        return;
      }

      const pending = loadPendingScore();
      if (pending) {
        try {
          const scoreRes = await fetch("/api/tetris/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              score: pending.score,
              lines: pending.lines,
              level: pending.level,
            }),
          });
          if (scoreRes.ok || scoreRes.status === 400) {
            clearPendingScore();
          }
        } catch {
          // Leave pending score in storage so TetrisApp retries automatically on load
        }
        window.location.assign(nextPath === "/account" ? "/tetris" : nextPath);
        return;
      }
      window.location.assign(nextPath);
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
        background: "#e8e8ec",
        color: "#000000",
        fontFamily: "Tahoma, Verdana, Arial, sans-serif",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: "390px",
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
          <span>barron47.com &mdash; Create Account</span>
          <Link href="/" style={{ color: "#ffffff", fontSize: "11px" }}>
            Home
          </Link>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "18px", display: "grid", gap: "12px" }}>
          {pendingScore && (
            <div
              role="status"
              style={{
                padding: "8px 10px",
                fontSize: "11px",
                lineHeight: 1.35,
                background: "#ecfdf5",
                border: "1px solid #15803d",
                color: "#065f46",
              }}
            >
              <b>Tetris score saved:</b> {pendingScore.score.toLocaleString()} pts (Lv {pendingScore.level},{" "}
              {pendingScore.lines} lines). It will be added to the leaderboard once your account is created!
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            <button
              type="button"
              onClick={() => setTier("t1")}
              style={{
                padding: "8px 6px",
                border: "1px solid #4a0f1c",
                background: tier === "t1" ? "#6d1a2c" : "#ffffff",
                color: tier === "t1" ? "#ffffff" : "#000000",
                fontWeight: "bold",
                fontSize: "11px",
                cursor: "pointer",
              }}
            >
              T1 · Basic
              <div style={{ fontWeight: "normal", fontSize: "10px", opacity: 0.9 }}>
                Username only
              </div>
            </button>
            <button
              type="button"
              onClick={() => setTier("t2")}
              style={{
                padding: "8px 6px",
                border: "1px solid #4a0f1c",
                background: tier === "t2" ? "#6d1a2c" : "#ffffff",
                color: tier === "t2" ? "#ffffff" : "#000000",
                fontWeight: "bold",
                fontSize: "11px",
                cursor: "pointer",
              }}
            >
              T2 · Full
              <div style={{ fontWeight: "normal", fontSize: "10px", opacity: 0.9 }}>
                Username + Email
              </div>
            </button>
          </div>

          <p
            style={{
              margin: 0,
              padding: "7px 9px",
              fontSize: "11px",
              lineHeight: 1.35,
              background: "#ffffff",
              border: "1px solid #a87b86",
              color: "#222222",
            }}
          >
            <b>T1</b> users have restricted access to some site resources.{" "}
            <b>T2</b> users have full access &mdash; once email is verified &mdash; to all resources.
          </p>

          <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
            Username
            <input
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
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

          {tier === "t2" && (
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
          )}

          <label style={{ display: "grid", gap: "5px", fontSize: "12px", fontWeight: "bold" }}>
            Password (8+ characters)
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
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
              minLength={8}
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
            {submitting ? "Creating account..." : `Create ${tier.toUpperCase()} Account`}
          </button>

          <div style={{ fontSize: "11px", textAlign: "center" }}>
            Already have an account?{" "}
            <Link
              href={pendingScore ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"}
              style={{ color: "#0000ee", fontWeight: "bold" }}
            >
              Sign in
            </Link>
          </div>

          <div
            style={{
              fontSize: "10px",
              textAlign: "center",
              color: "#555555",
              paddingTop: "6px",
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
        </form>
      </section>
    </main>
  );
}
