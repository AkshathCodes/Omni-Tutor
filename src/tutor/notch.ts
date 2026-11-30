import type { Bounds } from "./contracts";

/** Electron work areas and window bounds are expressed in device-independent pixels. */
export function notchBounds(workArea: Bounds, expanded: boolean | "companion"): Bounds {
  const width = Math.min(workArea.width, expanded === "companion" ? 420 : expanded ? 696 : 88);
  const height = Math.min(workArea.height, expanded === "companion" ? 398 : expanded ? 590 : 24);
  return {
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y,
    width,
    height,
  };
}
