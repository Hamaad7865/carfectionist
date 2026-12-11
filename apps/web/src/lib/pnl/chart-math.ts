// The small bits of arithmetic the P&L charts share. Pure, so they are tested without a browser.

export type Pt = readonly [number, number];

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A smooth line through the points (Catmull-Rom turned into cubic curves). One point or none gives an empty path. */
export function smoothPath(points: readonly Pt[]): string {
  if (points.length === 0) return "";
  const first = points[0];
  let d = `M${r1(first[0])} ${r1(first[1])}`;
  if (points.length === 1) return d;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    d += ` C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d;
}

/** Line and filled area for a small trend picture. A flat series draws a flat line in the middle. */
export function sparkPaths(values: readonly number[], width = 200, height = 44, pad = 4): { line: string; area: string } {
  if (values.length === 0) return { line: "", area: "" };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const pts: Pt[] = values.map((v, i) => [pad + i * step, span === 0 ? height / 2 : height - pad - ((v - lo) / span) * (height - pad * 2)]);
  const line = smoothPath(pts);
  const last = pts[pts.length - 1];
  return { line, area: `${line} L${r1(last[0])} ${height} L${r1(pts[0][0])} ${height} Z` };
}

/** Round axis values (1, 2 or 5 times a power of ten) covering [min, max], about `count` of them. min <= 0 <= max is not required. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / Math.max(1, count - 1);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / pow;
  const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * pow;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 1000; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** "570k", "1.3M", "-40k": short axis labels for an amount in cents. */
export function compactCents(cents: number): string {
  const rupees = cents / 100;
  const abs = Math.abs(rupees);
  const sign = rupees < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${Math.round((abs / 1_000_000) * 10) / 10}M`;
  if (abs >= 1_000) return `${sign}${Math.round((abs / 1_000) * 10) / 10}k`;
  return `${sign}${Math.round(abs)}`;
}
