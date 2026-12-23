"use client";

/* eslint-disable @next/next/no-img-element -- Renders local public/docslogos/b-mark-white.png asset. */

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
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
  messages: Msg[];
};

const STORAGE_KEY = "barron47-barrongpt-chats-v1";

const STARTERS = [
  "Should I deploy this right now?",
  "Give me honest advice on my Tetris score",
  "How is the server holding up?",
  "Explain barron47.com in one chaotic sentence",
];

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedConversations(): Conversation[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Conversation[]) : [];
  } catch {
    return [];
  }
}

export default function BarronGptApp() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const saved = loadSavedConversations();
      if (saved.length > 0) {
        setConversations(saved);
        setActiveId(saved[0].id);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (conversations.length === 0) return;
    try {
      const cleaned = conversations.slice(0, 20).map((c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
        })),
      }));
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors
    }
  }, [conversations]);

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

  async function sendPrompt(rawText: string) {
    const prompt = rawText.trim();
    if (!prompt || busy) return;

    setInput("");
    setBusy(true);

    const userMsg: Msg = { id: createId(), role: "user", content: prompt };
    const assistantMsgId = createId();
    const convId = activeId ?? createId();

    setConversations((prev) => {
      const existing = prev.find((c) => c.id === convId);
      if (existing) {
        return prev.map((c) =>
          c.id === convId
            ? {
                ...c,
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
          messages: [
            userMsg,
            { id: assistantMsgId, role: "assistant", content: "", streaming: true },
          ],
        },
        ...prev,
      ];
    });
    setActiveId(convId);

    const history = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    let reply = "honestly just ship it and see what happens.";
    try {
      const res = await fetch("/api/barrongpt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, history }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string };
      if (res.ok && typeof data.reply === "string" && data.reply.trim()) {
        reply = data.reply.trim();
      }
    } catch {
      reply = "network died for a second which is actually very on brand.";
    }

    // Stream word-by-word like ChatGPT
    const words = reply.split(/\s+/);
    let idx = 0;
    if (streamTimerRef.current !== null) window.clearInterval(streamTimerRef.current);
    streamTimerRef.current = window.setInterval(() => {
      idx += 1;
      const done = idx >= words.length;
      const partial = words.slice(0, idx).join(" ");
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

  return (
    <div className={`bgpt-app${sidebarOpen ? "" : " sidebar-closed"}`}>
      {sidebarOpen && (
        <aside className="bgpt-sidebar" aria-label="barronGPT chats">
          <div className="bgpt-sidebar-top">
            <button type="button" className="bgpt-new-btn" onClick={startNewChat}>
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
                  <button
                    key={c.id}
                    type="button"
                    className={`bgpt-history-item${c.id === activeId ? " active" : ""}`}
                    onClick={() => setActiveId(c.id)}
                  >
                    {c.title}
                  </button>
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
              <span className="bgpt-dev-pill">DEV</span>
            </span>
          </div>
          <button type="button" className="bgpt-icon-btn" onClick={startNewChat} title="New chat" aria-label="New chat">
            ✎
          </button>
        </header>

        <div className="bgpt-scroll" ref={scrollRef}>
          {messages.length === 0 ? (
            <div className="bgpt-empty">
              <img src="/docslogos/b-mark-white.png" alt="barronGPT" className="bgpt-empty-mark" />
              <h1>What can I break for you?</h1>
              <div className="bgpt-starters">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="bgpt-starter"
                    onClick={() => void sendPrompt(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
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
                        {m.content}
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
              placeholder="Message barronGPT"
              value={input}
              maxLength={600}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="submit"
              className="bgpt-send-btn"
              disabled={busy || !input.trim()}
              aria-label="Send message"
            >
              ↑
            </button>
          </form>
          <p className="bgpt-disclaimer">
            barronGPT runs locally on this server (Ollama smollm2:360m / Markov fallback).
          </p>
        </div>
      </div>
    </div>
  );
}
