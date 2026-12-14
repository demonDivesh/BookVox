import { AudioEngine, type PlayerState } from "@/features/audio/engine";
import type { SpeakHandlers, SpeakOptions, TtsProvider } from "@/features/audio/types";
import { api, uploadBook } from "@/services/api";
import type { Paragraph } from "@/types/api";
import { PHASE, pdfFile, waitForBook } from "./env";

const phase1 = PHASE === "1" ? describe : describe.skip;

/** A provider that "speaks" instantly and records exactly what the user would have heard. */
class Recorder implements TtsProvider {
  readonly id = "browser" as const; label = "recorder"; spoken: string[] = []; onSpeak?: (n: number) => void;
  isAvailable() { return true; }
  async listVoices() { return []; }
  speak(text: string, _o: SpeakOptions, h: SpeakHandlers) {
    this.spoken.push(text); this.onSpeak?.(this.spoken.length);
    const t = setTimeout(() => h.onEnd(), 0);
    return () => clearTimeout(t);
  }
}

const until = async (cond: () => boolean, ms = 15000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 5)); } };

phase1("audio engine against the live backend", () => {
  let bookId = ""; let pageCount = 0; let allParas: Paragraph[] = [];
  const make = (rec: Recorder, saved: [string, number, number][] = []) => {
    const states: PlayerState[] = [];
    const engine = new AudioEngine({
      fetchPage: async (b, p) => (await api.page(b, p)).paragraphs, fetchParagraph: (b, i) => api.paragraph(b, i),
      getProvider: () => rec, getOptions: () => ({ rate: 1 }), onChange: (s) => states.push(s), onPosition: (b, i, c) => saved.push([b, i, c]),
    });
    return { engine, states };
  };

  beforeAll(async () => {
    const r = await uploadBook(pdfFile("engine.pdf"), () => {});
    bookId = r.book.id;
    const book = await waitForBook(bookId);
    pageCount = book.page_count;
    allParas = (await api.pages(bookId, 1, 50)).pages.flatMap((p) => p.paragraphs);
  });

  it("narrates the whole book in order, sentence by sentence, across pages", async () => {
    const rec = new Recorder(); const { engine, states } = make(rec);
    await engine.load(bookId, pageCount);
    await engine.play();
    await until(() => engine.state.status === "finished");
    const expected = allParas.flatMap((p) => p.narration.map(([s, e]) => p.text.slice(s, e)));
    expect(rec.spoken).toEqual(expected);
    expect(rec.spoken.length).toBeGreaterThan(8);
    expect(rec.spoken.join(" ")).not.toMatch(/Running Header|Engine Flow Header/);
    expect(new Set(states.map((s) => s.paragraph?.page)).has(3)).toBe(true); // crossed into the last page
  });

  it("plays a single chapter from the real outline and stops at its end", async () => {
    const chapters = await api.chapters(bookId);
    const rec = new Recorder(); const { engine } = make(rec);
    await engine.load(bookId, pageCount);
    await engine.playRange(chapters[1].start_idx, chapters[1].end_idx);
    await until(() => engine.state.status === "finished");
    const text = rec.spoken.join(" ");
    expect(text).toContain("Cellular respiration");
    expect(text).toContain("Fermentation");
    expect(text).not.toMatch(/Photosynthesis converts|Genetics studies/);
  });

  it("resumes from a saved position after a simulated app restart without repeating earlier text", async () => {
    const saved: [string, number, number][] = [];
    const first = new Recorder(); first.onSpeak = () => {};
    const a = make(first, saved);
    await a.engine.load(bookId, pageCount);
    await a.engine.play();
    await until(() => first.spoken.length >= 4);
    a.engine.pause();
    const [, idx, chunk] = saved.at(-1)!;
    await api.saveProgress(bookId, { audio_idx: idx, audio_chunk: chunk });

    const prog = await api.progress(bookId); // a brand-new session reads progress back
    const second = new Recorder(); const b = make(second);
    await b.engine.load(bookId, pageCount, { idx: prog.audio_idx, chunk: prog.audio_chunk });
    expect(b.engine.state.paragraph?.idx).toBe(idx);
    expect(b.engine.state.chunk).toBe(chunk);
    await b.engine.play();
    await until(() => b.engine.state.status === "finished");
    const all = allParas.flatMap((p) => p.narration.map(([s, e]) => p.text.slice(s, e)));
    const resumedAt = all.indexOf(second.spoken[0]);
    expect(second.spoken).toEqual(all.slice(resumedAt));
    expect(resumedAt).toBeGreaterThanOrEqual(0);
  });

  it("seeking by page and skipping sentences moves the cursor without restarting from the beginning", async () => {
    const rec = new Recorder(); const { engine } = make(rec);
    await engine.load(bookId, pageCount);
    await engine.seekToPage(3);
    expect(engine.state.paragraph?.page).toBe(3);
    await engine.skipChunks(-1);
    expect(engine.state.paragraph?.page).toBe(2);
    await engine.next();
    expect(engine.state.paragraph?.page).toBe(3);
    expect(rec.spoken).toHaveLength(0); // paused navigation never speaks
  });

  it("surfaces a clear error when the book cannot be loaded", async () => {
    const rec = new Recorder(); const { engine } = make(rec);
    await engine.load("does-not-exist", 3);
    expect(engine.state.status).toBe("error");
    expect(engine.state.error).toMatch(/not found/i);
  });
});
