import { ApiError, api, request, uploadBook } from "@/services/api";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("api client", () => {
  it("parses structured backend errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(422, { error: { code: "invalid_pdf", message: "The file is not a valid PDF.", details: { x: 1 } } }));
    const err = await request("/api/x").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: "invalid_pdf", message: "The file is not a valid PDF.", details: { x: 1 } });
  });
  it("falls back gracefully for non-JSON error bodies", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502, statusText: "Bad Gateway" }));
    await expect(request("/api/x")).rejects.toMatchObject({ status: 502, code: "http_error", message: "Bad Gateway" });
  });
  it("reports an unreachable server clearly", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(request("/api/x")).rejects.toMatchObject({ status: 0, code: "network_error", message: expect.stringMatching(/backend/i) });
  });
  it("handles 204 responses and sends JSON bodies", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    await expect(request("/api/x", { method: "DELETE" })).resolves.toBeUndefined();
    await api.saveProgress("b1", { current_page: 3 });
    const [url, init] = spy.mock.calls[1];
    expect(url).toBe("/api/books/b1/progress");
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(JSON.stringify({ current_page: 3 }));
  });
  it("builds list queries without empty params and encodes search terms", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => json(200, {}));
    await api.books({ q: "a b", sort: "title", status: "" });
    await api.search("b1", "c++ & more", 30);
    expect(spy.mock.calls[0][0]).toBe("/api/books?q=a+b&sort=title");
    expect(spy.mock.calls[1][0]).toBe("/api/books/b1/search?q=c%2B%2B%20%26%20more&offset=30");
  });
  it("page() returns an empty page when the server has none", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(200, { book_id: "b", page_count: 1, start: 1, limit: 1, pages: [] }));
    expect(await api.page("b", 4)).toEqual({ number: 4, paragraphs: [] });
  });
  it("synthesize surfaces provider errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(503, { error: { code: "tts_not_configured", message: "No TTS" } }));
    await expect(api.synthesize("hi", undefined)).rejects.toMatchObject({ code: "tts_not_configured" });
  });
});

describe("uploadBook", () => {
  class FakeXhr {
    static last: FakeXhr; upload: { onprogress?: (e: ProgressEvent) => void } = {}; status = 0; responseText = "";
    onload?: () => void; onerror?: () => void; onabort?: () => void; sent?: FormData;
    open = vi.fn(); abort = vi.fn(() => this.onabort?.());
    send(f: FormData) { this.sent = f; FakeXhr.last = this; }
  }
  beforeEach(() => { vi.stubGlobal("XMLHttpRequest", FakeXhr); });
  afterEach(() => vi.unstubAllGlobals());
  const file = new File(["%PDF-1.4"], "b.pdf", { type: "application/pdf" });

  it("reports real progress and resolves with the book", async () => {
    const progress: number[] = [];
    const p = uploadBook(file, (f) => progress.push(f));
    const x = FakeXhr.last;
    x.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 } as ProgressEvent);
    x.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 } as ProgressEvent);
    x.status = 202; x.responseText = JSON.stringify({ book: { id: "b1" }, duplicate: false }); x.onload?.();
    await expect(p).resolves.toEqual({ book: { id: "b1" }, duplicate: false });
    expect(progress).toEqual([0.25, 1]);
    expect((x.sent!.get("file") as File).name).toBe("b.pdf");
  });
  it("maps backend errors, network failures and aborts", async () => {
    let p = uploadBook(file, () => {});
    FakeXhr.last.status = 422; FakeXhr.last.responseText = JSON.stringify({ error: { code: "invalid_pdf", message: "Not a PDF" } }); FakeXhr.last.onload?.();
    await expect(p).rejects.toMatchObject({ status: 422, code: "invalid_pdf", message: "Not a PDF" });
    p = uploadBook(file, () => {}); FakeXhr.last.onerror?.();
    await expect(p).rejects.toMatchObject({ code: "network_error" });
    const ctl = new AbortController(); p = uploadBook(file, () => {}, ctl.signal); ctl.abort();
    await expect(p).rejects.toMatchObject({ code: "aborted" });
    p = uploadBook(file, () => {}); FakeXhr.last.status = 500; FakeXhr.last.responseText = "oops"; FakeXhr.last.onload?.();
    await expect(p).rejects.toMatchObject({ status: 500, code: "http_error" });
  });
});
