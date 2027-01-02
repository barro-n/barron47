import type { ReactNode } from "react";
import type { ShowcardSlide } from "@/app/lib/showcard-store";
import type { AppId } from "@/app/workspace/apps";
import "./showcard.css";

type ShowcardProps = {
  slide: ShowcardSlide;
  onOpenApp?: (app: AppId) => void;
  children?: ReactNode;
};

export function Showcard({ slide, onOpenApp, children }: ShowcardProps) {
  const logoHeight = slide.logoHeight ?? (slide.id === "highcard" ? undefined : 24);
  return (
    <>
      {slide.badge && (
        <div className="portal-hc-toast-bar">
          <span key={slide.id}>{slide.badge}</span>
        </div>
      )}

      <div className="portal-hc-toast-body">
        <div className="portal-hc-toast-stage" key={slide.id}>
          {slide.theme === "xmas" ? (
            <>
              <div className="portal-hc-toast-xmas-icon" aria-hidden="true">❄ ★ ❄</div>
              <strong className="portal-hc-toast-xmas-title">{slide.title}</strong>
              {slide.body && <p>{slide.body}</p>}
            </>
          ) : (
            <>
              {slide.logoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={slide.logoUrl}
                  alt={slide.title}
                  className={slide.id === "highcard" ? "portal-hc-toast-logo" : undefined}
                  style={logoHeight === undefined ? undefined : { height: logoHeight, width: "auto" }}
                />
              ) : (
                <strong style={{ fontSize: "18px" }}>{slide.title}</strong>
              )}
              {slide.showBarronLogo && (
                <div className="portal-hc-toast-brand">
                  <span>ONLY ON</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/docslogos/barron47-wordmark-white.png" alt="barron47" />
                </div>
              )}
              {slide.logoUrl && slide.id !== "highcard" ? (
                <strong style={{ fontSize: "16px" }}>{slide.title}</strong>
              ) : null}
              <p>{slide.body}</p>
              {slide.ctaLabel && slide.appId && (
                <button
                  type="button"
                  className="portal-hc-toast-play"
                  disabled={!onOpenApp}
                  onClick={() => slide.appId && onOpenApp?.(slide.appId)}
                >
                  {slide.ctaLabel}
                </button>
              )}
            </>
          )}
        </div>
        {children}
      </div>
    </>
  );
}
