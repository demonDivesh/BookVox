import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AiPanel } from "@/features/ai/AiPanel";
import { initialPlayerState } from "@/features/audio/engine";
import { usePlayerStore } from "@/features/audio/player";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { CHAPTERS, HttpError, makeBook, mockApi, renderWith } from "../helpers";

const explainOk = { text: "**From the book**\nPhotosynthesis converts light [p.1].\n\n**Additional explanation**\nThink of a solar panel.", cached: false, language: "en", mode: "detailed", action: "explain", scope: "page", condensed: false, sources: [{ page: 1 }], model: "test-model" };
const book = makeBook();
const go = vi.fn();

function routes(over: Record<string, unknown> = {}) {
  return { "GET /api/books/b1/chapters": CHAPTERS, "GET /api/books/b1/chat/history": [], "POST /api/books/b1/explain": explainOk, ...over };
}
beforeEach(() => {
  localStorage.clear(); go.mockClear();
  useSettings.setState({ explainLanguage: "en", explainMode: "detailed" });
  useReader.setState({ page: 1, rightTab: "explain", target: null, autoRun: 0, focusParagraph: null });
  usePlayerStore.setState({ ...initialPlayerState });
});
afterEach(() => vi.unstubAllGlobals());

describe("Explain tab", () => {
  it("explains the current page with the chosen language and depth", async () => {
    const api = mockApi(routes());
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(screen.getByRole("radio", { name: "Hinglish" }));
    await userEvent.click(screen.getByRole("radio", { name: "Deep" }));
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    expect(await screen.findByLabelText("AI explanation")).toBeInTheDocument();
    expect(api.find("POST", /explain$/)[0].body).toMatchObject({ scope: "page", page: 1, language: "hinglish", mode: "deep", action: "explain" });
    const article = screen.getByLabelText("AI explanation");
    expect(within(article).getByText("From the book")).toBeInTheDocument();
    expect(within(article).getByText("Additional explanation")).toBeInTheDocument();
    expect(within(article).getByText("p.1")).toBeInTheDocument();
  });

  it("explains selected text pushed from the reader and offers follow-up actions", async () => {
    const api = mockApi(routes());
    renderWith(<AiPanel book={book} go={go} />);
    act(() => useReader.getState().explain({ scope: "selection", text: "the Calvin cycle", page: 1, label: "the Calvin cycle" }));
    expect(await screen.findByLabelText("AI explanation")).toBeInTheDocument();
    expect(api.find("POST", /explain$/)[0].body).toMatchObject({ scope: "selection", text: "the Calvin cycle", action: "explain" });
    await userEvent.click(screen.getByRole("button", { name: "Examples" }));
    await userEvent.click(screen.getByRole("button", { name: "Revision notes" }));
    await waitFor(() => expect(api.find("POST", /explain$/).map((c) => (c.body as { action: string }).action)).toEqual(["explain", "examples", "revision_notes"]));
  });

  it("re-runs in the other language, marks cached results and can regenerate", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/explain": (c: { body: unknown }) => ({ ...explainOk, language: (c.body as { language: string }).language, cached: !(c.body as { refresh?: boolean }).refresh && api.find("POST", /explain$/).length > 1 }) }));
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    await screen.findByLabelText("AI explanation");
    await userEvent.click(screen.getByRole("button", { name: "In Hinglish" }));
    await waitFor(() => expect(useSettings.getState().explainLanguage).toBe("hinglish"));
    expect(await screen.findByText("Cached")).toBeInTheDocument();
    expect(api.find("POST", /explain$/)[1].body).toMatchObject({ language: "hinglish" });
    await userEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() => expect(api.find("POST", /explain$/)[2].body).toMatchObject({ refresh: true }));
  });

  it("shows setup guidance when the AI provider is not configured", async () => {
    mockApi(routes({ "POST /api/books/b1/explain": new HttpError(503, "llm_not_configured", "AI features are not configured.") }));
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    expect(await screen.findByText("AI isn’t configured yet")).toBeInTheDocument();
    expect(screen.getByText(/BOOKVOX_LLM_API_KEY=your-key/)).toBeInTheDocument();
  });

  it("shows the server's exact 'missing' message and a path to verify the connection", async () => {
    mockApi(routes({ "POST /api/books/b1/explain": new HttpError(503, "llm_not_configured", "AI features are not configured. Missing: BOOKVOX_LLM_MODEL (see README).") }));
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    expect(await screen.findByText(/Missing: BOOKVOX_LLM_MODEL/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Test connection/ })).toHaveAttribute("href", "/settings");
    expect(screen.getByText(/openrouter\.ai\/api\/v1/)).toBeInTheDocument();
  });

  it("surfaces provider errors and retries the same request", async () => {
    let fail = true;
    const api = mockApi(routes({ "POST /api/books/b1/explain": () => (fail ? new HttpError(502, "llm_auth_failed", "The AI provider rejected the API key.") : explainOk) }));
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    expect(await screen.findByText("The AI provider rejected the API key.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("AI explanation")).toBeInTheDocument();
    expect(api.find("POST", /explain$/)).toHaveLength(2);
  });

  it("summarises the current chapter and the whole book", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/summarize": { ...explainOk, action: "summary", scope: "chapter" } }));
    renderWith(<AiPanel book={book} go={go} />);
    await userEvent.click(await screen.findByRole("button", { name: "Summarize chapter" }));
    await screen.findByLabelText("AI explanation");
    await userEvent.click(screen.getByRole("button", { name: "Chapter revision notes" }));
    await userEvent.click(screen.getByRole("button", { name: "Book overview" }));
    await waitFor(() => expect(api.find("POST", /summarize$/)).toHaveLength(3));
    const [a, b, c] = api.find("POST", /summarize$/).map((x) => x.body);
    expect(a).toMatchObject({ scope: "chapter", chapter_id: 1, style: "summary" });
    expect(b).toMatchObject({ scope: "chapter", chapter_id: 1, style: "revision_notes" });
    expect(c).toMatchObject({ scope: "book" });
  });

  it("explains the narrated paragraph only when one exists", async () => {
    const api = mockApi(routes());
    renderWith(<AiPanel book={book} go={go} />);
    expect(screen.getByRole("button", { name: "Current paragraph" })).toBeDisabled();
    act(() => usePlayerStore.setState({ paragraph: { idx: 7, page: 2, kind: "body", text: "Narrated text.", narration: [[0, 14]] } }));
    await userEvent.click(screen.getByRole("button", { name: "Current paragraph" }));
    await waitFor(() => expect(api.find("POST", /explain$/)[0]?.body).toMatchObject({ scope: "paragraph", paragraph_idx: 7, page: 2 }));
  });
});

describe("Book chat", () => {
  const chatOk = { answer: "Respiration happens in the mitochondria [p.2].", sources: [{ page: 2, paragraph_idx: 2, snippet: "Mitochondria…" }], grounded: true, model: "m" };
  async function openChat() { await userEvent.click(screen.getByRole("tab", { name: /Book chat/ })); }

  it("answers a suggested question with citations that navigate to the page", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/chat": chatOk }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    await userEvent.click(await screen.findByRole("button", { name: "What are the important concepts?" }));
    expect(await screen.findByText(/Respiration happens/)).toBeInTheDocument();
    expect(api.find("POST", /chat$/)[0].body).toEqual({ question: "What are the important concepts?", language: "en", mode: "detailed", current_page: 1 });
    await userEvent.click(screen.getByRole("button", { name: "p.2" }));
    expect(go).toHaveBeenCalledWith(2, 2);
  });

  it("sends typed questions with Enter, keeps Shift+Enter for new lines, and the Hinglish chip forces Hinglish", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/chat": chatOk }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    const box = await screen.findByLabelText("Ask a question about this book");
    await userEvent.type(box, "Compare respiration and fermentation{Shift>}{Enter}{/Shift}more");
    expect(api.find("POST", /chat$/)).toHaveLength(0);
    await userEvent.type(box, "{Enter}");
    await waitFor(() => expect(api.find("POST", /chat$/)).toHaveLength(1));
    expect((api.find("POST", /chat$/)[0].body as { question: string }).question).toBe("Compare respiration and fermentation\nmore");
    await screen.findByText(/Respiration happens/);
  });

  it("uses Hinglish for the dedicated suggestion", async () => {
    const api = mockApi(routes({ "POST /api/books/b1/chat": chatOk }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    await userEvent.click(await screen.findByRole("button", { name: "Explain this topic in simple Hinglish" }));
    await waitFor(() => expect(api.find("POST", /chat$/)[0]?.body).toMatchObject({ language: "hinglish" }));
  });

  it("flags answers that the book does not cover", async () => {
    mockApi(routes({ "POST /api/books/b1/chat": { answer: "The book excerpts I found don't cover this.", sources: [], grounded: false, model: "m" } }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    await userEvent.click(await screen.findByRole("button", { name: "Give me an example" }));
    expect(await screen.findByText("Not found in the book")).toBeInTheDocument();
  });

  it("restores history, shows errors with retry, and clears after confirmation", async () => {
    let fail = true;
    const api = mockApi(routes({
      "GET /api/books/b1/chat/history": [{ id: 1, role: "user", content: "Earlier question", sources: null }, { id: 2, role: "assistant", content: "Earlier answer", sources: [{ page: 1 }] }],
      "POST /api/books/b1/chat": () => (fail ? new HttpError(504, "llm_timeout", "The AI provider timed out.") : chatOk), "DELETE /api/books/b1/chat/history": undefined,
    }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    expect(await screen.findByText("Earlier question")).toBeInTheDocument();
    expect(screen.getByText("Earlier answer")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Ask a question about this book"), "Another?{Enter}");
    expect(await screen.findByText("The AI provider timed out.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/Respiration happens/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear conversation" }));
    expect(api.find("DELETE", /history$/)).toHaveLength(0);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(api.find("DELETE", /history$/)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Earlier question")).not.toBeInTheDocument());
  });

  it("explains setup when AI is not configured", async () => {
    mockApi(routes({ "POST /api/books/b1/chat": new HttpError(503, "llm_not_configured", "AI features are not configured.") }));
    renderWith(<AiPanel book={book} go={go} />);
    await openChat();
    await userEvent.type(await screen.findByLabelText("Ask a question about this book"), "Hello there{Enter}");
    expect(await screen.findByText("AI isn’t configured yet")).toBeInTheDocument();
  });
});
