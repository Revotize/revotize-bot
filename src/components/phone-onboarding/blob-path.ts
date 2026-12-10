/** One wave in a blob's outline: radius gains `amp` × sin(`freq`·θ + `phase`). */
export interface Wave { freq: number; amp: number; phase: number }

/**
 * A closed, smooth SVG path around (cx, cy): `points` samples of a radius that waves around `radius`, joined with
 * Catmull-Rom curves so the outline has no corners.
 */
export function blobPath({ cx, cy, radius, waves, points = 48, squashY = 1 }: { cx: number; cy: number; radius: number; waves: readonly Wave[]; points?: number; squashY?: number }): string {
  const at = Array.from({ length: points }, (_, i) => {
    const angle = (i / points) * Math.PI * 2;
    const r = radius * (1 + waves.reduce((sum, wave) => sum + wave.amp * Math.sin(wave.freq * angle + wave.phase), 0));
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle) * squashY] as const;
  });
  const point = (i: number) => at[(i + points) % points]!;
  const round = (value: number) => Math.round(value * 10) / 10;
  let d = `M${round(at[0]![0])} ${round(at[0]![1])}`;
  for (let i = 0; i < points; i++) {
    const [x0, y0] = point(i - 1), [x1, y1] = point(i), [x2, y2] = point(i + 1), [x3, y3] = point(i + 2);
    d += `C${round(x1 + (x2 - x0) / 6)} ${round(y1 + (y2 - y0) / 6)} ${round(x2 - (x3 - x1) / 6)} ${round(y2 - (y3 - y1) / 6)} ${round(x2)} ${round(y2)}`;
  }
  return `${d}Z`;
}
