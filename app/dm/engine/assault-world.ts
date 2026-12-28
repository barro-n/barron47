// Legacy GLB arena loader removed in favor of the procedural Switchyard arena.
// Stub retained solely so type imports remain valid during transition.

import type { GlbWorldHandle } from "@/app/cs2/engine/glb-world";

export async function loadAssaultWithBmw(): Promise<GlbWorldHandle> {
  throw new Error("Legacy GLB arena loading has been removed. Use procedural Switchyard.");
}
