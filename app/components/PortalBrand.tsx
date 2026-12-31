/* eslint-disable @next/next/no-img-element -- Renders local public/docslogos wordmark directly. */

import Link from "next/link";

export function PortalBrand({ onClick }: { onClick?: () => void } = {}) {
  return (
    <Link href="/" className="portal-brand" aria-label="barron47.com home" onClick={onClick}>
      <img
        src="/docslogos/barron47-wordmark-white.png"
        alt="barron47.com"
        width={450}
        height={88}
        decoding="async"
        fetchPriority="high"
        className="portal-brand-logo"
      />
    </Link>
  );
}
