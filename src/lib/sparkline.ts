/* ------------------------------------------------------------------ */
/*  Sparkline geometry: sample → path builders (visual helpers)        */
/* ------------------------------------------------------------------ */

/** Fraction heights of the design snapshot jagged green line. */
export const DEFAULT_SAMPLES = [
  0.1, 0.34, 0.18, 0.52, 0.3, 0.64, 0.42, 0.8, 0.56, 0.92, 0.68, 1.0,
];

/** Samples live over the left ~30% of a 140×48 track above 4 grid lines. */
export function buildSpark(samples: number[]) {
  if (samples.length < 2)
    return { line: "", area: "" };
  const n = samples.length;
  const pts = samples.map((f, i) => {
    const x = 2 + (i / (n - 1)) * 40; // line only occupies ~30% of the track
    const y = 46 - f * 40;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const line = `M ${pts.join(" L ")}`;
  const area = `${line} L ${pts[pts.length - 1].split(",")[0]} 46 L ${pts[0].split(",")[0]} 46 Z`;
  return { line, area };
}
