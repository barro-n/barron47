"use client";

/* eslint-disable @next/next/no-img-element -- Renders local public/docslogos brand marks directly. */

import { useEffect, useState } from "react";
import "./portal-intro.css";

const SESSION_KEY = "barron47:intro-seen-v1";
const INTRO_DURATION_MS = 1000;
const INTRO_FADE_MS = 250;

export default function PortalIntro() {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const [runId, setRunId] = useState(0);

  // Allow dev mode button to replay the intro animation on demand
  useEffect(() => {
    const onReplay = () => {
      setFading(false);
      setVisible(true);
      setRunId((n) => n + 1);
    };
    window.addEventListener("barron47:replay-intro", onReplay);
    return () => window.removeEventListener("barron47:replay-intro", onReplay);
  }, []);

  useEffect(() => {
    let seen = false;
    if (runId === 0) {
      try {
        seen = window.sessionStorage.getItem(SESSION_KEY) === "1";
      } catch {
        seen = false;
      }
      if (seen) return;
    }

    const showTimer = window.setTimeout(() => {
      setFading(false);
      setVisible(true);
    }, 0);

    const fadeTimer = window.setTimeout(() => {
      setFading(true);
      try {
        window.sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // ignore storage errors
      }
    }, INTRO_DURATION_MS);

    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [runId]);

  useEffect(() => {
    if (!fading) return;
    const hideTimer = window.setTimeout(() => setVisible(false), INTRO_FADE_MS);
    return () => window.clearTimeout(hideTimer);
  }, [fading]);

  if (!visible) return null;

  const dismiss = () => {
    setFading(true);
    try {
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      key={runId}
      className={`pintro-root${fading ? " is-fading" : ""}`}
      role="presentation"
      aria-label="barron47 intro"
      onClick={dismiss}
    >
      <div className="pintro-wordmark">
        <img
          src="/docslogos/barron47-wordmark-white.png"
          alt="barron47"
          className="pintro-word"
        />
      </div>
    </div>
  );
}
