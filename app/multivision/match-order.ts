export function orderMatches<T extends { id: string }>(matches: readonly T[], order: readonly string[]): T[] {
  const ranks = new Map(order.map((id, index) => [id, index]));
  return [...matches].sort((a, b) =>
    (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity),
  );
}

// Reorder the visible subset while leaving hidden matches in their current slots.
export function moveMatch(
  allIds: readonly string[],
  visibleIds: readonly string[],
  draggedId: string,
  targetId: string,
  side: "before" | "after",
): string[] {
  if (draggedId === targetId || !visibleIds.includes(draggedId) || !visibleIds.includes(targetId)) {
    return [...allIds];
  }
  const reordered = visibleIds.filter((id) => id !== draggedId);
  const index = reordered.indexOf(targetId);
  reordered.splice(index + (side === "after" ? 1 : 0), 0, draggedId);
  const visible = new Set(visibleIds);
  let next = 0;
  return allIds.map((id) => visible.has(id) ? reordered[next++]! : id);
}

export function parseMatchOrder(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === "string"))]
      : [];
  } catch {
    return [];
  }
}
