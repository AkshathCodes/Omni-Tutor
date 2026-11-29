import type { Bounds } from "./contracts";

/** Electron work areas and window bounds are expressed in device-independent pixels. */
export function notchBounds(workArea: Bounds, expanded: boolean): Bounds {
  const width = Math.min(workArea.width, expanded ? 696 : 240);
  const height = Math.min(workArea.height, expanded ? 590 : 46);
  return {
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y,
    width,
    height,
  };
}
