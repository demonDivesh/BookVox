import { normalise } from "./segments";

/**
 * Best-effort mapping from a spoken sentence to PDF text-layer fragments.
 * Walks the fragments in reading order and accepts each one only if it appears in the sentence
 * shortly after the previous match, which avoids lighting up unrelated repeats of common words.
 */
export function matchSpans(spanTexts: string[], sentence: string, maxGap = 60): number[] {
  const target = normalise(sentence);
  if (!target) return [];
  const hits: number[] = [];
  let cursor = 0;
  spanTexts.forEach((raw, i) => {
    const t = normalise(raw);
    if (t.length < 2) return;
    const pos = target.indexOf(t, cursor);
    if (pos !== -1 && pos - cursor <= maxGap) { hits.push(i); cursor = pos + t.length; }
  });
  return hits;
}
