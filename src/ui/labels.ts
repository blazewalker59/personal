/** A label chip at its projected anchor: centred on `x`, its bottom edge at `y` (CSS px). */
export interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LABEL_GAP = 4;

/**
 * Collision avoidance for the floating labels. Labels nearer the viewer (lower on screen) keep
 * their spot; any label whose rect overlaps an already-placed one is stacked upward above it.
 * Returns each label's vertical offset (≤ 0, in input order).
 */
export function stackLabels(items: readonly LabelRect[], gap = LABEL_GAP): number[] {
  const order = items.map((_, i) => i).sort((a, b) => items[b]!.y - items[a]!.y);
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const offsets = items.map(() => 0);
  for (const i of order) {
    const it = items[i]!;
    const x0 = it.x - it.w / 2 - gap,
      x1 = it.x + it.w / 2 + gap;
    let bottom = it.y;
    for (let guard = 0; guard < 12; guard++) {
      const top = bottom - it.h;
      const hit = placed.find((r) => x0 < r.x1 && x1 > r.x0 && top < r.y1 && bottom > r.y0);
      if (!hit) break;
      bottom = hit.y0 - gap;
    }
    placed.push({ x0, x1, y0: bottom - it.h, y1: bottom });
    offsets[i] = bottom - it.y;
  }
  return offsets;
}
