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
import { RoleBadge } from "@/app/components/RoleBadge";
import type { RoleBadgeData } from "@/app/lib/roles-store";

type ChatMessage = {
  id: string;
  user: string;
  text: string;
  createdAt: string;
  color?: string | null;
  avatarUrl?: string | null;
  flag?: string | null;
  customRole?: RoleBadgeData | null;
};

type PublicUser = {
  id: string;
  username: string;
  color: string | null;
  flag: string | null;
  avatarUrl: string | null;
  customRole?: RoleBadgeData | null;
};

type ConversationSummary = {
  peer: PublicUser;
  lastMessage: string;
  lastAt: string;
  lastFromMe: boolean;
  unreadCount: number;
};

type DirectMessage = {
  id: string;
  fromUserId: string;
  toUserId: string;
  text: string;
  createdAt: string;
  readAt: string | null;
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function SiteChat() {
  const [minimized, setMinimized] = useState(false);
  const [tab, setTab] = useState<"chat" | "messages">("chat");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [currentUser, setCurrentUser] = useState<{ id: string; username: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 280, h: 240 });

  // Direct Messages & unread public chat state
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const [activePeer, setActivePeer] = useState<PublicUser | null>(null);
  const [thread, setThread] = useState<DirectMessage[]>([]);
  const [dmDraft, setDmDraft] = useState("");
  const [dmSending, setDmSending] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);

  const logRef = useRef<HTMLDivElement>(null);
  const dmLogRef = useRef<HTMLDivElement>(null);
  const activePeerIdRef = useRef<string | null>(null);
  const lastSeenChatIdRef = useRef<string | null>(null);
  const viewingChatRef = useRef(false);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const broadcastUnread = useCallback((count: number) => {
    setTotalUnread(count);
    window.dispatchEvent(new CustomEvent("barron47:dm-unread", { detail: count }));
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/chat", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: ChatMessage[] };
      if (!Array.isArray(data.messages)) return;
      const list = data.messages;
      setMessages(list);

      const latestId = list.length > 0 ? list[list.length - 1].id : null;
      if (viewingChatRef.current) {
        if (latestId) {
          lastSeenChatIdRef.current = latestId;
          try {
            window.localStorage.setItem("barron47:chat-last-seen", latestId);
          } catch {
            // ignore storage errors
          }
        }
        setChatUnread(0);
        return;
      }

      if (lastSeenChatIdRef.current === null) {
        let stored: string | null = null;
        try {
          stored = window.localStorage.getItem("barron47:chat-last-seen");
        } catch {
          stored = null;
        }
        if (stored) {
          lastSeenChatIdRef.current = stored;
        } else if (latestId) {
          lastSeenChatIdRef.current = latestId;
          try {
            window.localStorage.setItem("barron47:chat-last-seen", latestId);
          } catch {
            // ignore storage errors
          }
          setChatUnread(0);
          return;
        }
      }

      const lastSeen = lastSeenChatIdRef.current;
      if (!lastSeen) {
        setChatUnread(0);
        return;
      }
      const idx = list.findIndex((m) => m.id === lastSeen);
      if (idx === -1) {
        setChatUnread(list.length);
      } else {
        setChatUnread(Math.max(0, list.length - 1 - idx));
      }
    } catch {
      // ignore transient network errors during background polling
    } finally {
      setLoading(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        conversations?: ConversationSummary[];
        totalUnread?: number;
      };
      if (Array.isArray(data.conversations)) setConversations(data.conversations);
      if (typeof data.totalUnread === "number") broadcastUnread(data.totalUnread);
    } catch {
      // ignore transient polling errors
    }
  }, [broadcastUnread]);

  const loadThread = useCallback(
    async (peerId: string) => {
      try {
        const res = await fetch(`/api/messages?with=${encodeURIComponent(peerId)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          peer?: PublicUser;
          messages?: DirectMessage[];
          totalUnread?: number;
        };
        // Ignore stale responses if the user pressed Back or switched threads
        if (activePeerIdRef.current !== peerId) return;
        if (Array.isArray(data.messages)) setThread(data.messages);
        if (typeof data.totalUnread === "number") broadcastUnread(data.totalUnread);
      } catch {
        // ignore transient polling errors
      }
    },
    [broadcastUnread],
  );

  // Load signed-in account
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as {
          authenticated?: boolean;
          user?: { id?: string; username?: string };
        } | null;
        if (data?.authenticated && data.user?.id && data.user.username) {
          setCurrentUser({ id: data.user.id, username: data.user.username });
        } else {
          setCurrentUser(null);
        }
      })
      .catch(() => setCurrentUser(null));
  }, []);

  // Start minimized by default on mobile viewports (hydration-safe)
  useEffect(() => {
    if (!window.matchMedia("(max-width: 780px)").matches) return;
    const t = window.setTimeout(() => setMinimized(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  // Track whether public chat is currently visible and clear unread count when opened
  useEffect(() => {
    const isViewing = !minimized && tab === "chat";
    viewingChatRef.current = isViewing;
    if (!isViewing || messages.length === 0) return;
    const latestId = messages[messages.length - 1].id;
    lastSeenChatIdRef.current = latestId;
    try {
      window.localStorage.setItem("barron47:chat-last-seen", latestId);
    } catch {
      // ignore storage errors
    }
    const t = window.setTimeout(() => setChatUnread(0), 0);
    return () => window.clearTimeout(t);
  }, [minimized, tab, messages]);

  // Poll public site chat (even while minimized so unread counter stays live)
  useEffect(() => {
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
  }, [loadMessages]);

  const activePeerId = activePeer?.id ?? null;

  useEffect(() => {
    activePeerIdRef.current = activePeerId;
  }, [activePeerId]);

  // Poll DM conversations / unread count when signed in (even while minimized)
  useEffect(() => {
    if (!currentUser) {
      window.dispatchEvent(new CustomEvent("barron47:dm-unread", { detail: 0 }));
      return;
    }
    const init = window.setTimeout(() => {
      void loadConversations();
      if (!minimized && tab === "messages" && activePeerId) {
        void loadThread(activePeerId);
      }
    }, 0);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      if (!minimized && tab === "messages" && activePeerId) {
        void loadThread(activePeerId);
      } else {
        void loadConversations();
      }
    }, 3000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(id);
    };
  }, [currentUser, minimized, tab, activePeerId, loadConversations, loadThread]);

  // Allow clicking the top-left header notification badge to jump right into Messages
  useEffect(() => {
    const onOpenMessages = () => {
      setMinimized(false);
      setTab("messages");
    };
    window.addEventListener("barron47:open-messages", onOpenMessages);
    return () => window.removeEventListener("barron47:open-messages", onOpenMessages);
  }, []);

  // Debounced user search inside Messages tab
  useEffect(() => {
    if (!currentUser || tab !== "messages" || activePeer) return;
    const q = searchQuery.trim();
    if (!q) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void fetch(`/api/users/search?q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((raw) => {
          if (cancelled) return;
          const data = raw as { users?: PublicUser[] } | null;
          setSearchResults(Array.isArray(data?.users) ? data.users : []);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentUser, tab, activePeer, searchQuery]);

  // Keep scrolled to newest message
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, minimized, tab]);

  useEffect(() => {
    const el = dmLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length, activePeer, minimized, tab]);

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
    const nextW = Math.max(280, Math.min(window.innerWidth - 32, r.origW + (r.startX - e.clientX)));
    const nextH = Math.max(180, Math.min(window.innerHeight - 100, r.origH + (r.startY - e.clientY)));
    setSize({ w: Math.round(nextW), h: Math.round(nextH) });
  }

  function endResize() {
    resizeRef.current = null;
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json()) as { error?: string; messages?: ChatMessage[] };
      if (!res.ok) {
        setError(data.error || "Failed to send.");
        return;
      }
      setDraft("");
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      } else {
        await loadMessages();
      }
    } catch {
      setError("Network error.");
    } finally {
      setSending(false);
    }
  }

  async function handleSendDm(e: FormEvent) {
    e.preventDefault();
    if (!activePeer || dmSending) return;
    const text = dmDraft.trim();
    if (!text) return;
    setDmSending(true);
    setDmError(null);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toUserId: activePeer.id, text }),
      });
      const data = (await res.json()) as { error?: string; message?: DirectMessage };
      if (!res.ok) {
        setDmError(data.error || "Failed to send.");
        return;
      }
      setDmDraft("");
      if (data.message) {
        setThread((prev) => [...prev, data.message!]);
      } else {
        await loadThread(activePeer.id);
      }
      void loadConversations();
    } catch {
      setDmError("Network error.");
    } finally {
      setDmSending(false);
    }
  }

  function openPeer(peer: PublicUser) {
    activePeerIdRef.current = peer.id;
    setActivePeer(peer);
    setThread([]);
    setDmError(null);
    setSearchQuery("");
    setSearchResults([]);
    void loadThread(peer.id);
  }

  return (
    <section
      className={`win-chat${minimized ? " minimized" : ""}`}
      aria-label="barron47 chat"
      style={minimized ? undefined : { width: size.w, height: size.h }}
    >
      {!minimized && (
        <div
          className="win-chat-resize-tl"
          onPointerDown={startResize}
          onPointerMove={onResizeMove}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          aria-hidden="true"
        />
      )}

      <div className="win-chat-title">
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <span>■ barron47 chat</span>
          {totalUnread + chatUnread > 0 && (
            <button
              type="button"
              className="win-chat-unread-pill"
              onClick={() => {
                setMinimized(false);
                setTab(chatUnread > 0 ? "chat" : "messages");
              }}
              title={`${totalUnread + chatUnread} unread message${totalUnread + chatUnread === 1 ? "" : "s"}`}
              aria-label={`${totalUnread + chatUnread} unread message${totalUnread + chatUnread === 1 ? "" : "s"}`}
            >
              {totalUnread + chatUnread}
            </button>
          )}
        </span>
        <div className="win-chat-controls">
          <button
            type="button"
            aria-label={minimized ? "Restore barron47 chat" : "Minimize barron47 chat"}
            onClick={() => setMinimized((m) => !m)}
          >
            {minimized ? "+" : "_"}
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="win-chat-tabs" role="tablist" aria-label="Chat modes">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chat"}
            className={`win-chat-tab${tab === "chat" ? " active" : ""}`}
            onClick={() => setTab("chat")}
          >
            Chat
            {chatUnread > 0 && (
              <span className="win-chat-tab-badge">{chatUnread}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "messages"}
            className={`win-chat-tab${tab === "messages" ? " active" : ""}`}
            onClick={() => setTab("messages")}
          >
            Messages
            {totalUnread > 0 && (
              <span className="win-chat-tab-badge">{totalUnread}</span>
            )}
          </button>
        </div>
      )}

      {!minimized && tab === "chat" && (
        <div className="win-chat-body">
          <div className="win-chat-log" ref={logRef}>
            {loading && messages.length === 0 && (
              <div style={{ color: "#666666" }}>Connecting...</div>
            )}
            {!loading && messages.length === 0 && (
              <div style={{ color: "#666666" }}>No messages yet. Say hi.</div>
            )}
            {messages.map((m) => {
              const flagUrl = getFlagUrl(m.flag);
              return (
                <div key={m.id} className="win-chat-msg">
                  <span className="win-chat-meta">
                    <span className="win-chat-time">[{formatTime(m.createdAt)}]</span>
                    {flagUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={flagUrl}
                        alt=""
                        title={m.flag ? m.flag.toUpperCase() : undefined}
                        width={15}
                        height={10}
                        className="win-chat-flag"
                      />
                    )}
                    <Link
                      href={`/u/${encodeURIComponent(m.user)}`}
                      style={{ textDecoration: "none", color: m.color || undefined }}
                    >
                      <b style={m.color ? { color: m.color } : undefined}>&lt;{m.user}&gt;</b>
                    </Link>
                    <RoleBadge role={m.customRole} size="xs" />
                  </span>
                  <span className="win-chat-text">{m.text}</span>
                </div>
              );
            })}
          </div>

          {error && (
            <div style={{ color: "#991b1b", fontSize: "10px", fontWeight: "bold" }}>
              {error}
            </div>
          )}

          {currentUser ? (
            <form className="win-chat-form" onSubmit={handleSend}>
              <div className="win-chat-input-row">
                <input
                  type="text"
                  placeholder={`Message as ${currentUser.username}...`}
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

      {!minimized && tab === "messages" && (
        <div className="win-chat-body">
          {!currentUser ? (
            <div
              style={{
                flex: 1,
                display: "grid",
                placeItems: "center",
                textAlign: "center",
                fontSize: "11px",
                padding: "12px",
                background: "#ffffff",
                border: "1px solid #a87b86",
              }}
            >
              <div>
                <Link href="/login" style={{ color: "#6d1a2c", fontWeight: "bold" }}>
                  Sign in
                </Link>{" "}
                to message users.
              </div>
            </div>
          ) : (
            <>
              <div
                style={{
                  fontSize: "9px",
                  color: "#666666",
                  textAlign: "center",
                  lineHeight: 1.2,
                }}
              >
                Messages are deleted after 3 days.
              </div>
              {activePeer ? (
                <>
              <div className="win-dm-head">
                <button
                  type="button"
                  className="win-dm-back"
                  onClick={() => {
                    activePeerIdRef.current = null;
                    setActivePeer(null);
                    setThread([]);
                    setDmError(null);
                    void loadConversations();
                  }}
                >
                  ← Back
                </button>
                <Link
                  href={`/u/${encodeURIComponent(activePeer.username)}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    textDecoration: "none",
                    fontWeight: "bold",
                    color: activePeer.color || "#6d1a2c",
                    minWidth: 0,
                  }}
                >
                  {getFlagUrl(activePeer.flag) && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={getFlagUrl(activePeer.flag)!}
                      alt=""
                      width={15}
                      height={10}
                      className="win-chat-flag"
                    />
                  )}
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {activePeer.username}
                  </span>
                  <RoleBadge role={activePeer.customRole} size="xs" />
                </Link>
              </div>

              <div className="win-chat-log" ref={dmLogRef}>
                {thread.length === 0 && (
                  <div style={{ color: "#666666" }}>
                    No messages with {activePeer.username} yet.
                  </div>
                )}
                {thread.map((m) => {
                  const mine = m.fromUserId === currentUser.id;
                  return (
                    <div key={m.id} className="win-chat-msg">
                      <span className="win-chat-meta">
                        <span className="win-chat-time">[{formatTime(m.createdAt)}]</span>
                        <b
                          style={{
                            color: mine ? "#111111" : activePeer.color || "#6d1a2c",
                          }}
                        >
                          &lt;{mine ? currentUser.username : activePeer.username}&gt;
                        </b>
                      </span>
                      <span className="win-chat-text">{m.text}</span>
                    </div>
                  );
                })}
              </div>

              {dmError && (
                <div style={{ color: "#991b1b", fontSize: "10px", fontWeight: "bold" }}>
                  {dmError}
                </div>
              )}

              <form className="win-chat-form" onSubmit={handleSendDm}>
                <div className="win-chat-input-row">
                  <input
                    type="text"
                    placeholder={`Message ${activePeer.username}...`}
                    maxLength={500}
                    value={dmDraft}
                    onChange={(e) => setDmDraft(e.target.value)}
                  />
                  <button type="submit" disabled={dmSending}>
                    {dmSending ? "..." : "Send"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="win-chat-input-row">
                <input
                  type="text"
                  placeholder="Search users..."
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (!val.trim()) {
                      setSearchResults([]);
                      setSearching(false);
                    }
                  }}
                  aria-label="Search users to message"
                />
              </div>

              <div className="win-chat-log">
                {searchQuery.trim() ? (
                  searching ? (
                    <div style={{ color: "#666666" }}>Searching...</div>
                  ) : searchResults.length === 0 ? (
                    <div style={{ color: "#666666" }}>No users found.</div>
                  ) : (
                    searchResults.map((u) => {
                      const flagUrl = getFlagUrl(u.flag);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          className="win-dm-row"
                          onClick={() => openPeer(u)}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                            {flagUrl && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={flagUrl}
                                alt=""
                                width={15}
                                height={10}
                                className="win-chat-flag"
                              />
                            )}
                            <b style={u.color ? { color: u.color } : undefined}>{u.username}</b>
                            <RoleBadge role={u.customRole} size="xs" />
                          </span>
                          <span style={{ fontSize: "10px", color: "#6d1a2c" }}>Message</span>
                        </button>
                      );
                    })
                  )
                ) : conversations.length === 0 ? (
                  <div style={{ color: "#666666" }}>
                    No messages yet. Search a username above.
                  </div>
                ) : (
                  conversations.map((c) => {
                    const flagUrl = getFlagUrl(c.peer.flag);
                    return (
                      <button
                        key={c.peer.id}
                        type="button"
                        className="win-dm-row"
                        onClick={() => openPeer(c.peer)}
                      >
                        <span style={{ display: "grid", gap: "1px", minWidth: 0, textAlign: "left" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            {flagUrl && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={flagUrl}
                                alt=""
                                width={15}
                                height={10}
                                className="win-chat-flag"
                              />
                            )}
                            <b style={c.peer.color ? { color: c.peer.color } : undefined}>
                              {c.peer.username}
                            </b>
                            <RoleBadge role={c.peer.customRole} size="xs" />
                          </span>
                          <span className="win-dm-snippet">
                            {c.lastFromMe ? "You: " : ""}
                            {c.lastMessage}
                          </span>
                        </span>
                        {c.unreadCount > 0 && (
                          <span className="win-chat-tab-badge">{c.unreadCount}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
