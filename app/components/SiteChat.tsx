"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { getFlagUrl } from "@/app/lib/flags";

type ChatMessage = {
  id: string;
  user: string;
  text: string;
  createdAt: string;
  color?: string | null;
  avatarUrl?: string | null;
  flag?: string | null;
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function SiteChat() {
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [username, setUsername] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 280, h: 220 });

  const logRef = useRef<HTMLDivElement>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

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

  // Load signed-in username (chat uses account username directly — no nick override)
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as { authenticated?: boolean; user?: { username?: string } } | null;
        if (data?.authenticated && data.user?.username) {
          setUsername(data.user.username);
        } else {
          setUsername(null);
        }
      })
      .catch(() => setUsername(null));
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

  function startResize(e: ReactPointerEvent<HTMLDivElement>) {
    if (minimized || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origW: size.w,
      origH: size.h,
    };
  }

  function onResizeMove(e: ReactPointerEvent<HTMLDivElement>) {
    const r = resizeRef.current;
    if (!r) return;
    // Anchored bottom-right: dragging left/up increases width/height
    const nextW = Math.max(220, Math.min(window.innerWidth - 32, r.origW + (r.startX - e.clientX)));
    const nextH = Math.max(140, Math.min(window.innerHeight - 100, r.origH + (r.startY - e.clientY)));
    setSize({ w: Math.round(nextW), h: Math.round(nextH) });
  }

  function endResize() {
    resizeRef.current = null;
  }

  async function handleSend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !username) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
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
      style={minimized ? undefined : { width: size.w, height: size.h }}
    >
      {!minimized && (
        <div
          className="win-chat-resize-tl"
          title="Drag to resize"
          aria-hidden="true"
          onPointerDown={startResize}
          onPointerMove={onResizeMove}
          onPointerUp={endResize}
          onPointerCancel={endResize}
        />
      )}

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
              <div className="win-chat-time">No messages in the last 24h. Say hi!</div>
            )}
            {messages.map((m) => {
              const flagUrl = getFlagUrl(m.flag);
              return (
                <div key={m.id} className="win-chat-msg">
                  <span className="win-chat-time">[{formatTime(m.createdAt)}]</span>{" "}
                  {flagUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={flagUrl}
                      alt=""
                      title={m.flag ? m.flag.toUpperCase() : undefined}
                      width={15}
                      height={10}
                      style={{
                        width: 15,
                        height: 10,
                        imageRendering: "pixelated",
                        verticalAlign: "middle",
                        marginRight: 3,
                        border: "1px solid rgba(0,0,0,0.22)",
                      }}
                    />
                  )}
                  {m.avatarUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={m.avatarUrl}
                      alt=""
                      width={14}
                      height={14}
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        objectFit: "cover",
                        verticalAlign: "text-bottom",
                        marginRight: 3,
                        border: "1px solid rgba(0,0,0,0.2)",
                      }}
                    />
                  )}
                  <b style={m.color ? { color: m.color } : undefined}>&lt;{m.user}&gt;</b> {m.text}
                </div>
              );
            })}
          </div>

          {error && (
            <div style={{ color: "#991b1b", fontSize: "10px", fontWeight: "bold" }}>
              {error}
            </div>
          )}

          {username ? (
            <form className="win-chat-form" onSubmit={handleSend}>
              <div className="win-chat-input-row">
                <input
                  type="text"
                  placeholder={`Message as ${username}...`}
                  maxLength={400}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button type="submit" disabled={sending}>
                  {sending ? "..." : "Send"}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ fontSize: "11px", textAlign: "center", padding: "3px 0" }}>
              <Link href="/login" style={{ color: "#6d1a2c", fontWeight: "bold" }}>
                Sign in
              </Link>{" "}
              to post in chat.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
