/** Where a peek sits beside the link it grew out of. Pure, so it's tested on its own. */

export interface PeekRect { left: number; top: number; right: number; bottom: number }
export interface PeekPlacement {
  left: number;
  top: number;
  /** The anchor's centre, in the peek's own box — the point the peek scales out of. */
  originX: number;
  originY: number;
}

const GAP = 12;
const EDGE = 12;

/**
 * Beside the link: to its right when there's room, else to its left, else
 * centred over it. Vertically it lines up a little above the link and is
 * clamped inside the viewport, so a long slip near the bottom slides up.
 */
export function placePeek(anchor: PeekRect, size: { width: number; height: number }, viewport: { width: number; height: number }): PeekPlacement {
  const { width: w, height: h } = size;
  const maxLeft = Math.max(EDGE, viewport.width - EDGE - w);
  let left: number;
  if (anchor.right + GAP + w <= viewport.width - EDGE) left = anchor.right + GAP;
  else if (anchor.left - GAP - w >= EDGE) left = anchor.left - GAP - w;
  else left = Math.min(maxLeft, Math.max(EDGE, (anchor.left + anchor.right) / 2 - w / 2));

  const maxTop = Math.max(EDGE, viewport.height - EDGE - h);
  const top = Math.min(maxTop, Math.max(EDGE, anchor.top - 48));

  const cx = (anchor.left + anchor.right) / 2;
  const cy = (anchor.top + anchor.bottom) / 2;
  return {
    left,
    top,
    originX: Math.min(w, Math.max(0, cx - left)),
    originY: Math.min(h, Math.max(0, cy - top)),
  };
}
