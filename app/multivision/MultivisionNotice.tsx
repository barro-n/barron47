"use client";

import { useEffect, useState } from "react";
import { getNoticeLinks } from "./notice-links";

export const NOTICE_STORAGE_KEY = "barron47:multivision-popup-notice-v1";
const NOTICE_DURATION_MS = 10000;

export function MultivisionNotice({ onComplete }: { onComplete: () => void }) {
  const [remaining, setRemaining] = useState(NOTICE_DURATION_MS);

  useEffect(() => {
    let elapsed = 0;
    let lastTick = performance.now();
    let visible = document.visibilityState === "visible";
    let completed = false;

    function tick() {
      const now = performance.now();
      if (visible) elapsed += now - lastTick;
      lastTick = now;
      const next = Math.max(0, NOTICE_DURATION_MS - elapsed);
      setRemaining(next);
      if (next === 0 && !completed) {
        completed = true;
        window.clearInterval(timer);
      }
    }

    function handleVisibility() {
      tick();
      visible = document.visibilityState === "visible";
    }

    const timer = window.setInterval(tick, 100);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const seconds = Math.ceil(remaining / 1000);
  const links = getNoticeLinks(typeof navigator === "undefined" ? "" : navigator.userAgent);

  const guideUrl = typeof window !== "undefined" && /^(www\.)?barron47\.com$/.test(window.location.hostname)
    ? "https://docs.barron47.com/docs/multivision-guard"
    : "/docs/multivision-guard";

  return (
    <section className="multivision-notice" aria-labelledby="multivision-notice-title">
      <div className="multivision-notice-content">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/multivision/logo.svg" alt="Multivision" className="multivision-notice-logo" />
        <h1 id="multivision-notice-title">NOTICE</h1>
        <p>
          Multivision embeds streams from unaffiliated sites, resulting in popups for{" "}
          <strong>pornography</strong>, <strong>gambling</strong>, and{" "}
          <strong>fraudulent virus notifications</strong>.
        </p>
        <p>
          To prevent popups, you can use an adblocker such as{" "}
          <a href={links.ublock} target="_blank" rel="noopener noreferrer">{links.ublockName}</a>
          {" "}or{" "}
          <a href={links.abp} target="_blank" rel="noopener noreferrer">Adblock Plus</a>
          {" "}or download{" "}
          <a href={guideUrl} target="_blank" rel="noopener noreferrer">
            our web extension
          </a>{" "}(much lighter weight).
        </p>
        <div className="multivision-notice-timer">
          <button type="button" className="multivision-notice-continue" disabled={remaining > 0} onClick={onComplete}>
            {remaining > 0 ? `Continue (${seconds}s)` : "Continue"}
          </button>
          <progress max={NOTICE_DURATION_MS} value={NOTICE_DURATION_MS - remaining} aria-label="Time until Continue is available" />
        </div>
      </div>
    </section>
  );
}
