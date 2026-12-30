"use client";

/* eslint-disable @next/next/no-img-element -- Renders user-uploaded data URL avatar and local flag PNGs. */

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import { getFlagLabel, getFlagUrl } from "@/app/lib/flags";
import { RoleBadge } from "@/app/components/RoleBadge";
import type { RoleBadgeData } from "@/app/lib/roles-store";

type PublicProfile = {
  username: string;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
  bio: string | null;
  customRole?: RoleBadgeData | null;
  lastSeenAt: string | null;
  createdAt: string;
  tetrisBest: { score: number; rank: number; lines: number; level: number } | null;
  typesiteBest: { wpm: number; accuracy: number; rank: number } | null;
  highcardBest?: { bestAnte: number; highestHand: number; won: boolean; rank: number } | null;
  visibleScores?: { tetris?: boolean; typesite?: boolean; highcard?: boolean };
};

const profileActionStyle = {
  display: "inline-flex",
  alignItems: "center",
  height: "28px",
  padding: "0 14px",
  background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
  color: "#ffffff",
  border: "1px solid #4a0f1c",
  fontWeight: "bold",
  textDecoration: "none",
  fontSize: "11px",
  boxSizing: "border-box",
  fontFamily: "inherit",
} as const;

function formatLastOnline(iso: string | null): { text: string; online: boolean } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 300) return { text: "Online now", online: true };
  if (diffSec < 3600) return { text: `Last online ${Math.floor(diffSec / 60)}m ago`, online: false };
  if (diffSec < 86400) return { text: `Last online ${Math.floor(diffSec / 3600)}h ago`, online: false };
  const days = Math.floor(diffSec / 86400);
  if (days < 7) return { text: `Last online ${days}d ago`, online: false };
  return { text: `Last online ${new Date(ms).toLocaleDateString()}`, online: false };
}

export function ProfileView({
  username,
  embedded = false,
}: {
  username: string;
  embedded?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);

  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign-out failed");
      window.location.assign("/login");
    } catch {
      setSigningOut(false);
      setSignOutError(true);
    }
  }

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [profRes, sessRes] = await Promise.all([
          fetch(`/api/users/${encodeURIComponent(username)}`, { cache: "no-store" }),
          fetch("/api/auth/session", { cache: "no-store" }),
        ]);

        if (!active) return;

        if (!profRes.ok) {
          setProfile(null);
          setError("User not found.");
        } else {
          const data = (await profRes.json()) as { profile?: PublicProfile };
          setProfile(data.profile ?? null);
          setError(null);
        }

        if (sessRes.ok) {
          const sess = (await sessRes.json()) as { authenticated?: boolean; user?: { username?: string } };
          setIsOwner(
            Boolean(
              sess.authenticated &&
                sess.user?.username &&
                sess.user.username.toLowerCase() === username.toLowerCase(),
            ),
          );
        }
      } catch {
        if (active) setError("Could not load profile.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [username]);

  const [ready, setReady] = useState(false);

  // Wait for profile avatar/flag images to decode before lifting the full-screen loader
  useEffect(() => {
    if (loading) return;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setReady(true);
    };
    const timer = window.setTimeout(finish, 1200);
    const frame = window.requestAnimationFrame(() => {
      const imgs = Array.from(document.querySelectorAll("main img"));
      const pending = imgs.filter((img) => !(img as HTMLImageElement).complete);
      if (pending.length === 0) {
        finish();
        return;
      }
      let remaining = pending.length;
      const onSettled = () => {
        remaining -= 1;
        if (remaining <= 0) finish();
      };
      for (const img of pending) {
        img.addEventListener("load", onSettled, { once: true });
        img.addEventListener("error", onSettled, { once: true });
      }
    });
    return () => {
      done = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  }, [loading]);

  const flagUrl = getFlagUrl(profile?.flag);
  const flagLabel = getFlagLabel(profile?.flag);
  const lastOnline = formatLastOnline(profile?.lastSeenAt ?? null);

  const bodyContent = (
        <div style={{ padding: "18px", display: "grid", gap: "14px", fontSize: "12px" }}>
          {loading && <div>Loading profile…</div>}

          {!loading && error && (
            <div style={{ display: "grid", gap: "10px" }}>
              <p style={{ margin: 0 }}>{error}</p>
              <Link href="/" style={{ color: "#6d1a2c", fontWeight: "bold" }}>
                ← Back to barron47
              </Link>
            </div>
          )}

          {!loading && profile && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <div
                  style={{
                    width: 68,
                    height: 68,
                    borderRadius: "50%",
                    overflow: "hidden",
                    border: "2px solid #4a0f1c",
                    background: "#e8e8ec",
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                    fontWeight: "bold",
                    fontSize: "24px",
                    color: profile.color || "#6d1a2c",
                  }}
                >
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={`${profile.username}'s avatar`}
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                  ) : (
                    profile.username.slice(0, 1).toUpperCase()
                  )}
                </div>

                <div style={{ display: "grid", gap: "4px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    {flagUrl && (
                      <img
                        src={flagUrl}
                        alt={flagLabel || ""}
                        title={flagLabel || undefined}
                        width={21}
                        height={14}
                        style={{
                          width: 21,
                          height: 14,
                          imageRendering: "pixelated",
                          border: "1px solid rgba(0,0,0,0.28)",
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <h1
                      style={{
                        margin: 0,
                        fontSize: "20px",
                        lineHeight: 1.15,
                        color: profile.color || "#111111",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {profile.username}
                    </h1>
                    <RoleBadge role={profile.customRole} size="md" />
                  </div>
                  <div style={{ fontSize: "11px", color: "#555555" }}>
                    Joined {new Date(profile.createdAt).toLocaleDateString()}
                    {flagLabel ? ` · ${flagLabel}` : ""}
                  </div>
                  {lastOnline && (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        fontSize: "10px",
                        color: lastOnline.online ? "#065f46" : "#666666",
                        fontWeight: lastOnline.online ? "bold" : "normal",
                      }}
                    >
                      {lastOnline.online && (
                        <span
                          aria-hidden="true"
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            background: "#16a34a",
                            flexShrink: 0,
                          }}
                        />
                      )}
                      {lastOnline.text}
                    </div>
                  )}
                </div>
              </div>

              {profile.bio && (
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "10px 12px",
                    fontSize: "12px",
                    lineHeight: 1.45,
                    color: "#222222",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {profile.bio}
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                {profile.visibleScores?.tetris !== false && (
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "10px 12px",
                    display: "grid",
                    gap: "3px",
                  }}
                >
                  <span style={{ fontSize: "10px", fontWeight: "bold", color: "#6d1a2c", textTransform: "uppercase" }}>
                    Tetris Best
                  </span>
                  {profile.tetrisBest ? (
                    <>
                      <strong style={{ fontSize: "16px" }}>
                        {profile.tetrisBest.score.toLocaleString()}
                      </strong>
                      <span style={{ fontSize: "10px", color: "#555555" }}>
                        Rank #{profile.tetrisBest.rank}
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: "11px", color: "#777777" }}>Unranked</span>
                  )}
                </div>
                )}

                {profile.visibleScores?.typesite !== false && (
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "10px 12px",
                    display: "grid",
                    gap: "3px",
                  }}
                >
                  <span style={{ fontSize: "10px", fontWeight: "bold", color: "#6d1a2c", textTransform: "uppercase" }}>
                    TypeSite Best
                  </span>
                  {profile.typesiteBest ? (
                    <>
                      <strong style={{ fontSize: "16px" }}>{profile.typesiteBest.wpm} wpm</strong>
                      <span style={{ fontSize: "10px", color: "#555555" }}>
                        Rank #{profile.typesiteBest.rank} · {profile.typesiteBest.accuracy}% acc
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: "11px", color: "#777777" }}>Unranked</span>
                  )}
                </div>
                )}

                {profile.visibleScores?.highcard !== false && (
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #a87b86",
                    padding: "10px 12px",
                    display: "grid",
                    gap: "3px",
                  }}
                >
                  <span style={{ fontSize: "10px", fontWeight: "bold", color: "#6d1a2c", textTransform: "uppercase" }}>
                    HIGHCARD Best
                  </span>
                  {profile.highcardBest ? (
                    <>
                      <strong style={{ fontSize: "16px" }}>
                        Ante {profile.highcardBest.bestAnte}{profile.highcardBest.won ? " ★" : ""}
                      </strong>
                      <span style={{ fontSize: "10px", color: "#555555" }}>
                        Rank #{profile.highcardBest.rank} · {profile.highcardBest.highestHand.toLocaleString()} best hand
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: "11px", color: "#777777" }}>Unranked</span>
                  )}
                </div>
                )}
              </div>

              {isOwner && (
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "wrap" }}>
                  <Link
                    href="/account"
                    style={profileActionStyle}
                  >
                    Edit Profile
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void signOut()}
                    style={{ ...profileActionStyle, cursor: signingOut ? "wait" : "pointer" }}
                  >
                    {signingOut ? "Signing out…" : "Sign Out"}
                  </button>
                  {signOutError && (
                    <span role="alert" style={{ width: "100%", textAlign: "right" }}>
                      Couldn’t sign out. Please try again.
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
  );

  if (embedded) {
    return (
      <div
        style={{
          background: "#f8f8fa",
          color: "#000000",
          fontFamily: "Tahoma, Verdana, Arial, sans-serif",
          minHeight: "100%",
        }}
      >
        {loading ? <AppLoadingBar name={username} /> : bodyContent}
      </div>
    );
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
      {!ready && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 200,
            background: "#ffffff",
          }}
        >
          <AppLoadingBar name={username} />
        </div>
      )}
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
          <span>barron47.com &mdash; Profile</span>
          <Link href="/" style={{ color: "#ffffff", fontSize: "11px" }}>
            Home
          </Link>
        </div>
        {bodyContent}
      </section>
    </main>
  );
}
