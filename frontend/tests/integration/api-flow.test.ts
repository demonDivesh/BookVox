import { ApiError, api, uploadBook } from "@/services/api";
import { LLM, PHASE, llmLog, pdfFile, readState, waitForBook, writeState } from "./env";

const phase1 = PHASE === "1" ? describe : describe.skip;
const phase2 = PHASE === "2" ? describe : describe.skip;
const reject = (p: Promise<unknown>) => p.then(() => { throw new Error("expected rejection"); }, (e: unknown) => e as ApiError);

phase1("PHASE 1 — frontend API client ↔ live backend", () => {
  let bookId = "";
  let chapters: Awaited<ReturnType<typeof api.chapters>> = [];

  it("reads server configuration (AI on, no neural TTS, OCR available)", async () => {
    const c = await api.config();
    expect(c.llm).toMatchObject({ configured: true, model: "fake-model" });
    expect(c.tts.configured).toBe(false);
    expect(c.ocr.available).toBe(true);
    expect(c.ocr.languages).toContain("eng");
    expect(c.llm.missing).toEqual([]);
  });

  it("the Settings 'Test connection' endpoint makes a real round trip to the LLM", async () => {
    const before = (await llmLog()).length;
    expect(await api.testLlm()).toMatchObject({ ok: true, provider: "openai_compatible", model: "fake-model" });
    const sent = (await llmLog()).slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ auth: "Bearer test-key", model: "fake-model", max_tokens: 16 });
  });

  it("uploads a real PDF over XHR with progress, then processes it", async () => {
    const progress: number[] = [];
    const r = await uploadBook(pdfFile("api.pdf", "Biology Primer.pdf"), (f) => progress.push(f));
    expect(r.duplicate).toBe(false);
    expect(r.book).toMatchObject({ title: "Biology Primer", page_count: 3 });
    bookId = r.book.id;
    const book = await waitForBook(bookId);
    expect(book).toMatchObject({ status: "ready", language: "en", processed_pages: 3, scanned_pages: 0 });
    expect(progress.length === 0 || progress.at(-1) === 1).toBe(true);
  });

  it("treats a second upload of the same bytes as a duplicate (no reprocessing)", async () => {
    const r = await uploadBook(pdfFile("api.pdf", "renamed.pdf"), () => {});
    expect(r.duplicate).toBe(true);
    expect(r.book.id).toBe(bookId);
    expect((await api.books()).items.filter((b) => b.id === bookId)).toHaveLength(1);
  });

  it("rejects non-PDFs and wrong extensions with structured errors", async () => {
    const bad = await reject(uploadBook(pdfFile("not-a-pdf.pdf"), () => {}));
    expect(bad).toMatchObject({ status: 422, code: "invalid_pdf" });
    const ext = await reject(uploadBook(new File(["x"], "notes.txt", { type: "text/plain" }), () => {}));
    expect(ext).toMatchObject({ status: 422, code: "invalid_extension" });
  });

  it("serves pages in reading order with sentence units, headings, no running headers/page numbers", async () => {
    const res = await api.pages(bookId, 1, 3);
    expect(res.pages.map((p) => p.number)).toEqual([1, 2, 3]);
    const p1 = res.pages[0].paragraphs;
    expect(p1[0]).toMatchObject({ kind: "heading", text: "Chapter 1: Photosynthesis" });
    expect(p1[1].text).toMatch(/^Photosynthesis converts light energy/);
    const all = res.pages.flatMap((p) => p.paragraphs.map((x) => x.text)).join(" ");
    expect(all).not.toMatch(/Running Header|API Flow Header/);
    expect(all).toContain("international community"); // hyphenation repaired
    for (const para of p1) for (const [s, e] of para.narration) expect(para.text.slice(s, e).trim().length).toBeGreaterThan(0);
    expect((await api.paragraph(bookId, p1[1].idx)).page).toBe(1);
  });

  it("detects chapters from the PDF outline", async () => {
    chapters = await api.chapters(bookId);
    expect(chapters.map((c) => c.title)).toEqual(["Chapter 1: Photosynthesis", "Chapter 2: Respiration", "Chapter 3: Genetics"]);
    expect(chapters.map((c) => c.start_page)).toEqual([1, 2, 3]);
  });

  it("searches inside the book", async () => {
    const r = await api.search(bookId, "mitochondria");
    expect(r.total).toBe(1);
    expect(r.hits[0].page).toBe(2);
    expect((await api.search(bookId, "zzzxqj")).total).toBe(0);
  });

  it("stores bookmarks, notes and highlights", async () => {
    const bm = await api.addBookmark(bookId, { page_number: 2, label: "Respiration" });
    const note = await api.addNote(bookId, { page_number: 1, paragraph_idx: 1, quote: "light", content: "Key idea" });
    await api.updateNote(bookId, note.id, "Edited idea");
    await api.addHighlight(bookId, { page_number: 1, paragraph_idx: 1, text: "chlorophyll", color: "green" });
    const doomed = await api.addBookmark(bookId, { page_number: 3 });
    await api.deleteBookmark(bookId, doomed.id);
    expect((await api.bookmarks(bookId)).map((b) => b.id)).toEqual([bm.id]);
    expect((await api.notes(bookId))[0].content).toBe("Edited idea");
    expect(await reject(api.addBookmark(bookId, { page_number: 50 }))).toMatchObject({ code: "page_out_of_range" });
  });

  it("explains in English and Hinglish with grounded, budgeted context (and caches)", async () => {
    const base = (await llmLog()).length;
    const en = await api.explain(bookId, { scope: "paragraph", paragraph_idx: 1, language: "en", mode: "simple", action: "explain" });
    const hi = await api.explain(bookId, { scope: "paragraph", paragraph_idx: 1, language: "hinglish", mode: "deep", action: "explain" });
    expect(en.text).toContain("language=english depth=SIMPLE");
    expect(hi.text).toContain("language=hinglish depth=DEEP LEARNING");
    expect([en.cached, hi.cached]).toEqual([false, false]);
    const log = (await llmLog()).slice(base);
    expect(log[0].user).toContain("Photosynthesis converts light energy"); // the actual PDF text
    expect(log[0].user).not.toContain("Mitochondria"); // not the whole book
    expect(log[0].auth).toBe("Bearer test-key");
    expect(log[0].model).toBe("fake-model");
    expect(log[1].system).toContain("Roman script");
    expect(log[0].system).not.toContain("Roman script");

    const again = await api.explain(bookId, { scope: "paragraph", paragraph_idx: 1, language: "en", mode: "simple", action: "explain" });
    expect(again.cached).toBe(true);
    expect((await llmLog()).length).toBe(base + 2); // cache hit made no LLM call

    const ch = await api.explain(bookId, { scope: "chapter", chapter_id: chapters[1].id, language: "en", mode: "detailed", action: "revision_notes" });
    expect(ch.action).toBe("revision_notes");
    const chLog = (await llmLog()).at(-1)!;
    expect(chLog.user).toContain("Cellular respiration");
    expect(chLog.user).not.toContain("Genetics studies");
  });

  it("explains a text selection and summarises chapter and book", async () => {
    const sel = await api.explain(bookId, { scope: "selection", text: "the Calvin cycle", page: 1, language: "en", mode: "detailed", action: "simplify" });
    expect(sel.scope).toBe("selection");
    expect((await llmLog()).at(-1)!.user).toContain("the Calvin cycle");
    expect((await api.summarize(bookId, { scope: "chapter", chapter_id: chapters[0].id, style: "summary", language: "hinglish", mode: "simple" })).text).toContain("language=hinglish");
    expect((await api.summarize(bookId, { scope: "book", style: "summary", language: "en", mode: "simple" })).scope).toBe("book");
  });

  it("answers chat from retrieved passages with page sources, understands 'page N', and flags off-topic questions", async () => {
    const a = await api.chat(bookId, { question: "Where does respiration happen in mitochondria?", language: "en", mode: "detailed", current_page: 1 });
    expect(a.grounded).toBe(true);
    expect(a.sources[0].page).toBe(2);
    let last = (await llmLog()).at(-1)!;
    expect(last.user).toContain("[p.2]");
    expect(last.user).not.toContain("Genetics studies");
    await api.chat(bookId, { question: "Explain page 3", language: "hinglish", mode: "simple" });
    last = (await llmLog()).at(-1)!;
    expect(last.user).toContain("Genetics studies");
    expect(last.system).toContain("Roman script");
    const off = await api.chat(bookId, { question: "Who won the 1966 football world cup?", language: "en", mode: "detailed" });
    expect(off).toMatchObject({ grounded: false, sources: [] });
    expect((await llmLog()).at(-1)!.user).toContain("no relevant excerpts were found");
    const history = await api.chatHistory(bookId);
    expect(history).toHaveLength(6);
    expect(history[1].sources?.[0].page).toBe(2);
    expect((await llmLog()).at(-1)!.history.length).toBeLessThanOrEqual(6);
  });

  it("propagates AI provider failures as typed errors without leaking the key", async () => {
    const e401 = await reject(api.chat(bookId, { question: "TRIGGER_401 what is photosynthesis", language: "en", mode: "detailed" }));
    expect(e401).toMatchObject({ status: 502, code: "llm_auth_failed" });
    const e500 = await reject(api.chat(bookId, { question: "TRIGGER_500 what is photosynthesis", language: "en", mode: "detailed" }));
    expect(e500).toMatchObject({ status: 502, code: "llm_provider_error" });
    expect(JSON.stringify([e401, e500])).not.toContain("test-key");
    expect(await api.chatHistory(bookId)).toHaveLength(6); // failed turns are not stored
  });

  it("validates API input", async () => {
    expect(await reject(api.explain(bookId, { scope: "selection", language: "en", mode: "detailed", action: "explain" }))).toMatchObject({ status: 422, code: "validation_error" });
    expect(await reject(api.explain(bookId, { scope: "page", page: 99, language: "en", mode: "detailed", action: "explain" }))).toMatchObject({ code: "page_out_of_range" });
    expect(await reject(api.book("nope"))).toMatchObject({ status: 404, code: "book_not_found" });
    expect(await reject(api.saveProgress(bookId, { current_page: 99 }))).toMatchObject({ code: "page_out_of_range" });
  });

  it("serves the original PDF for the viewer", async () => {
    const r = await fetch(api.fileUrl(bookId));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(new TextDecoder().decode((await r.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
  });

  it("applies the browser-facing CORS policy", async () => {
    const r = await fetch(`${process.env.INTEGRATION_API}/api/health`, { headers: { Origin: "http://localhost:5173" } });
    expect(r.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const evil = await fetch(`${process.env.INTEGRATION_API}/api/health`, { headers: { Origin: "http://evil.example" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("recovers scanned PDFs: needs_ocr → real Tesseract OCR → searchable text", async () => {
    const r = await uploadBook(pdfFile("scan.pdf"), () => {});
    const scanned = await waitForBook(r.book.id, ["needs_ocr"]);
    expect(scanned).toMatchObject({ scanned_pages: 3, status_detail: expect.stringMatching(/OCR/) });
    expect((await api.search(scanned.id, "chlorophyll")).total).toBe(0);
    expect(await reject(api.runOcr(scanned.id, "xyz"))).toMatchObject({ code: "ocr_lang_unavailable" });
    await api.runOcr(scanned.id, "eng");
    const done = await waitForBook(scanned.id, ["ready"], 60_000);
    expect(done.ocr_used).toBe(true);
    expect((await api.search(scanned.id, "chlorophyll")).total).toBeGreaterThan(0);
    writeState({ scannedId: scanned.id });
  });

  it("persists reading and listening progress, then records state for the restart check", async () => {
    await api.saveProgress(bookId, { current_page: 3, audio_idx: 4, audio_chunk: 1 });
    expect(await api.progress(bookId)).toMatchObject({ current_page: 3, audio_idx: 4, audio_chunk: 1, completion: 1 });
    const prev = (() => { try { return readState(); } catch { return {}; } })();
    writeState({ ...prev, bookId, chapterIds: chapters.map((c) => c.id), llmCallsBeforeRestart: (await llmLog()).length });
  });
});

phase2("PHASE 2 — after the backend was restarted", () => {
  it("still has the books, with their processed text", async () => {
    const s = readState();
    const book = await api.book(s.bookId);
    expect(book).toMatchObject({ status: "ready", page_count: 3, completion: 1 });
    expect((await api.pages(s.bookId, 2, 1)).pages[0].paragraphs.map((p) => p.text).join(" ")).toMatch(/Cellular respiration/);
    expect((await api.books()).total).toBeGreaterThanOrEqual(2);
  });
  it("restores reading and audio positions exactly", async () => {
    const s = readState();
    expect(await api.progress(s.bookId)).toMatchObject({ current_page: 3, audio_idx: 4, audio_chunk: 1 });
  });
  it("keeps bookmarks, notes, highlights and the chat history", async () => {
    const s = readState();
    expect((await api.bookmarks(s.bookId))[0].label).toBe("Respiration");
    expect((await api.notes(s.bookId))[0].content).toBe("Edited idea");
    expect((await api.highlights(s.bookId))[0].text).toBe("chlorophyll");
    const h = await api.chatHistory(s.bookId);
    expect(h).toHaveLength(6);
    expect(h[0].content).toMatch(/respiration/i);
  });
  it("keeps the explanation cache: the same request is answered without calling the LLM", async () => {
    const s = readState();
    const before = (await llmLog()).length;
    const r = await api.explain(s.bookId, { scope: "paragraph", paragraph_idx: 1, language: "hinglish", mode: "deep", action: "explain" });
    expect(r.cached).toBe(true);
    expect((await llmLog()).length).toBe(before);
  });
  it("search index (FTS) survives the restart and deleting a book removes everything", async () => {
    const s = readState();
    expect((await api.search(s.scannedId, "chlorophyll")).total).toBeGreaterThan(0);
    await api.deleteBook(s.scannedId);
    expect(await reject(api.book(s.scannedId))).toMatchObject({ status: 404 });
    expect((await fetch(`${LLM}/_requests`)).ok).toBe(true);
  });
});
