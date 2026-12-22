"use client";

export function AppLoadingBar({
  name,
  status = "Loading assets…",
  progress,
}: {
  name: string;
  status?: string;
  progress?: number;
}) {
  const pct =
    typeof progress === "number" && Number.isFinite(progress)
      ? Math.max(8, Math.min(100, Math.round(progress)))
      : null;

  return (
    <div className="app-loading" role="status" aria-label={`Loading ${name}`}>
      <svg viewBox="0 0 575 165" width={76} height={26} aria-hidden="true">
        <path
          fill="currentColor"
          fillRule="evenodd"
          transform="skewX(15)"
          d="M106 1H438C550 1 557 54 454 79C554 95 509 164 354 164H1L67 62H356C386 62 394 38 359 38H82ZM180 100L164 125H333C368 125 376 100 344 100Z"
        />
      </svg>
      <div className="app-loading-track" aria-hidden="true">
        <span
          style={
            pct !== null
              ? {
                  animation: "none",
                  transform: "none",
                  width: `${pct}%`,
                  transition: "width 180ms ease-out",
                }
              : undefined
          }
        />
      </div>
      <div
        style={{
          fontFamily: "var(--font-mono-ui, monospace)",
          fontSize: "10px",
          letterSpacing: "0.06em",
          opacity: 0.72,
          textTransform: "uppercase",
        }}
      >
        {status}
      </div>
    </div>
  );
}
