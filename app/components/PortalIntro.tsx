"use client";

/* eslint-disable @next/next/no-img-element -- Renders the local brand mark directly. */

import { useEffect, useState } from "react";
import "./portal-intro.css";

const SESSION_KEY = "barron47:intro-seen-v1";
const INTRO_DURATION_MS = 1500;
const INTRO_FADE_MS = 250;

export default function PortalIntro({ ready }: { ready: boolean }) {
  const [run, setRun] = useState(0);
  const [elapsedRun, setElapsedRun] = useState(-1);
  const [finishedRun, setFinishedRun] = useState(-1);
  const fading = ready && elapsedRun === run;

  useEffect(() => {
    const replay = () => setRun((previous) => previous + 1);
    window.addEventListener("barron47:replay-intro", replay);
    return () => window.removeEventListener("barron47:replay-intro", replay);
  }, []);

  useEffect(() => {
    let duration = INTRO_DURATION_MS;
    try {
      if (run === 0 && sessionStorage.getItem(SESSION_KEY) === "1") duration = 0;
    } catch {
      // Show the full intro when session storage is unavailable.
    }
    const timer = window.setTimeout(() => setElapsedRun(run), duration);
    return () => window.clearTimeout(timer);
  }, [run]);

  useEffect(() => {
    if (!fading) return;
    const timer = window.setTimeout(() => {
      setFinishedRun(run);
      try {
        sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // Storage is optional.
      }
    }, INTRO_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [fading, run]);

  if (finishedRun === run) return null;
  return (
    <div key={run} className={`pintro-root${fading ? " is-fading" : ""}`} role="status" aria-label="Loading barron47">
      <div className="pintro-lockup">
        <div className="pintro-wordmark">
          <img src="/docslogos/barron47-wordmark-white.png" width={450} height={88}
            fetchPriority="high" alt="" className="pintro-word" />
        </div>
        <div className="pintro-track" aria-hidden="true"><span /></div>
      </div>
    </div>
  );
}
