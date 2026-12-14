import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { initialPlayerState } from "@/features/audio/engine";
import { player, usePlayerStore } from "@/features/audio/player";
import { TextView } from "@/features/reader/TextView";
import Reader from "@/pages/Reader";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { CHAPTERS, HttpError, PAGES, makeBook, mockApi, pagesRoute, renderWith, config } from "../helpers";

vi.mock("@/features/reader/pdf", () => ({ pdfjs: { TextLayer: class { render() { return Promise.resolve(); } } }, loadPdf: vi.fn(() => new Promise(() => {})), releasePdf: vi.fn() }));

const progress = { current_page: 1, max_page: 1, completion: 0.33, audio_idx: 0, audio_chunk: 0 };
function routes(over: Record<string, unknown> = {}) {
  return {
    "GET /api/config": config(), "GET /api/books/b1": makeBook(), "GET /api/books/b1/progress": progress, "PUT /api/books/b1/progress": progress,
    "GET /api/books/b1/pages": pagesRoute, "GET /api/books/b1/chapters": CHAPTERS, "GET /api/books/b1/bookmarks": [], "GET /api/books/b1/notes": [],
    "GET /api/books/b1/highlights": [], "GET /api/books/b1/chat/history": [], "GET /api/books/b1/paragraphs/:idx": (c: { path: string }) => Object.values(PAGES).flatMap((p) => p.paragraphs).find((p) => p.idx === Number(c.path.split("/").pop())),
    "POST /api/books/b1/bookmarks": { id: 1, page_number: 1, paragraph_idx: null, label: "Page 1", created_at: "2026-01-01T00:00:00Z" }, ...over,
  };
}
beforeEach(() => {
  localStorage.clear();
  useSettings.setState({ readingView: "text", followAudio: true, textSize: 19 });
  useReader.setState({ page: 1, leftOpen: true, rightOpen: true, leftTab: "chapters", rightTab: "explain", target: null, autoRun: 0, focusParagraph: null });
  usePlayerStore.setState({ ...initialPlayerState });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("TextView", () => {
  it("renders paragraphs and headings, highlights the narrated sentence and saved highlights", async () => {
    mockApi(routes({ "GET /api/books/b1/highlights": [{ id: 5, page_number: 1, paragraph_idx: 1, text: "chlorophyll", color: "green", created_at: "x" }] }));
    renderWith(<TextView bookId="b1" page={1} pageCount={3} />);
    expect(await screen.findByRole("heading", { name: "Chapter 1: Photosynthesis" })).toBeInTheDocument();
    const text = "Photosynthesis converts light energy into chemical energy. Plants absorb sunlight using chlorophyll.";
    act(() => usePlayerStore.setState({ status: "playing", paragraph: PAGES[1].paragraphs[1], charStart: 0, charEnd: 58, wordStart: 0, wordEnd: 14 }));
    await waitFor(() => expect(document.querySelector(".sent-active")).not.toBeNull());
    expect(document.querySelector(".word-active")?.textContent).toBe("Photosynthesis");
    expect(document.querySelector(".sent-active")?.textContent).toContain("Photosynthesis");
    const mark = document.querySelector("mark.hl-green");
    expect(mark?.textContent).toBe("chlorophyll");
    expect(document.querySelector("[data-idx='1']")?.textContent).toContain(text.slice(0, 20));
  });

  it("only the narrated paragraph is marked active", async () => {
    mockApi(routes());
    renderWith(<TextView bookId="b1" page={1} pageCount={3} />);
    await screen.findByRole("heading", { name: /Chapter 1/ });
    act(() => usePlayerStore.setState({ status: "playing", paragraph: PAGES[1].paragraphs[1], charStart: 0, charEnd: 20 }));
    await waitFor(() => expect(document.querySelectorAll(".sent-active")).toHaveLength(1));
    expect(document.querySelector("[data-idx='0'] .sent-active")).toBeNull();
  });

  it("starts narration from a paragraph and routes explain requests to the AI panel", async () => {
    mockApi(routes());
    const seek = vi.spyOn(player, "seekToParagraph").mockResolvedValue();
    vi.spyOn(player, "play").mockResolvedValue();
    renderWith(<TextView bookId="b1" page={1} pageCount={3} />);
    await screen.findByRole("heading", { name: /Chapter 1/ });
    const p = document.querySelector<HTMLElement>("[data-idx='1']")!;
    await userEvent.click(within(p).getByRole("button", { name: "Listen from here" }));
    expect(seek).toHaveBeenCalledWith(1);
    await userEvent.click(within(p).getByRole("button", { name: "Explain this paragraph" }));
    expect(useReader.getState().target).toMatchObject({ scope: "paragraph", paragraph_idx: 1, page: 1 });
    expect(useReader.getState().autoRun).toBe(1);
  });

  it("saves a paragraph note through a dialog (no browser prompt) and bookmarks a paragraph", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/notes": { id: 1, page_number: 1, paragraph_idx: 1, quote: "q", content: "Remember", created_at: "x", updated_at: "x" } }));
    renderWith(<TextView bookId="b1" page={1} pageCount={3} />);
    await screen.findByRole("heading", { name: /Chapter 1/ });
    const p = document.querySelector<HTMLElement>("[data-idx='1']")!;
    await userEvent.click(within(p).getByRole("button", { name: "Add note" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByRole("button", { name: "Save note" })).toBeDisabled();
    await userEvent.type(within(dlg).getByLabelText("Note"), "Remember");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(api.find("POST", /notes$/)[0].body).toMatchObject({ page_number: 1, paragraph_idx: 1, content: "Remember" }));
    await userEvent.click(within(p).getByRole("button", { name: "Bookmark this paragraph" }));
    await waitFor(() => expect(api.find("POST", /bookmarks$/)[0].body).toMatchObject({ page_number: 1, paragraph_idx: 1 }));
  });

  it("shows a helpful message for pages without text and a retry on errors", async () => {
    let fail = true;
    mockApi(routes({ "GET /api/books/b1/pages": () => (fail ? new HttpError(500, "internal_error", "Server broke") : pagesRoute({ query: new URLSearchParams("start=3") } as never)) }));
    renderWith(<TextView bookId="b1" page={3} pageCount={3} />);
    expect(await screen.findByText("Server broke")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No text on this page/)).toBeInTheDocument();
  });

  it("selecting text offers Explain, which sends the selection to the AI panel", async () => {
    mockApi(routes());
    renderWith(<TextView bookId="b1" page={1} pageCount={3} />);
    const body = await screen.findByText(/Plants absorb sunlight/);
    const node = body.firstChild!;
    const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 20);
    const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(range);
    fireEvent.mouseUp(body);
    const toolbar = await screen.findByRole("toolbar", { name: "Selection actions" });
    await userEvent.click(within(toolbar).getByRole("button", { name: "Explain" }));
    expect(useReader.getState().target).toMatchObject({ scope: "selection", page: 1 });
    expect(useReader.getState().target?.text?.length).toBeGreaterThan(5);
    await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());
  });
});

describe("Reader workspace", () => {
  const renderReader = (path = "/read/b1") => renderWith(<Routes><Route path="/read/:bookId" element={<Reader />} /></Routes>, { route: path });

  it("opens at the saved page with chapters, text, AI panel and player", async () => {
    mockApi(routes({ "GET /api/books/b1/progress": { ...progress, current_page: 2 } }));
    renderReader();
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Biology Primer" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Chapter 2: Respiration\s+p\.2$/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("tab", { name: /Explain/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("contentinfo", { name: "Audiobook player" })).toBeInTheDocument();
    expect(screen.getByLabelText("Page number")).toHaveValue("2");
  });

  it("navigates with buttons, page input and arrow keys, and persists the reading page", async () => {
    const api = mockApi(routes());
    renderReader();
    await screen.findByText(/Photosynthesis converts/);
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(await screen.findByText(/Photosynthesis converts/)).toBeInTheDocument();
    const input = screen.getByLabelText("Page number");
    await userEvent.clear(input); await userEvent.type(input, "3{Enter}");
    expect(await screen.findByText(/No text on this page/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    await userEvent.clear(input); await userEvent.type(input, "99{Enter}");
    expect(screen.getByLabelText("Page number")).toHaveValue("3"); // clamped to the last page
    await waitFor(() => expect(api.find("PUT", /progress$/).some((c) => (c.body as { current_page?: number }).current_page === 3)).toBe(true), { timeout: 3000 });
  });

  it("honours ?page= links from notes and bookmarks", async () => {
    mockApi(routes());
    renderReader("/read/b1?page=2");
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
  });

  it("restores the audio position: the engine loads the saved paragraph", async () => {
    const api = mockApi(routes({ "GET /api/books/b1/progress": { ...progress, current_page: 2, audio_idx: 2, audio_chunk: 1 } }));
    renderReader();
    await waitFor(() => expect(api.find("GET", /paragraphs\/2$/)).toHaveLength(1));
    await waitFor(() => expect(usePlayerStore.getState().paragraph?.idx).toBe(2));
    expect(usePlayerStore.getState().chunk).toBe(1);
    expect(usePlayerStore.getState().status).toBe("paused");
  });

  it("toggles a bookmark for the current page", async () => {
    const api = mockApi(routes());
    renderReader();
    await userEvent.click(await screen.findByRole("button", { name: "Bookmark this page" }));
    await waitFor(() => expect(api.find("POST", /bookmarks$/)[0].body).toMatchObject({ page_number: 1, label: "Page 1" }));
  });
  it("removes an existing page bookmark", async () => {
    const api = mockApi(routes({ "GET /api/books/b1/bookmarks": [{ id: 9, page_number: 1, paragraph_idx: null, label: "Page 1", created_at: "x" }], "DELETE /api/books/b1/bookmarks/9": undefined }));
    renderReader();
    await userEvent.click(await screen.findByRole("button", { name: "Remove bookmark from this page" }));
    await waitFor(() => expect(api.find("DELETE", /bookmarks\/9$/)).toHaveLength(1));
  });

  it("searches inside the book and jumps to the result", async () => {
    mockApi(routes({ "GET /api/books/b1/search": { query: "mitochondria", total: 1, limit: 30, offset: 0, hits: [{ paragraph_idx: 2, page: 2, snippet: "Mitochondria are the main site." }] } }));
    renderReader();
    await userEvent.click(await screen.findByRole("button", { name: "Search in book" }));
    await userEvent.type(await screen.findByLabelText("Search in this book"), "mitochondria");
    await userEvent.click(await screen.findByRole("button", { name: /Mitochondria are the main site/ }));
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
    expect(useReader.getState().page).toBe(2);
  });

  it("plays a chapter from the contents list", async () => {
    mockApi(routes());
    const playRange = vi.spyOn(player, "playRange").mockResolvedValue();
    renderReader();
    await userEvent.click(await screen.findByRole("button", { name: "Listen to Chapter 2: Respiration" }));
    expect(playRange).toHaveBeenCalledWith(2, 2);
  });

  it("follows narration onto the page being read aloud", async () => {
    mockApi(routes());
    renderReader();
    await screen.findByText(/Photosynthesis converts/);
    await waitFor(() => expect(usePlayerStore.getState().paragraph).not.toBeNull()); // reader finished initialising
    act(() => usePlayerStore.setState({ status: "playing", paragraph: PAGES[2].paragraphs[0], charStart: 0, charEnd: 10 }));
    await waitFor(() => expect(useReader.getState().page).toBe(2));
    // the narrated paragraph is split into highlight spans, so assert on the paragraph element itself
    await waitFor(() => expect(document.querySelector("[data-idx='2']")?.textContent).toContain("Cellular respiration releases"));
    expect(document.querySelector("[data-idx='2'] .sent-active")?.textContent).toBe("Cellular r");
  });

  it("does not hijack the page when follow-narration is off", async () => {
    useSettings.setState({ followAudio: false });
    mockApi(routes());
    renderReader();
    await screen.findByText(/Photosynthesis converts/);
    await waitFor(() => expect(usePlayerStore.getState().paragraph).not.toBeNull());
    act(() => usePlayerStore.setState({ status: "playing", paragraph: PAGES[2].paragraphs[0], charStart: 0, charEnd: 10 }));
    await screen.findByRole("button", { name: "Jump to narration" });
    expect(useReader.getState().page).toBe(1);
  });

  it("Space toggles playback unless typing in a field", async () => {
    mockApi(routes());
    const toggle = vi.spyOn(player, "toggle").mockImplementation(() => undefined);
    renderReader();
    await screen.findByText(/Photosynthesis converts/);
    fireEvent.keyDown(document.body, { key: " " });
    expect(toggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByLabelText("Page number"), { key: " " });
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("switches to the PDF view and does not crash when rendering is pending", async () => {
    mockApi(routes());
    renderReader();
    await screen.findByText(/Photosynthesis converts/);
    await userEvent.click(screen.getByRole("radio", { name: "PDF" }));
    expect(useSettings.getState().readingView).toBe("pdf");
    expect(document.querySelector("canvas")).not.toBeNull();
    expect(screen.queryByText(/Photosynthesis converts/)).toBeNull();
  });

  it("shows processing progress, OCR guidance and failures for books that are not ready", async () => {
    mockApi(routes({ "GET /api/books/b1": makeBook({ status: "processing", processed_pages: 1 }) }));
    const a = renderReader();
    expect(await screen.findByText(/Extracting text… page 1 of 3/)).toBeInTheDocument();
    a.unmount();
    mockApi(routes({ "GET /api/books/b1": makeBook({ status: "needs_ocr", status_detail: "This PDF looks scanned." }) }));
    const b = renderReader();
    expect(await screen.findByText("This PDF looks scanned.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run OCR" })).toBeInTheDocument();
    b.unmount();
    mockApi(routes({ "GET /api/books/b1": makeBook({ status: "failed", status_detail: "No text could be extracted." }) }));
    renderReader();
    expect(await screen.findByText("No text could be extracted.")).toBeInTheDocument();
  });

  it("shows a clear error when the book does not exist", async () => {
    mockApi(routes({ "GET /api/books/b1": new HttpError(404, "book_not_found", "Book not found.") }));
    renderReader();
    expect(await screen.findByText("Book not found.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to library" })).toBeInTheDocument();
  });
});
