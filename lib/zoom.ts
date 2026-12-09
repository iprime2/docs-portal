/** Pinch and pan maths for the image preview. Safe for client code. */
export type View = { scale: number; x: number; y: number };
export const MIN_SCALE = 1;
export const MAX_SCALE = 5;
export const FIT: View = { scale: 1, x: 0, y: 0 };

/** Keeps the image covering its frame: it cannot be dragged past its own edges. */
export function clampView(v: View, width: number, height: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale));
  const maxX = ((scale - 1) * width) / 2;
  const maxY = ((scale - 1) * height) / 2;
  const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n)) || 0; // `|| 0` turns -0 into 0
  return { scale, x: clamp(v.x, maxX), y: clamp(v.y, maxY) };
}

/**
 * Zooms to `scale` keeping the point under (fx, fy) still. Points are measured from the frame's centre,
 * which is also the transform origin.
 */
export function zoomAt(v: View, scale: number, fx: number, fy: number, width: number, height: number): View {
  const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
  const k = next / v.scale;
  return clampView({ scale: next, x: fx - (fx - v.x) * k, y: fy - (fy - v.y) * k }, width, height);
}
