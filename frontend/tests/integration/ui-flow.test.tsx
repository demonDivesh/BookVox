import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui";
import { usePlayerStore } from "@/features/audio/player";
import Library from "@/pages/Library";
import Reader from "@/pages/Reader";
import Upload from "@/pages/Upload";
import { api } from "@/services/api";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { PHASE, pdfFile } from "./env";

// pdf.js needs a real browser canvas; everything else below talks to the real backend.
vi.mock("@/features/reader/pdf", () => ({ pdfjs: { TextLayer: class { render() { return Promise.resolve(); } } }, loadPdf: vi.fn(() => new Promise(() => {})), releasePdf: vi.fn() }));

const suite = PHASE === "1" ? describe : describe.skip;
const mount = (ui: React.ReactElement, route = "/") => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}>{ui}<Toaster /></MemoryRouter></QueryClientProvider>);
};
const reader = (id: string) => mount(<Routes><Route path="/read/:bookId" element={<Reader />} /></Routes>, `/read/${id}`);

suite("React pages ↔ live backend", () => {
  let bookId = "";
  beforeAll(() => {
    localStorage.clear();
    useSettings.setState({ readingView: "text", followAudio: true, explainLanguage: "en", explainMode: "detailed" });
  });
  beforeEach(() => { useReader.setState({ page: 1, leftOpen: true, rightOpen: true, leftTab: "chapters", rightTab: "explain", target: null, autoRun: 0, focusParagraph: null }); });

  it("uploads a PDF from the Upload page and shows real processing until it is ready", async () => {
    mount(<Upload />);
    fireEvent.change(await screen.findByTestId("file-input"), { target: { files: [pdfFile("ui.pdf", "Ecology Notes.pdf")] } });
    expect(await screen.findByText("Ecology Notes.pdf")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Open book" }, { timeout: 30_000 })).toBeInTheDocument();
    bookId = (await api.books({ q: "Ecology" })).items[0].id;
    expect(bookId).toBeTruthy();
  });

  it("rejects a broken PDF with the server's message", async () => {
    mount(<Upload />);
    fireEvent.change(await screen.findByTestId("file-input"), { target: { files: [pdfFile("not-a-pdf.pdf")] } });
    expect(await screen.findByText("The file is not a valid PDF.", {}, { timeout: 10_000 })).toBeInTheDocument();
  });

  it("lists the book in the Library with its real metadata", async () => {
    mount(<Library />);
    const link = await screen.findByRole("link", { name: "Ecology Notes" });
    expect(link).toHaveAttribute("href", `/read/${bookId}`);
    expect(screen.getAllByText("3 pages").length).toBeGreaterThan(0);
  });

  it("reads: opens page 1, turns pages, and jumps to a chapter from the contents", async () => {
    reader(bookId);
    expect(await screen.findByText(/Photosynthesis converts light energy/, {}, { timeout: 10_000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /^Chapter 3: Genetics\s+p\.3$/ }));
    expect(await screen.findByText(/Genetics studies heredity/)).toBeInTheDocument();
    await waitFor(async () => expect((await api.progress(bookId)).current_page).toBe(3), { timeout: 5000 });
  });

  it("restores the saved page when the book is reopened", async () => {
    reader(bookId);
    expect(await screen.findByText(/Genetics studies heredity/, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByLabelText("Page number")).toHaveValue("3");
    await waitFor(() => expect(usePlayerStore.getState().paragraph).not.toBeNull());
  });

  it("explains the current page in Hinglish via the real AI endpoint", async () => {
    reader(bookId);
    await screen.findByText(/Genetics studies heredity/, {}, { timeout: 10_000 });
    await userEvent.click(screen.getByRole("radio", { name: "Hinglish" }));
    await userEvent.click(screen.getByRole("radio", { name: "Deep" }));
    await userEvent.click(screen.getByRole("button", { name: "This page" }));
    const article = await screen.findByLabelText("AI explanation", {}, { timeout: 15_000 });
    expect(article).toHaveTextContent("language=hinglish depth=DEEP LEARNING");
    expect(within(article).getByText("From the book")).toBeInTheDocument();
    expect(within(article).getByText("Additional explanation")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "In English" }));
    await waitFor(() => expect(screen.getByLabelText("AI explanation")).toHaveTextContent("language=english"), { timeout: 15_000 });
  });

  it("chats with the book: grounded answer with a page source that navigates, then a provider error with retry", async () => {
    reader(bookId);
    await screen.findByText(/Genetics studies heredity/, {}, { timeout: 10_000 });
    await userEvent.click(screen.getByRole("tab", { name: /Book chat/ }));
    const box = await screen.findByLabelText("Ask a question about this book");
    await userEvent.type(box, "How do mitochondria release energy?{Enter}");
    expect(await screen.findByText(/Fake-LLM reply/, {}, { timeout: 15_000 })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "p.2" }));
    expect(await screen.findByText(/Cellular respiration releases/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Ask a question about this book"), "TRIGGER_500 what is genetics?{Enter}");
    expect(await screen.findByText(/The AI provider returned an error \(HTTP 500\)/, {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("bookmarks a page and shows it in the Saved tab", async () => {
    reader(bookId);
    await screen.findByText(/Genetics studies heredity|Cellular respiration/, {}, { timeout: 10_000 });
    await userEvent.click(screen.getByRole("button", { name: "Bookmark this page" }));
    await waitFor(async () => expect((await api.bookmarks(bookId)).length).toBe(1));
    await userEvent.click(screen.getByRole("tab", { name: /Saved/ }));
    expect(await screen.findByRole("button", { name: /Page \d/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove bookmark from this page" })).toBeInTheDocument();
  });

  it("deletes the book from the Library after confirmation", async () => {
    mount(<Library />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete Ecology Notes" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await api.books({ q: "Ecology" })).total).toBe(0), { timeout: 5000 });
  });
});
