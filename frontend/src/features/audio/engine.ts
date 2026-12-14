import type { Paragraph } from "@/types/api";
import { TtsError, type SpeakOptions, type TtsProvider } from "./types";

export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "error" | "finished";

export interface PlayerState {
  status: PlayerStatus;
  bookId: string | null;
  paragraph: Paragraph | null;
  chunk: number;
  /** Character range of the chunk being spoken, relative to paragraph.text. */
  charStart: number;
  charEnd: number;
  /** Current word (browser voices only), relative to paragraph.text. */
  wordStart: number | null;
  wordEnd: number | null;
  rangeEnd: number | null;
  error: string | null;
}

export interface EngineDeps {
  fetchPage: (bookId: string, page: number) => Promise<Paragraph[]>;
  fetchParagraph: (bookId: string, idx: number) => Promise<Paragraph>;
  getProvider: () => TtsProvider;
  getOptions: () => SpeakOptions;
  onChange: (s: PlayerState) => void;
  onPosition?: (bookId: string, paragraphIdx: number, chunk: number) => void;
}

export const initialPlayerState: PlayerState = {
  status: "idle", bookId: null, paragraph: null, chunk: 0, charStart: 0, charEnd: 0, wordStart: null, wordEnd: null,
  rangeEnd: null, error: null,
};

const MAX_RETRIES = 1;

/**
 * Paragraph/sentence narration pipeline. Independent of what page the reader is showing:
 * it owns its own cursor and fetches pages lazily, so navigating never restarts playback.
 */
export class AudioEngine {
  private s: PlayerState = { ...initialPlayerState };
  private pageCount = 0;
  private pages = new Map<number, Paragraph[]>();
  private gen = 0;
  private cancel: (() => void) | null = null;
  private retries = 0;
  constructor(private d: EngineDeps) {}

  get state(): PlayerState { return this.s; }

  private set(patch: Partial<PlayerState>) {
    this.s = { ...this.s, ...patch };
    this.d.onChange(this.s);
  }

  // ---- loading -------------------------------------------------------------------------------
  /** Attach a book. Resumes at (paragraphIdx, chunk) when given; never auto-plays. */
  async load(bookId: string, pageCount: number, resume?: { idx: number; chunk: number }): Promise<void> {
    this.halt();
    if (this.s.bookId !== bookId) this.pages.clear();
    this.pageCount = pageCount;
    this.set({ ...initialPlayerState, bookId, status: "loading" });
    try {
      const para = resume ? await this.d.fetchParagraph(bookId, resume.idx).catch(() => null) : null;
      const first = para ?? (await this.firstParagraph(bookId));
      if (!this.isCurrent(bookId)) return;
      if (!first) return this.set({ status: "idle", paragraph: null });
      const maxChunk = Math.max(first.narration.length - 1, 0);
      this.focus(first, para && resume ? Math.min(resume.chunk, maxChunk) : 0);
      this.set({ status: "paused" });
    } catch (e) {
      this.fail(e);
    }
  }

  private isCurrent(bookId: string) { return this.s.bookId === bookId; }

  private async pageParas(bookId: string, page: number): Promise<Paragraph[]> {
    let p = this.pages.get(page);
    if (!p) { p = await this.d.fetchPage(bookId, page); this.pages.set(page, p); }
    return p;
  }

  private async firstParagraph(bookId: string): Promise<Paragraph | null> {
    for (let pg = 1; pg <= this.pageCount; pg++) {
      const ps = await this.pageParas(bookId, pg);
      if (ps.length) return ps[0];
    }
    return null;
  }

  private async neighbor(from: Paragraph, dir: 1 | -1): Promise<Paragraph | null> {
    const bookId = this.s.bookId!;
    let page = from.page;
    let list = await this.pageParas(bookId, page);
    let i = list.findIndex((p) => p.idx === from.idx) + dir;
    for (;;) {
      if (i >= 0 && i < list.length) return list[i];
      page += dir;
      if (page < 1 || page > this.pageCount) return null;
      list = await this.pageParas(bookId, page);
      i = dir === 1 ? 0 : list.length - 1;
    }
  }

  private focus(p: Paragraph, chunk: number) {
    const [a, b] = p.narration[chunk] ?? [0, p.text.length];
    this.set({ paragraph: p, chunk, charStart: a, charEnd: b, wordStart: null, wordEnd: null });
    if (this.s.bookId) this.d.onPosition?.(this.s.bookId, p.idx, chunk);
  }

  // ---- transport -----------------------------------------------------------------------------
  async play(): Promise<void> {
    if (!this.s.bookId) return;
    if (this.s.status === "playing") return;
    if (this.s.status === "finished" || !this.s.paragraph) {
      const first = await this.firstParagraph(this.s.bookId);
      if (!first) return;
      this.focus(first, 0);
    }
    this.retries = 0;
    this.set({ status: "playing", error: null, rangeEnd: this.s.status === "finished" ? null : this.s.rangeEnd });
    this.speakCurrent();
  }

  pause(): void {
    if (this.s.status !== "playing") return;
    this.halt();
    this.set({ status: "paused", wordStart: null, wordEnd: null });
  }

  toggle(): Promise<void> | void { return this.s.status === "playing" ? this.pause() : this.play(); }

  stop(): void {
    this.halt();
    this.set({ status: this.s.paragraph ? "paused" : "idle", rangeEnd: null });
  }

  async next(): Promise<void> { await this.moveParagraph(1); }
  async prev(): Promise<void> {
    // Like a media player: if well into the paragraph, restart it first.
    if (this.s.chunk > 0) return this.jump(this.s.paragraph!, 0);
    await this.moveParagraph(-1);
  }

  /** Skip whole sentences (positive = forward) crossing paragraph boundaries. */
  async skipChunks(n: number): Promise<void> {
    if (!this.s.paragraph) return;
    let p = this.s.paragraph;
    let c = this.s.chunk + n;
    while (c >= p.narration.length || c < 0) {
      if (c >= p.narration.length) {
        const nx = await this.neighbor(p, 1);
        if (!nx) { c = p.narration.length - 1; break; }
        c -= p.narration.length; p = nx;
      } else {
        const pv = await this.neighbor(p, -1);
        if (!pv) { c = 0; break; }
        p = pv; c += p.narration.length;
      }
    }
    await this.jump(p, Math.max(c, 0));
  }

  async seekToParagraph(idx: number, chunk = 0): Promise<void> {
    if (!this.s.bookId) return;
    const p = await this.d.fetchParagraph(this.s.bookId, idx);
    await this.jump(p, chunk);
  }

  async seekToPage(page: number): Promise<void> {
    if (!this.s.bookId) return;
    for (let pg = Math.max(page, 1); pg <= this.pageCount; pg++) {
      const ps = await this.pageParas(this.s.bookId, pg);
      if (ps.length) return this.jump(ps[0], 0);
    }
  }

  /** Play only paragraphs [startIdx, endIdx] (chapter playback). */
  async playRange(startIdx: number, endIdx: number): Promise<void> {
    if (!this.s.bookId) return;
    const p = await this.d.fetchParagraph(this.s.bookId, startIdx);
    this.halt();
    this.focus(p, 0);
    this.set({ rangeEnd: endIdx });
    await this.play();
  }

  setRate(): void { // rate/voice are read from getOptions() at speak time
    if (this.s.status === "playing") { this.halt(); this.speakCurrent(); }
  }

  private async moveParagraph(dir: 1 | -1) {
    if (!this.s.paragraph) return;
    const nb = await this.neighbor(this.s.paragraph, dir);
    if (nb) await this.jump(nb, 0);
  }

  private async jump(p: Paragraph, chunk: number) {
    const wasPlaying = this.s.status === "playing";
    this.halt();
    this.retries = 0;
    this.focus(p, chunk);
    if (wasPlaying) { this.set({ status: "playing", error: null }); this.speakCurrent(); }
    else this.set({ status: "paused", error: null });
  }

  // ---- speaking ------------------------------------------------------------------------------
  private halt() {
    this.gen++;
    this.cancel?.();
    this.cancel = null;
  }

  private speakCurrent() {
    const para = this.s.paragraph;
    if (!para) return;
    const provider = this.d.getProvider();
    if (!provider.isAvailable()) {
      return this.fail(new TtsError("unavailable", "Speech is not available with the selected voice provider."));
    }
    const token = ++this.gen;
    const [a, b] = para.narration[this.s.chunk] ?? [0, para.text.length];
    const text = para.text.slice(a, b);
    if (!text.trim()) return void this.advance(token);
    const opts = this.d.getOptions();
    this.cancel?.();
    this.cancel = provider.speak(text, opts, {
      onBoundary: (i, len) => {
        if (token !== this.gen) return;
        this.set({ wordStart: a + i, wordEnd: a + i + (len || this.wordLen(text, i)) });
      },
      onEnd: () => token === this.gen && void this.advance(token),
      onError: (e) => {
        if (token !== this.gen) return;
        if (e.code !== "unavailable" && e.code !== "no_voice" && e.code !== "not_allowed" && this.retries < MAX_RETRIES) {
          this.retries++;
          return this.speakCurrent();
        }
        this.fail(e);
      },
    });
    this.prefetchNext(provider, opts);
  }

  private wordLen(text: string, i: number) {
    const m = /^\S+/.exec(text.slice(i));
    return m ? m[0].length : 1;
  }

  private prefetchNext(provider: TtsProvider, opts: SpeakOptions) {
    const p = this.s.paragraph;
    if (!p || !provider.prefetch) return;
    const nextChunk = p.narration[this.s.chunk + 1];
    if (nextChunk) return provider.prefetch(p.text.slice(nextChunk[0], nextChunk[1]), opts);
    const list = this.pages.get(p.page);
    const nx = list?.[list.findIndex((x) => x.idx === p.idx) + 1];
    if (nx?.narration[0]) provider.prefetch(nx.text.slice(nx.narration[0][0], nx.narration[0][1]), opts);
  }

  private async advance(token: number) {
    const p = this.s.paragraph;
    if (!p || token !== this.gen) return;
    this.retries = 0;
    if (this.s.chunk + 1 < p.narration.length) {
      this.focus(p, this.s.chunk + 1);
      return this.speakCurrent();
    }
    try {
      const nb = await this.neighbor(p, 1);
      if (token !== this.gen) return; // user moved while we were loading
      if (!nb || (this.s.rangeEnd !== null && nb.idx > this.s.rangeEnd)) {
        this.halt();
        return this.set({ status: "finished", wordStart: null, wordEnd: null });
      }
      this.focus(nb, 0);
      this.speakCurrent();
    } catch (e) {
      this.fail(e);
    }
  }

  private fail(e: unknown) {
    this.halt();
    const msg = e instanceof Error ? e.message : "Playback failed.";
    this.set({ status: "error", error: msg, wordStart: null, wordEnd: null });
  }

  dispose(): void { this.halt(); }
}
