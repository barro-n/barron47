"use client";

import { useEffect, useRef, useState } from "react";

type ActivityEvent = {
  id: string;
  type: string;
  text: string;
  createdAt: string;
};

const POLL_MS = 10_000;

export function ActivityTicker() {
  const [batch, setBatch] = useState<ActivityEvent[]>([]);
  const [batchKey, setBatchKey] = useState(0);
  const shownIdsRef = useRef<Set<string>>(new Set());
  const showingRef = useRef(false);
  const pendingRef = useRef<ActivityEvent[]>([]);

  useEffect(() => {
    let active = true;

    const flushPending = () => {
      if (!active || showingRef.current || pendingRef.current.length === 0) return;
      const next = pendingRef.current.splice(0, pendingRef.current.length);
      showingRef.current = true;
      setBatch(next);
      setBatchKey((k) => k + 1);
    };

    const load = () => {
      void fetch("/api/activity", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((raw) => {
          if (!active) return;
          const data = raw as { events?: ActivityEvent[] } | null;
          if (!Array.isArray(data?.events)) return;
          // Oldest-first so new events scroll in chronological order
          const unseen = [...data.events]
            .reverse()
            .filter((ev) => !shownIdsRef.current.has(ev.id));
          if (unseen.length > 0) {
            for (const ev of unseen) shownIdsRef.current.add(ev.id);
            pendingRef.current.push(...unseen);
            flushPending();
          }
        })
        .catch(() => {});
    };

    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Scale scroll duration so single notices and short batches move at a comfortable pace
  const totalChars = batch.reduce((sum, ev) => sum + ev.text.length + 6, 0);
  const durationSec = Math.max(11, Math.min(36, Math.round(totalChars * 0.22 + 9)));

  return (
    <div className="portal-ticker" role="status" aria-label="Recent site activity">
      {batch.length > 0 && (
        <div
          key={batchKey}
          className="portal-ticker-track once"
          style={{ animationDuration: `${durationSec}s` }}
          onAnimationEnd={() => {
            showingRef.current = false;
            if (pendingRef.current.length > 0) {
              const next = pendingRef.current.splice(0, pendingRef.current.length);
              showingRef.current = true;
              setBatch(next);
              setBatchKey((k) => k + 1);
            } else {
              setBatch([]);
            }
          }}
        >
          {batch.map((ev) => (
            <span key={ev.id} className="portal-ticker-item">
              <span className="portal-ticker-dot" aria-hidden="true">
                •
              </span>
              {ev.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
