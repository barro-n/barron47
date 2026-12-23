"use client";

import { useEffect, useState } from "react";

type ActivityEvent = {
  id: string;
  type: string;
  text: string;
  createdAt: string;
};

const POLL_MS = 15_000;

export function ActivityTicker() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);

  useEffect(() => {
    let active = true;

    const load = () => {
      void fetch("/api/activity", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((raw) => {
          if (!active) return;
          const data = raw as { events?: ActivityEvent[] } | null;
          if (Array.isArray(data?.events)) {
            setEvents(data.events);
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

  if (events.length === 0) return null;

  // Duplicate list once for seamless continuous marquee loop
  const items = [...events, ...events];

  return (
    <div className="portal-ticker" role="status" aria-label="Recent site activity">
      <div className="portal-ticker-track">
        {items.map((ev, idx) => (
          <span key={`${ev.id}-${idx}`} className="portal-ticker-item">
            <span className="portal-ticker-dot" aria-hidden="true">
              •
            </span>
            {ev.text}
          </span>
        ))}
      </div>
    </div>
  );
}
