import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { initialPlayerState } from "@/features/audio/engine";
import { player, usePlayerStore } from "@/features/audio/player";
import { PlayerBar } from "@/features/audio/PlayerBar";
import { useSettings } from "@/stores/settings";
import type { Paragraph } from "@/types/api";
import { CHAPTERS, makeBook, mockApi, renderWith } from "../helpers";

const para: Paragraph = { idx: 2, page: 2, kind: "body", text: "Cellular respiration releases energy.", narration: [[0, 37]] };
const book = makeBook({ page_count: 10 });
function setVoices(voices: { voiceURI: string; name: string; lang: string; localService: boolean }[]) {
  const synth = { getVoices: () => voices, addEventListener: vi.fn(), speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal("speechSynthesis", synth); vi.stubGlobal("SpeechSynthesisUtterance", class {});
  (window as unknown as Record<string, unknown>).speechSynthesis = synth; (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = class {};
}
const EN = [{ voiceURI: "e1", name: "Alice", lang: "en-US", localService: true }];

beforeEach(() => {
  localStorage.clear(); mockApi({ "GET /api/books/b1/chapters": CHAPTERS });
  useSettings.setState({ rate: 1, ttsProvider: "browser", voiceByLang: {}, langByBook: {} });
  usePlayerStore.setState({ ...initialPlayerState, status: "paused", bookId: "b1", paragraph: para });
  setVoices(EN);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).speechSynthesis; delete (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance; });
const bar = (page = 2, onLocate = vi.fn()) => renderWith(<PlayerBar book={book} readerPage={page} onLocate={onLocate} />);

describe("PlayerBar", () => {
  it("toggles playback and reflects the playing state", async () => {
    const toggle = vi.spyOn(player, "toggle").mockImplementation(() => undefined);
    bar();
    await userEvent.click(screen.getByRole("button", { name: "Play narration" }));
    expect(toggle).toHaveBeenCalledTimes(1);
    act(() => usePlayerStore.setState({ status: "playing" }));
    expect(screen.getByRole("button", { name: "Pause narration" })).toBeInTheDocument();
    expect(await screen.findByText("Chapter 2: Respiration")).toBeInTheDocument();
  });

  it("wires every transport control to the engine", async () => {
    const spies = { prev: vi.spyOn(player, "prev").mockResolvedValue(), next: vi.spyOn(player, "next").mockResolvedValue(), skip: vi.spyOn(player, "skipChunks").mockResolvedValue() };
    bar();
    await userEvent.click(screen.getByRole("button", { name: "Previous paragraph" }));
    await userEvent.click(screen.getByRole("button", { name: "Next paragraph" }));
    await userEvent.click(screen.getByRole("button", { name: "Back one sentence" }));
    await userEvent.click(screen.getByRole("button", { name: "Forward one sentence" }));
    expect(spies.prev).toHaveBeenCalledOnce(); expect(spies.next).toHaveBeenCalledOnce();
    expect(spies.skip.mock.calls).toEqual([[-1], [1]]);
  });

  it("disables transport when nothing can be narrated", () => {
    usePlayerStore.setState({ ...initialPlayerState });
    bar();
    expect(screen.getByRole("button", { name: "Play narration" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next paragraph" })).toBeDisabled();
    expect(screen.getByText("Nothing to narrate")).toBeInTheDocument();
  });

  it("changes speed (0.75×–2×), persists it and restarts the current sentence", async () => {
    const setRate = vi.spyOn(player, "setRate").mockImplementation(() => undefined);
    bar();
    await userEvent.click(screen.getByRole("button", { name: /Playback speed 1×/ }));
    for (const r of ["0.75×", "1×", "1.25×", "1.5×", "1.75×", "2×"]) expect(screen.getByRole("button", { name: r })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "1.5×" }));
    expect(useSettings.getState().rate).toBe(1.5);
    expect(setRate).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Playback speed 1.5×/ })).toBeInTheDocument();
  });

  it("seeks to a page only when the slider is released", () => {
    const seek = vi.spyOn(player, "seekToPage").mockResolvedValue();
    bar();
    const slider = screen.getByLabelText("Seek to page");
    fireEvent.change(slider, { target: { value: "7" } });
    expect(seek).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);
    expect(seek).toHaveBeenCalledWith(7);
  });

  it("shows engine errors with a retry that resumes playback", async () => {
    const play = vi.spyOn(player, "play").mockResolvedValue();
    act(() => usePlayerStore.setState({ status: "error", error: "No installed voice can read this language." }));
    bar();
    expect(screen.getByRole("alert")).toHaveTextContent("No installed voice can read this language.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(play).toHaveBeenCalled();
  });

  it("offers a jump back to the narration when the reader is on another page", async () => {
    const onLocate = vi.fn();
    bar(5, onLocate);
    await userEvent.click(screen.getByRole("button", { name: "Jump to narration" }));
    expect(onLocate).toHaveBeenCalledWith(2);
  });
  it("hides the jump button when the reader is already on the narrated page", () => {
    bar(2);
    expect(screen.queryByRole("button", { name: "Jump to narration" })).toBeNull();
  });

  it("warns honestly when no installed voice matches the book language", async () => {
    renderWith(<PlayerBar book={makeBook({ language: "hi", page_count: 10 })} readerPage={2} onLocate={vi.fn()} />);
    expect(await screen.findByText(/No installed Hindi voice was found/)).toBeInTheDocument();
  });
  it("does not warn when a matching voice exists", async () => {
    setVoices([...EN, { voiceURI: "h1", name: "Hindi Voice", lang: "hi-IN", localService: true }]);
    renderWith(<PlayerBar book={makeBook({ language: "hi", page_count: 10 })} readerPage={2} onLocate={vi.fn()} />);
    await screen.findByRole("button", { name: "Voice and language" });
    expect(screen.queryByText(/No installed Hindi voice/)).toBeNull();
  });

  it("lets the user override the narration language and pick a voice", async () => {
    vi.spyOn(player, "setRate").mockImplementation(() => undefined);
    setVoices([...EN, { voiceURI: "f1", name: "Amelie", lang: "fr-FR", localService: true }]);
    bar();
    await userEvent.click(screen.getByRole("button", { name: "Voice and language" }));
    await userEvent.selectOptions(screen.getByLabelText("Narration language"), "fr");
    expect(useSettings.getState().langByBook.b1).toBe("fr");
    await userEvent.selectOptions(await screen.findByLabelText("Voice"), "f1");
    expect(useSettings.getState().voiceByLang.fr).toBe("f1");
  });

  it("explains that the neural provider is missing instead of pretending", async () => {
    useSettings.setState({ ttsProvider: "server" });
    bar();
    await userEvent.click(screen.getByRole("button", { name: "Voice and language" }));
    expect(await screen.findByText(/No neural provider is configured on the server/)).toBeInTheDocument();
  });
});
