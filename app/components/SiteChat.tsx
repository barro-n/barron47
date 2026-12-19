"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type ChatMessage = {
  id: string;
  user: string;
  text: string;
  createdAt: string;
};

const NICK_KEY = "b47-chat-nick";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function SiteChat() {
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [nick, setNick] = useState("guest");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/chat", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: ChatMessage[] };
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch {
      // ignore transient network errors during background polling
    } finally {
      setLoading(false);
    }
  }, []);

  // Load saved nick (or signed-in username) on mount
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem(NICK_KEY);
        if (saved) setNick(saved);
      } catch {}
    });
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as { user?: { username?: string } } | null;
        if (data?.user?.username) setNick(data.user.username);
      })
      .catch(() => {});
    return () => cancelAnimationFrame(frame);
  }, []);

  // Fetch immediately and poll every 3s while open & tab is visible
  useEffect(() => {
    if (minimized) return;
    const init = window.setTimeout(() => {
      void loadMessages();
    }, 0);
    const id = window.setInterval(() => {
      if (!document.hidden) void loadMessages();
    }, 3000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(id);
    };
  }, [minimized, loadMessages]);

  // Keep scrolled to newest message
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, minimized]);

  async function handleSend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    const chosenNick = nick.trim() || "guest";
    try {
      localStorage.setItem(NICK_KEY, chosenNick);
    } catch {}
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: chosenNick, text }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        messages?: ChatMessage[];
      };
      if (!res.ok) {
        setError(data.error || "Could not send message.");
        return;
      }
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      } else {
        await loadMessages();
      }
      setDraft("");
    } catch {
      setError("Network error.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      className={`win-chat${minimized ? " minimized" : ""}`}
      aria-label="Site chat"
    >
      <div className="win-chat-title">
        <span>&#9632; Site Chat</span>
        <div className="win-chat-controls">
          <button
            type="button"
            title={minimized ? "Restore" : "Minimize"}
            aria-label={minimized ? "Restore chat" : "Minimize chat"}
            onClick={() => setMinimized((m) => !m)}
          >
            {minimized ? "□" : "_"}
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="win-chat-body">
          <div className="win-chat-log" ref={logRef}>
            {loading && <div className="win-chat-time">Loading chat...</div>}
            {!loading && messages.length === 0 && (
              <div className="win-chat-time">No messages yet. Say hi!</div>
            )}
            {messages.map((m) => (
              <div key={m.id} className="win-chat-msg">
                <span className="win-chat-time">[{formatTime(m.createdAt)}]</span>{" "}
                <b>&lt;{m.user}&gt;</b> {m.text}
              </div>
            ))}
          </div>

          {error && (
            <div style={{ color: "#991b1b", fontSize: "10px", fontWeight: "bold" }}>
              {error}
            </div>
          )}

          <form className="win-chat-form" onSubmit={handleSend}>
            <div className="win-chat-nick-row">
              <label htmlFor="win-chat-nick">Nick:</label>
              <input
                id="win-chat-nick"
                type="text"
                value={nick}
                maxLength={20}
                onChange={(e) => setNick(e.target.value)}
              />
            </div>
            <div className="win-chat-input-row">
              <input
                type="text"
                placeholder="Type a message..."
                maxLength={400}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" disabled={sending}>
                {sending ? "..." : "Send"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
