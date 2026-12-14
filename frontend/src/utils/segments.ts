export interface Range { start: number; end: number; kind: string; id?: number }
export interface Segment { text: string; kinds: string[]; ids: number[]; start: number }

/** Splits `text` at every range boundary and tags each piece with the ranges covering it. */
export function buildSegments(text: string, ranges: Range[]): Segment[] {
  const valid = ranges.filter((r) => r.end > r.start && r.start < text.length && r.end > 0)
    .map((r) => ({ ...r, start: Math.max(r.start, 0), end: Math.min(r.end, text.length) }));
  const cuts = [...new Set([0, text.length, ...valid.flatMap((r) => [r.start, r.end])])].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    const cover = valid.filter((r) => r.start <= a && r.end >= b);
    out.push({ text: text.slice(a, b), kinds: cover.map((r) => r.kind), ids: cover.flatMap((r) => (r.id !== undefined ? [r.id] : [])), start: a });
  }
  return out;
}

/** Normalise for loose matching between spoken text and PDF text-layer fragments. */
export const normalise = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
