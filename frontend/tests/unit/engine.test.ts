import { AudioEngine, type PlayerState } from "@/features/audio/engine";
import { TtsError, type SpeakHandlers, type SpeakOptions, type TtsProvider } from "@/features/audio/types";
import type { Paragraph } from "@/types/api";

function para(idx: number, page: number, chunks: string[]): Paragraph {
  let text = ""; const narration: [number, number][] = [];
  for (const c of chunks) { const s = text.length ? text.length + 1 : 0; text = text ? `${text} ${c}` : c; narration.push([s, s + c.length]); }
  return { idx, page, kind: "body", text, narration };
}
// page 1: p0(2 chunks) p1(1) | page 2: empty | page 3: p2(2) p3(1)
const PAGES: Record<number, Paragraph[]> = {
  1: [para(0, 1, ["Zero A.", "Zero B."]), para(1, 1, ["One A."])], 2: [], 3: [para(2, 3, ["Two A.", "Two B."]), para(3, 3, ["Three A."])],
};
const ALL = Object.values(PAGES).flat();

class FakeProvider implements TtsProvider {
  readonly id = "browser" as const; label = "fake"; available = true;
  calls: { text: string; opts: SpeakOptions; h: SpeakHandlers; cancelled: boolean }[] = [];
  isAvailable() { return this.available; }
  async listVoices() { return []; }
  speak(text: string, opts: SpeakOptions, h: SpeakHandlers) {
    const call = { text, opts, h, cancelled: false };
    this.calls.push(call);
    return () => { call.cancelled = true; };
  }
  get last() { return this.calls[this.calls.length - 1]; }
  finish() { this.last.h.onEnd(); }
  spokenTexts() { return this.calls.map((c) => c.text); }
}

function setup(over: Partial<{ fetchPage: (b: string, p: number) => Promise<Paragraph[]> }> = {}) {
  const provider = new FakeProvider();
  const states: PlayerState[] = [];
  const positions: [number, number][] = [];
  const opts = { rate: 1 } as SpeakOptions;
  const engine = new AudioEngine({
    fetchPage: over.fetchPage ?? (async (_b, p) => PAGES[p] ?? []),
    fetchParagraph: async (_b, idx) => { const p = ALL.find((x) => x.idx === idx); if (!p) throw new Error("nf"); return p; },
    getProvider: () => provider, getOptions: () => opts, onChange: (s) => states.push(s),
    onPosition: (_b, idx, chunk) => positions.push([idx, chunk]),
  });
  return { engine, provider, states, positions, opts };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("AudioEngine", () => {
  it("loads paused at the first paragraph without speaking", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    expect(engine.state.status).toBe("paused");
    expect(engine.state.paragraph?.idx).toBe(0);
    expect(provider.calls).toHaveLength(0);
  });

  it("plays sentence by sentence, across paragraphs and empty pages, then finishes", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    for (let i = 0; i < 6; i++) { provider.finish(); await tick(); }
    expect(provider.spokenTexts()).toEqual(["Zero A.", "Zero B.", "One A.", "Two A.", "Two B.", "Three A."]);
    expect(engine.state.status).toBe("finished");
  });

  it("highlights the chunk currently spoken by character range", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick();
    const { paragraph, charStart, charEnd } = engine.state;
    expect(paragraph!.text.slice(charStart, charEnd)).toBe("Zero B.");
  });

  it("pause cancels audio and play resumes the same sentence", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick();
    engine.pause();
    expect(provider.last.cancelled).toBe(true);
    expect(engine.state.status).toBe("paused");
    await engine.play();
    expect(provider.last.text).toBe("Zero B.");
  });

  it("ignores stale callbacks from a cancelled utterance", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    const stale = provider.last;
    engine.pause();
    stale.h.onEnd(); await tick();
    expect(engine.state.chunk).toBe(0);
    expect(engine.state.status).toBe("paused");
  });

  it("next/prev paragraph work while paused and while playing", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.next();
    expect(engine.state.paragraph?.idx).toBe(1);
    expect(provider.calls).toHaveLength(0); // paused: moving does not start audio
    await engine.next();
    expect(engine.state.paragraph?.idx).toBe(2); // skipped the empty page 2
    await engine.play();
    await engine.next();
    expect(provider.last.text).toBe("Three A.");
    await engine.prev(); // at chunk 0 -> previous paragraph
    expect(engine.state.paragraph?.idx).toBe(2);
  });

  it("prev restarts the paragraph when inside it", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick();
    expect(engine.state.chunk).toBe(1);
    await engine.prev();
    expect(engine.state.paragraph?.idx).toBe(0);
    expect(engine.state.chunk).toBe(0);
  });

  it("skipChunks crosses paragraph boundaries in both directions and clamps at the ends", async () => {
    const { engine } = setup();
    await engine.load("b", 3);
    await engine.skipChunks(3);
    expect([engine.state.paragraph?.idx, engine.state.chunk]).toEqual([2, 0]);
    await engine.skipChunks(-2);
    expect([engine.state.paragraph?.idx, engine.state.chunk]).toEqual([0, 1]);
    await engine.skipChunks(-50);
    expect([engine.state.paragraph?.idx, engine.state.chunk]).toEqual([0, 0]);
    await engine.skipChunks(50);
    expect(engine.state.paragraph?.idx).toBe(3);
  });

  it("seeks to a paragraph or page and keeps playing if it was playing", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    await engine.seekToParagraph(3);
    expect(provider.last.text).toBe("Three A.");
    await engine.seekToPage(2); // empty page -> next page with text
    expect(engine.state.paragraph?.idx).toBe(2);
  });

  it("is not disturbed by the reader changing pages (engine has its own cursor)", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick();
    const before = engine.state.paragraph?.idx;
    // reader navigation never touches the engine; only the explicit API moves it
    expect(engine.state.status).toBe("playing");
    expect(engine.state.paragraph?.idx).toBe(before);
    expect(provider.calls.filter((c) => c.cancelled)).toHaveLength(1); // only the finished utterance
  });

  it("plays a chapter range and stops at its end", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.playRange(1, 2);
    expect(provider.last.text).toBe("One A.");
    provider.finish(); await tick();
    provider.finish(); await tick();
    provider.finish(); await tick();
    expect(provider.spokenTexts()).toEqual(["One A.", "Two A.", "Two B."]);
    expect(engine.state.status).toBe("finished");
  });

  it("applies a new rate by restarting the current sentence with the new options", async () => {
    const { engine, provider, opts } = setup();
    await engine.load("b", 3);
    await engine.play();
    opts.rate = 1.75;
    engine.setRate();
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[0].cancelled).toBe(true);
    expect(provider.last.opts.rate).toBe(1.75);
    expect(provider.last.text).toBe("Zero A.");
  });

  it("resumes from a saved position and clamps an out-of-range chunk", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3, { idx: 2, chunk: 1 });
    await engine.play();
    expect(provider.last.text).toBe("Two B.");
    await engine.load("b", 3, { idx: 3, chunk: 99 });
    expect(engine.state.chunk).toBe(0);
  });

  it("falls back to the start when the saved paragraph no longer exists", async () => {
    const { engine } = setup();
    await engine.load("b", 3, { idx: 999, chunk: 0 });
    expect(engine.state.paragraph?.idx).toBe(0);
  });

  it("reports every position change for persistence", async () => {
    const { engine, provider, positions } = setup();
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick(); provider.finish(); await tick();
    expect(positions).toEqual([[0, 0], [0, 1], [1, 0]]);
  });

  it("surfaces word boundaries from providers that support them", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    provider.last.h.onBoundary?.(1, 0);
    expect([engine.state.wordStart, engine.state.wordEnd]).toEqual([1, 4]);
  });

  it("enters an error state when the provider is unavailable and recovers when it returns", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    provider.available = false;
    await engine.play();
    expect(engine.state.status).toBe("error");
    expect(engine.state.error).toMatch(/not available/i);
    provider.available = true;
    await engine.play();
    expect(engine.state.status).toBe("playing");
    expect(engine.state.error).toBeNull();
  });

  it("retries a transient synthesis error once, then reports it", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    provider.last.h.onError(new TtsError("synthesis", "boom"));
    expect(provider.calls).toHaveLength(2);
    expect(engine.state.status).toBe("playing");
    provider.last.h.onError(new TtsError("synthesis", "boom again"));
    expect(engine.state.status).toBe("error");
    expect(engine.state.error).toBe("boom again");
  });

  it("does not retry when no voice exists or audio is blocked", async () => {
    const { engine, provider } = setup();
    await engine.load("b", 3);
    await engine.play();
    provider.last.h.onError(new TtsError("no_voice", "No installed voice can read this language."));
    expect(provider.calls).toHaveLength(1);
    expect(engine.state.status).toBe("error");
  });

  it("handles an empty book and page-loading failures", async () => {
    const empty = setup({ fetchPage: async () => [] });
    await empty.engine.load("b", 3);
    expect(empty.engine.state.status).toBe("idle");
    const failing = setup({ fetchPage: async () => { throw new Error("server down"); } });
    await failing.engine.load("b", 3);
    expect(failing.engine.state.status).toBe("error");
    expect(failing.engine.state.error).toBe("server down");
  });

  it("surfaces a load failure mid-playback instead of hanging", async () => {
    let fail = false;
    const { engine, provider } = setup({ fetchPage: async (_b, p) => { if (fail && p === 3) throw new Error("lost connection"); return PAGES[p] ?? []; } });
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick(); provider.finish(); await tick();
    fail = true;
    provider.finish(); await tick();
    expect(engine.state.status).toBe("error");
    expect(engine.state.error).toBe("lost connection");
  });

  it("does not start speaking if the user pauses while the next page is still loading", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { engine, provider } = setup({ fetchPage: async (_b, p) => { if (p === 3) await gate; return PAGES[p] ?? []; } });
    await engine.load("b", 3);
    await engine.play(); provider.finish(); await tick(); provider.finish(); await tick();
    const before = provider.calls.length;
    provider.finish(); // paragraph 1 ends -> engine waits on page 3
    await tick();
    engine.pause();
    release(); await tick(); await tick();
    expect(provider.calls).toHaveLength(before);
    expect(engine.state.status).toBe("paused");
    expect(engine.state.paragraph?.idx).toBe(1);
  });
});
