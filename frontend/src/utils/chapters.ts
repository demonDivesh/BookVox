import type { Chapter } from "@/types/api";

/** The chapter containing `page` (last chapter that starts on or before it). */
export function chapterForPage(chapters: Chapter[], page: number): Chapter | undefined {
  let found: Chapter | undefined;
  for (const c of chapters) if (c.start_page <= page) found = c; else break;
  return found ?? chapters[0];
}
export function chapterForParagraph(chapters: Chapter[], idx: number): Chapter | undefined {
  return chapters.find((c) => idx >= c.start_idx && idx <= c.end_idx);
}
