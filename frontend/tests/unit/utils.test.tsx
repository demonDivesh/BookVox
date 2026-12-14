import { render, screen } from "@testing-library/react";
import { pickDefaultVoice, sampleFor } from "@/features/audio/voices";
import { voicesForLanguage, type VoiceInfo } from "@/features/audio/types";
import type { Chapter } from "@/types/api";
import { chapterForPage, chapterForParagraph } from "@/utils/chapters";
import { clamp, clip, formatBytes, languageName, pct, timeAgo } from "@/utils/format";
import { Markdown } from "@/utils/markdown";
import { matchSpans } from "@/utils/pdfHighlight";
import { buildSegments, normalise } from "@/utils/segments";

describe("buildSegments", () => {
  it("splits at range boundaries and tags overlaps", () => {
    const s = buildSegments("Hello brave new world", [{ start: 0, end: 11, kind: "sent" }, { start: 6, end: 11, kind: "word" }]);
    expect(s.map((x) => [x.text, x.kinds])).toEqual([["Hello ", ["sent"]], ["brave", ["sent", "word"]], [" new world", []]]);
  });
  it("clamps out-of-range and ignores empty ranges; round-trips the text", () => {
    const text = "abcdef";
    const s = buildSegments(text, [{ start: -5, end: 2, kind: "a" }, { start: 4, end: 99, kind: "b" }, { start: 3, end: 3, kind: "c" }]);
    expect(s.map((x) => x.text).join("")).toBe(text);
    expect(s.flatMap((x) => x.kinds)).toEqual(["a", "b"]);
  });
  it("returns the whole text when there are no ranges and carries ids", () => {
    expect(buildSegments("xyz", [])).toEqual([{ text: "xyz", kinds: [], ids: [], start: 0 }]);
    expect(buildSegments("xyz", [{ start: 0, end: 3, kind: "h", id: 7 }])[0].ids).toEqual([7]);
  });
});

describe("matchSpans (PDF narration highlight)", () => {
  const spans = ["Photosynthesis converts", "light energy", "into chemical", "energy.", "Plants absorb sunlight"];
  it("matches fragments of the spoken sentence in order", () => {
    expect(matchSpans(spans, "Photosynthesis converts light energy into chemical energy.")).toEqual([0, 1, 2, 3]);
  });
  it("does not light up unrelated repeats far from the cursor", () => {
    expect(matchSpans(["the", "unrelated words here", "the"], "the cat sat quietly " + "x".repeat(100) + " the", 20)).toEqual([0]);
  });
  it("handles empty and punctuation-only input", () => {
    expect(matchSpans(["a", "..."], "")).toEqual([]);
    expect(matchSpans(["!!", ""], "hello")).toEqual([]);
    expect(normalise("  Hello,  WORLD! ")).toBe("hello world");
  });
});

describe("chapters helpers", () => {
  const ch = (id: number, start_page: number, start_idx: number, end_idx: number): Chapter => ({ id, order: id, title: `C${id}`, level: 1, start_page, start_idx, end_idx });
  const list = [ch(1, 1, 0, 9), ch(2, 5, 10, 19), ch(3, 9, 20, 29)];
  it("finds the chapter for a page", () => {
    expect(chapterForPage(list, 1)?.id).toBe(1);
    expect(chapterForPage(list, 8)?.id).toBe(2);
    expect(chapterForPage(list, 99)?.id).toBe(3);
    expect(chapterForPage([], 3)).toBeUndefined();
  });
  it("finds the chapter for a paragraph", () => {
    expect(chapterForParagraph(list, 15)?.id).toBe(2);
    expect(chapterForParagraph(list, 500)).toBeUndefined();
  });
});

describe("format helpers", () => {
  it("formats bytes, percentages, clamps and clips", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(pct(0.256)).toBe("26%");
    expect(pct(5)).toBe("100%");
    expect(clamp(5, 1, 3)).toBe(3);
    expect(clip("short", 10)).toBe("short");
    expect(clip("a long sentence here", 10).length).toBeLessThanOrEqual(10);
  });
  it("describes relative times", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    expect(timeAgo(null)).toBe("never");
    expect(timeAgo("2026-01-10T11:59:50Z", now)).toBe("just now");
    expect(timeAgo("2026-01-10T11:30:00Z", now)).toBe("30 min ago");
    expect(timeAgo("2026-01-10T09:00:00Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-01-08T12:00:00Z", now)).toBe("2 d ago");
  });
  it("names languages and tolerates unknown tags", () => {
    expect(languageName("en")).toBe("English");
    expect(languageName("hi")).toBe("Hindi");
    expect(languageName("und")).toBe("Unknown");
    expect(languageName(null)).toBe("Unknown");
  });
});

describe("voice selection", () => {
  const v = (id: string, lang: string, local = false): VoiceInfo => ({ id, name: id, lang, provider: "browser", local });
  const voices = [v("a", "en-GB"), v("b", "en-US", true), v("c", "hi-IN"), v("d", "en-US")];
  it("filters by base language and never invents support", () => {
    expect(voicesForLanguage(voices, "en").map((x) => x.id)).toEqual(["a", "b", "d"]);
    expect(voicesForLanguage(voices, "hi").map((x) => x.id)).toEqual(["c"]);
    expect(voicesForLanguage(voices, "fr")).toEqual([]);
    expect(voicesForLanguage(voices, "und")).toHaveLength(4);
  });
  it("prefers exact regional, on-device voices; returns undefined when the language has none", () => {
    expect(pickDefaultVoice(voices, "en-US")?.id).toBe("b");
    expect(pickDefaultVoice(voices, "en")?.id).toBe("b");
    expect(pickDefaultVoice(voices, "fr")).toBeUndefined();
    expect(pickDefaultVoice(voices, "und")?.id).toBe("a");
    expect(pickDefaultVoice([], "en")).toBeUndefined();
  });
  it("has a sample sentence per language with an English fallback", () => {
    expect(sampleFor("hi")).toMatch(/नमस्ते/);
    expect(sampleFor("xx")).toBe(sampleFor("en"));
  });
});

describe("Markdown renderer", () => {
  it("renders headings, bold, lists and page citations without injecting HTML", () => {
    const { container } = render(<Markdown text={"**From the book**\nPhotosynthesis makes **glucose** [p.2].\n\n- first\n- second\n\n1. one\n2. two\n\n<script>alert(1)</script>"} />);
    expect(screen.getByText("From the book")).toBeInTheDocument();
    expect(screen.getByText("glucose").tagName).toBe("STRONG");
    expect(screen.getByText("p.2")).toBeInTheDocument();
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });
});
