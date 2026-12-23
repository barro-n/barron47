"use client";

/* eslint-disable @next/next/no-img-element -- Renders local public/docslogos/b-mark-white.png asset. */

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MarkdownMessage, splitReply } from "./MarkdownMessage";
import "katex/dist/katex.min.css";
import "./barrongpt.css";

type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
};

type Conversation = {
  id: string;
  title: string;
  updatedAt: number;
  messages: Msg[];
};

const STORAGE_PREFIX = "barron47-barrongpt-chats-v2";
const CHAT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getStorageKey(userId: string | null): string {
  return userId ? `${STORAGE_PREFIX}:user:${userId}` : `${STORAGE_PREFIX}:guest`;
}

function pruneExpired(conversations: Conversation[]): Conversation[] {
  const cutoff = Date.now() - CHAT_TTL_MS;
  return conversations.filter((c) => {
    const ts = typeof c.updatedAt === "number" && Number.isFinite(c.updatedAt) ? c.updatedAt : 0;
    return ts >= cutoff;
  });
}

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedConversations(storageKey: string): Conversation[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return pruneExpired(parsed as Conversation[]);
  } catch {
    return [];
  }
}

function persistConversations(storageKey: string, conversations: Conversation[]): void {
  try {
    const fresh = pruneExpired(conversations);
    if (fresh.length === 0) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    const cleaned = fresh.slice(0, 20).map((c) => ({
      ...c,
      messages: c.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
      })),
    }));
    window.localStorage.setItem(storageKey, JSON.stringify(cleaned));
  } catch {
    // Ignore storage errors
  }
}

export default function BarronGptApp() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [storageKey, setStorageKey] = useState<string>(getStorageKey(null));
  const [available, setAvailable] = useState<boolean | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active) return;
        const data = raw as { authenticated?: boolean; user?: { id?: string } } | null;
        const userId = data?.authenticated && data.user?.id ? data.user.id : null;
        setSignedIn(Boolean(userId));
        const key = getStorageKey(userId);
        setStorageKey(key);
        const saved = loadSavedConversations(key);
        if (saved.length > 0) {
          setConversations(saved);
          setActiveId(saved[0].id);
        } else {
          setConversations([]);
          setActiveId(null);
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!active) return;
        setSignedIn(false);
        const key = getStorageKey(null);
        setStorageKey(key);
        const saved = loadSavedConversations(key);
        if (saved.length > 0) {
          setConversations(saved);
          setActiveId(saved[0].id);
        }
        setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/barrongpt", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active) return;
        const data = raw as { available?: boolean } | null;
        setAvailable(Boolean(data?.available));
      })
      .catch(() => {
        if (active) setAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    persistConversations(storageKey, conversations);
  }, [hydrated, storageKey, conversations]);

  useEffect(() => {
    return () => {
      if (streamTimerRef.current !== null) window.clearInterval(streamTimerRef.current);
    };
  }, []);

  const activeConv = conversations.find((c) => c.id === activeId) ?? null;
  const messages = activeConv?.messages ?? [];
  const lastContent = messages[messages.length - 1]?.content ?? "";

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, lastContent]);

  function startNewChat() {
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setBusy(false);
    setActiveId(null);
    setInput("");
  }

  function deleteChat(id: string) {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeId === id) {
        if (streamTimerRef.current !== null) {
          window.clearInterval(streamTimerRef.current);
          streamTimerRef.current = null;
        }
        setBusy(false);
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  }

  async function sendPrompt(rawText: string) {
    const prompt = rawText.trim();
    if (!prompt || busy || !signedIn || available === false) return;

    setInput("");
    setBusy(true);

    const userMsg: Msg = { id: createId(), role: "user", content: prompt };
    const assistantMsgId = createId();
    const convId = activeId ?? createId();
    const history = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setConversations((prev) => {
      const existing = prev.find((c) => c.id === convId);
      if (existing) {
        return prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: [
                  ...c.messages,
                  userMsg,
                  { id: assistantMsgId, role: "assistant", content: "", streaming: true },
                ],
              }
            : c,
        );
      }
      return [
        {
          id: convId,
          title: prompt.slice(0, 36),
          updatedAt: Date.now(),
          messages: [
            userMsg,
            { id: assistantMsgId, role: "assistant", content: "", streaming: true },
          ],
        },
        ...prev,
      ];
    });
    setActiveId(convId);

    let reply = "barronGPT is temporarily unavailable.";
    try {
      const res = await fetch("/api/barrongpt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, history }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
      if (!res.ok) {
        setAvailable(false);
        reply = data.error || "barronGPT is temporarily unavailable.";
      } else if (typeof data.reply === "string" && data.reply.trim()) {
        reply = data.reply.trim();
      }
    } catch {
      setAvailable(false);
      reply = "barronGPT is temporarily unavailable.";
    }

    const words = splitReply(reply);
    let idx = 0;
    if (streamTimerRef.current !== null) window.clearInterval(streamTimerRef.current);
    streamTimerRef.current = window.setInterval(() => {
      idx += 1;
      const done = idx >= words.length;
      const partial = words.slice(0, idx).join("");
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: partial, streaming: !done } : m,
                ),
              }
            : c,
        ),
      );
      if (done) {
        if (streamTimerRef.current !== null) {
          window.clearInterval(streamTimerRef.current);
          streamTimerRef.current = null;
        }
        setBusy(false);
      }
    }, 45);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(input);
    }
  }

  const isUnavailable = available === false;
  const composerDisabled = isUnavailable || !hydrated || !signedIn;

  return (
    <div className={`bgpt-app${sidebarOpen ? "" : " sidebar-closed"}`}>
      {sidebarOpen && (
        <aside className="bgpt-sidebar" aria-label="barronGPT chats">
          <div className="bgpt-sidebar-top">
            <button type="button" className="bgpt-new-btn" onClick={startNewChat} disabled={isUnavailable}>
              <span>+</span>
              <span>New chat</span>
            </button>
            <button
              type="button"
              className="bgpt-icon-btn"
              onClick={() => setSidebarOpen(false)}
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              ⟨
            </button>
          </div>

          <div className="bgpt-history">
            {conversations.length > 0 && (
              <>
                <div className="bgpt-history-label">Recent</div>
                {conversations.map((c) => (
                  <div
                    key={c.id}
                    className={`bgpt-history-row${c.id === activeId ? " active" : ""}`}
                  >
                    <button
                      type="button"
                      className="bgpt-history-item"
                      onClick={() => setActiveId(c.id)}
                    >
                      {c.title}
                    </button>
                    <button
                      type="button"
                      className="bgpt-history-del"
                      title="Delete chat"
                      aria-label={`Delete ${c.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteChat(c.id);
                      }}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="bgpt-sidebar-foot">
            <img src="/docslogos/b-mark-white.png" alt="barron47" />
            <span>barronGPT v0.1</span>
          </div>
        </aside>
      )}

      <div className="bgpt-main">
        <header className="bgpt-topbar">
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            {!sidebarOpen && (
              <button
                type="button"
                className="bgpt-icon-btn"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                aria-label="Open sidebar"
              >
                ☰
              </button>
            )}
            <span className="bgpt-model-badge">
              <img src="/docslogos/b-mark-white.png" alt="" />
              <span>barronGPT</span>
            </span>
          </div>
          <button
            type="button"
            className="bgpt-icon-btn"
            onClick={startNewChat}
            disabled={isUnavailable}
            title="New chat"
            aria-label="New chat"
          >
            ✎
          </button>
        </header>

        <div className="bgpt-scroll" ref={scrollRef}>
          {hydrated && !signedIn ? (
            <div className="bgpt-empty">
              <img src="/docslogos/b-mark-white.png" alt="barronGPT" className="bgpt-empty-mark" />
              <h1>Sign in to use barronGPT</h1>
              <p style={{ margin: 0, fontSize: "13px", color: "#a3a3a3" }}>
                You need at least a T1 account to chat with barronGPT.
              </p>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
                <Link
                  href="/signup?next=/barrongpt"
                  style={{
                    padding: "9px 18px",
                    background: "#ffffff",
                    color: "#000000",
                    textDecoration: "none",
                    borderRadius: "999px",
                    fontWeight: 600,
                    fontSize: "13px",
                  }}
                >
                  Create T1 Account
                </Link>
                <Link
                  href="/login?next=/barrongpt"
                  style={{
                    padding: "9px 18px",
                    background: "#2f2f2f",
                    color: "#ffffff",
                    textDecoration: "none",
                    border: "1px solid #424242",
                    borderRadius: "999px",
                    fontWeight: 600,
                    fontSize: "13px",
                  }}
                >
                  Sign In
                </Link>
              </div>
            </div>
          ) : isUnavailable ? (
            <div className="bgpt-empty">
              <img src="/docslogos/b-mark-white.png" alt="barronGPT" className="bgpt-empty-mark" />
              <h1>barronGPT is temporarily unavailable</h1>
            </div>
          ) : messages.length === 0 ? (
            <div className="bgpt-empty">
              <img src="/docslogos/b-mark-white.png" alt="barronGPT" className="bgpt-empty-mark" />
              <h1>What is your issue</h1>
            </div>
          ) : (
            <div className="bgpt-thread">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="bgpt-msg user">
                    <div className="bgpt-bubble-user">{m.content}</div>
                  </div>
                ) : (
                  <div key={m.id} className="bgpt-msg">
                    <div className="bgpt-avatar" aria-hidden="true">
                      <img src="/docslogos/b-mark-white.png" alt="" />
                    </div>
                    <div className="bgpt-assistant-body">
                      <div className="bgpt-assistant-text">
                        <MarkdownMessage content={m.content} />
                        {m.streaming && <span className="bgpt-cursor" aria-hidden="true" />}
                      </div>
                      {!m.streaming && m.content && (
                        <button
                          type="button"
                          className="bgpt-copy-btn"
                          onClick={() => {
                            void navigator.clipboard?.writeText(m.content);
                            setCopiedId(m.id);
                            window.setTimeout(() => setCopiedId((cur) => (cur === m.id ? null : cur)), 1500);
                          }}
                        >
                          {copiedId === m.id ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        <div className="bgpt-composer-wrap">
          <form className="bgpt-composer" onSubmit={handleSubmit}>
            <textarea
              rows={1}
              placeholder={
                hydrated && !signedIn
                  ? "Sign in with a T1 account to chat"
                  : isUnavailable
                    ? "barronGPT is temporarily unavailable"
                    : "Message barronGPT"
              }
              value={input}
              maxLength={600}
              disabled={composerDisabled}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="submit"
              className="bgpt-send-btn"
              disabled={busy || composerDisabled || !input.trim()}
              aria-label="Send message"
            >
              ↑
            </button>
          </form>
          <p className="bgpt-disclaimer">
            barronGPT runs locally on this server.
          </p>
        </div>
      </div>
    </div>
  );
}
