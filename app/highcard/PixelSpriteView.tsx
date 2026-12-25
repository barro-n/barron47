"use client";

import type { PixelSprite } from "./pixel-art";

export function PixelSpriteView({
  sprite,
  size = 32,
  locked = false,
  small = false,
}: {
  sprite: PixelSprite;
  size?: number;
  locked?: boolean;
  small?: boolean;
}) {
  return (
    <div
      className={`hc-sprite-frame${small ? " sm" : ""}${locked ? " locked" : ""}`}
      style={{ background: sprite.bg, borderColor: locked ? "#334155" : sprite.border }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${sprite.width} ${sprite.height}`}
        shapeRendering="crispEdges"
        className="hc-px-svg"
      >
        {sprite.rects.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} />
        ))}
      </svg>
    </div>
  );
}
