import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Dashboard from "@/pages/Dashboard";
import Library from "@/pages/Library";
import Settings from "@/pages/Settings";
import Upload, { validateFile } from "@/pages/Upload";
import { useSettings } from "@/stores/settings";
import { useToasts } from "@/stores/toasts";
import { Toaster } from "@/components/ui";
import { HttpError, config, makeBook, mockApi, renderWith } from "../helpers";

beforeEach(() => { useToasts.setState({ toasts: [] }); localStorage.clear(); });
afterEach(() => vi.unstubAllGlobals());

describe("validateFile", () => {
  const f = (name: string, type: string, size = 100) => new File([new Uint8Array(size)], name, { type });
  it("accepts PDFs and explains every rejection", () => {
    expect(validateFile(f("a.pdf", "application/pdf"), 10)).toBeNull();
    expect(validateFile(f("a.PDF", ""), 10)).toBeNull();
    expect(validateFile(f("a.txt", "text/plain"), 10)).toMatch(/only \.pdf/i);
    expect(validateFile(f("a.pdf", "image/png"), 10)).toMatch(/not a pdf/i);
    expect(validateFile(f("a.pdf", "application/pdf", 0), 10)).toMatch(/empty/i);
    expect(validateFile(f("a.pdf", "application/pdf", 2 * 1024 * 1024), 1)).toMatch(/too large.*1 MB/i);
  });
});

describe("Library", () => {
  const books = [makeBook(), makeBook({ id: "b2", title: "Scanned Atlas", status: "needs_ocr", status_detail: "Scanned", page_count: 9 }), makeBook({ id: "b3", title: "Big Book", status: "processing", processed_pages: 5, page_count: 10 })];

  it("lists books with status, progress and OCR action", async () => {
    mockApi({ "GET /api/books": { items: books, total: 3, page: 1, page_size: 100 }, "GET /api/config": config() });
    renderWith(<Library />);
    expect(await screen.findByRole("link", { name: "Biology Primer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scanned Atlas" })).toBeInTheDocument();
    expect(within(screen.getAllByRole("article")[1]).getByText("Needs OCR")).toBeInTheDocument(); // badge on the card (the filter chip shares the label)
    expect(screen.getByText(/Extracting text… 5\/10/)).toBeInTheDocument();
    expect(screen.getByText("3 books")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run OCR" })).toBeInTheDocument();
  });

  it("searches, sorts and filters through the API", async () => {
    const api = mockApi({ "GET /api/books": { items: [], total: 0, page: 1, page_size: 100 } });
    renderWith(<Library />);
    await screen.findByText("No books yet");
    await userEvent.type(screen.getByLabelText("Search books"), "bio");
    await waitFor(() => expect(api.calls.some((c) => c.query.get("q") === "bio")).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Sort books"), "title");
    await userEvent.click(screen.getByRole("button", { name: "Ready" }));
    await waitFor(() => expect(api.calls.some((c) => c.query.get("sort") === "title" && c.query.get("status") === "ready")).toBe(true));
    expect(await screen.findByText("No books match")).toBeInTheDocument();
  });

  it("deletes only after confirmation", async () => {
    const api = mockApi({ "GET /api/books": { items: [makeBook()], total: 1, page: 1, page_size: 100 }, "DELETE /api/books/:id": undefined });
    renderWith(<><Library /><Toaster /></>);
    await userEvent.click(await screen.findByRole("button", { name: "Delete Biology Primer" }));
    expect(api.find("DELETE", /books/)).toHaveLength(0);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/permanently removed/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.find("DELETE", /\/api\/books\/b1$/)).toHaveLength(1));
    expect(await screen.findByText(/Deleted “Biology Primer”/)).toBeInTheDocument();
  });

  it("shows a retryable error when the server fails", async () => {
    let fail = true;
    mockApi({ "GET /api/books": () => (fail ? new HttpError(500, "internal_error", "Something went wrong on the server.") : { items: [], total: 0, page: 1, page_size: 100 }) });
    renderWith(<Library />);
    expect(await screen.findByText("Something went wrong on the server.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No books yet")).toBeInTheDocument();
  });

  it("OCR dialog starts OCR with the chosen language, or explains when Tesseract is missing", async () => {
    const api = mockApi({ "GET /api/books": { items: [books[1]], total: 1, page: 1, page_size: 100 }, "GET /api/config": config(), "POST /api/books/:id/ocr": makeBook({ id: "b2", status: "queued" }) });
    renderWith(<Library />);
    await userEvent.click(await screen.findByRole("button", { name: "Run OCR" }));
    await userEvent.selectOptions(await screen.findByLabelText(/Document language/), "hin");
    await userEvent.click(screen.getByRole("button", { name: "Start OCR" }));
    await waitFor(() => expect(api.find("POST", /ocr$/)[0]?.body).toEqual({ lang: "hin" }));
  });
  it("tells the user when OCR is unavailable", async () => {
    mockApi({ "GET /api/books": { items: [books[1]], total: 1, page: 1, page_size: 100 }, "GET /api/config": config({ ocr: { available: false, languages: [] } }) });
    renderWith(<Library />);
    await userEvent.click(await screen.findByRole("button", { name: "Run OCR" }));
    expect(await screen.findByText(/Tesseract OCR is not installed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start OCR" })).toBeDisabled();
  });
});

describe("Dashboard", () => {
  it("shows an empty state and AI-not-configured notice", async () => {
    mockApi({ "GET /api/books": { items: [], total: 0, page: 1, page_size: 100 }, "GET /api/config": config({ llm: { configured: false, provider: "none", model: null } }) });
    renderWith(<Dashboard />);
    expect(await screen.findByText("Your library is empty")).toBeInTheDocument();
    expect(await screen.findByText(/AI explanations are not configured/)).toBeInTheDocument();
  });
  it("offers to resume the book in progress with real statistics", async () => {
    mockApi({ "GET /api/books": { items: [makeBook({ completion: 0.5, current_page: 2, last_opened_at: new Date().toISOString() })], total: 1, page: 1, page_size: 100 }, "GET /api/config": config() });
    renderWith(<Dashboard />);
    expect(await screen.findByText("Continue where you left off")).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Resume/ })).toHaveAttribute("href", "/read/b1");
    expect(screen.getByRole("img", { name: "50% complete" })).toBeInTheDocument();
  });
});

describe("Upload page", () => {
  it("rejects invalid files client-side without calling the server", async () => {
    const api = mockApi({ "GET /api/config": config() });
    renderWith(<Upload />);
    const input = await screen.findByTestId("file-input");
    fireEvent.change(input, { target: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] } });
    expect(await screen.findByText("Only .pdf files are supported.")).toBeInTheDocument();
    expect(api.find("POST", /upload/)).toHaveLength(0);
  });
  it("uploads via drag and drop, shows real processing progress and links to the book", async () => {
    let status = "processing";
    mockApi({ "GET /api/config": config(), "GET /api/books/:id": () => makeBook({ status: status as "ready", processed_pages: status === "ready" ? 3 : 1 }) });
    const xhr = { open: vi.fn(), send: vi.fn(), upload: {} as { onprogress?: (e: unknown) => void }, status: 202, responseText: JSON.stringify({ book: makeBook({ status: "queued" }), duplicate: false }), onload: undefined as (() => void) | undefined, abort: vi.fn() };
    vi.stubGlobal("XMLHttpRequest", function () { return xhr; });
    renderWith(<Upload />);
    const zone = screen.getByRole("button", { name: /Choose PDF files/ });
    fireEvent.drop(zone, { dataTransfer: { files: [new File(["%PDF-1.4"], "primer.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("primer.pdf")).toBeInTheDocument();
    act(() => xhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 }));
    expect(await screen.findByText(/Uploading 50%/)).toBeInTheDocument();
    act(() => xhr.onload?.());
    expect(await screen.findByText(/Extracting text — page 1 of 3/)).toBeInTheDocument();
    status = "ready";
    expect(await screen.findByRole("button", { name: "Open book" }, { timeout: 4000 })).toBeInTheDocument();
  });
});

describe("Settings", () => {
  it("changes theme and defaults, persisting them", async () => {
    mockApi({ "GET /api/config": config({ tts: { provider: "none", configured: false, voices: [], languages: null } }) });
    renderWith(<Settings />);
    await userEvent.click(screen.getByRole("radio", { name: "Light" }));
    await userEvent.click(screen.getByRole("radio", { name: "Hinglish" }));
    await userEvent.click(screen.getByRole("radio", { name: "Deep" }));
    const s = useSettings.getState();
    expect([s.theme, s.explainLanguage, s.explainMode]).toEqual(["light", "hinglish", "deep"]);
    expect(JSON.parse(localStorage.getItem("bookvox-settings")!).state.explainLanguage).toBe("hinglish");
  });
  it("is honest about unconfigured AI and neural TTS, and refuses to enable the neural provider", async () => {
    mockApi({ "GET /api/config": config({ llm: { configured: false, provider: "none", model: null } }) });
    renderWith(<><Settings /><Toaster /></>);
    expect(await screen.findByText("Not configured")).toBeInTheDocument();
    expect(screen.getByText(/Not configured \(browser voices in use\)/)).toBeInTheDocument();
    expect(screen.getByText(/BOOKVOX_LLM_API_KEY/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Neural (off)" }));
    expect(useSettings.getState().ttsProvider).toBe("browser");
    expect(await screen.findByText(/No neural TTS provider is configured/)).toBeInTheDocument();
  });

  it("lists exactly which AI settings are still missing", async () => {
    mockApi({ "GET /api/config": config({ llm: { configured: false, provider: "none", model: null, missing: ["BOOKVOX_LLM_MODEL"] } }) });
    renderWith(<Settings />);
    expect(await screen.findByTestId("llm-missing")).toHaveTextContent("Still missing: BOOKVOX_LLM_MODEL");
  });

  it("tests the AI connection: success, provider error with the provider's message, and network failure", async () => {
    let next: unknown = { ok: true, provider: "openai_compatible", model: "openai/gpt-4o-mini", reply: "OK" };
    const api = mockApi({ "GET /api/config": config(), "POST /api/llm/test": () => next });
    renderWith(<Settings />);
    await userEvent.click(await screen.findByRole("button", { name: "Test connection" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Working — openai/gpt-4o-mini replied.");
    expect(api.find("POST", /llm\/test$/)).toHaveLength(1);

    next = { ok: false, provider: "openai_compatible", model: "x/y", code: "llm_bad_request", message: "The AI provider rejected the request: x/y is not a valid model ID (is BOOKVOX_LLM_MODEL a valid model id?)", details: { provider_message: "x/y is not a valid model ID" } };
    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("rejected the request");
    expect(alert).toHaveTextContent("Provider said: x/y is not a valid model ID");
    expect(screen.queryByRole("status")).toBeNull();

    next = new HttpError(500, "internal_error", "Something went wrong on the server.");
    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on the server.");
  });
});

