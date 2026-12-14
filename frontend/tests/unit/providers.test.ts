import { BrowserSpeechProvider } from "@/features/audio/providers/browser";
import { ServerTtsProvider } from "@/features/audio/providers/server";
import type { TtsError } from "@/features/audio/types";

class FakeUtterance {
  text: string; rate = 1; lang = ""; voice: unknown = null;
  onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void; onboundary?: (e: { name: string; charIndex: number; charLength?: number }) => void;
  constructor(text: string) { this.text = text; }
}
function installSpeech(voices: Partial<SpeechSynthesisVoice>[] = []) {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn((u: FakeUtterance) => spoken.push(u)), cancel: vi.fn(), getVoices: () => voices as SpeechSynthesisVoice[],
    addEventListener: vi.fn((_: string, cb: () => void) => setTimeout(cb, 0)),
  };
  vi.stubGlobal("speechSynthesis", synth); vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  (window as unknown as Record<string, unknown>).speechSynthesis = synth; (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = FakeUtterance;
  return { synth, spoken };
}
afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).speechSynthesis; delete (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance; });

describe("BrowserSpeechProvider", () => {
  it("reports unavailability and fails speak with a clear error", async () => {
    const p = new BrowserSpeechProvider();
    expect(p.isAvailable()).toBe(false);
    expect(await p.listVoices()).toEqual([]);
    const err = await new Promise<TtsError>((res) => p.speak("hi", { rate: 1 }, { onEnd: () => {}, onError: res }));
    expect(err.code).toBe("unavailable");
  });
  it("lists voices and speaks with the chosen voice, rate and events", async () => {
    const voice = { voiceURI: "v1", name: "Alice", lang: "en-GB", localService: true };
    const { synth, spoken } = installSpeech([voice]);
    const p = new BrowserSpeechProvider();
    expect(await p.listVoices()).toEqual([{ id: "v1", name: "Alice", lang: "en-GB", provider: "browser", local: true }]);
    const calls: string[] = []; const words: [number, number][] = [];
    p.speak("Hello world", { voiceId: "v1", rate: 1.5 }, { onStart: () => calls.push("start"), onBoundary: (i, l) => words.push([i, l]), onEnd: () => calls.push("end"), onError: () => calls.push("error") });
    const u = spoken[0];
    expect(u.rate).toBe(1.5); expect(u.voice).toBe(voice); expect(u.lang).toBe("en-GB");
    u.onstart?.(); u.onboundary?.({ name: "word", charIndex: 6, charLength: 5 }); u.onboundary?.({ name: "sentence", charIndex: 0 }); u.onend?.();
    expect(calls).toEqual(["start", "end"]); expect(words).toEqual([[6, 5]]);
    expect(synth.speak).toHaveBeenCalledTimes(1);
  });
  it("uses only the language tag when no voice is chosen and clamps the rate", () => {
    const { spoken } = installSpeech([]);
    new BrowserSpeechProvider().speak("x", { lang: "hi", rate: 9 }, { onEnd: () => {}, onError: () => {} });
    expect(spoken[0].lang).toBe("hi"); expect(spoken[0].rate).toBe(3);
  });
  it("cancelling is silent: no end/error callbacks fire afterwards", () => {
    const { synth, spoken } = installSpeech([]);
    const onEnd = vi.fn(); const onError = vi.fn();
    const cancel = new BrowserSpeechProvider().speak("x", { rate: 1 }, { onEnd, onError });
    cancel();
    spoken[0].onend?.(); spoken[0].onerror?.({ error: "interrupted" });
    expect(synth.cancel).toHaveBeenCalled(); expect(onEnd).not.toHaveBeenCalled(); expect(onError).not.toHaveBeenCalled();
  });
  it("maps browser errors to typed errors and ignores interruptions", () => {
    const { spoken } = installSpeech([]);
    const errors: string[] = [];
    const speak = () => new BrowserSpeechProvider().speak("x", { rate: 1 }, { onEnd: () => {}, onError: (e) => errors.push(e.code) });
    for (const e of ["not-allowed", "language-unavailable", "voice-unavailable", "network", "interrupted", "canceled"]) { speak(); spoken[spoken.length - 1].onerror?.({ error: e }); }
    expect(errors).toEqual(["not_allowed", "no_voice", "no_voice", "synthesis"]);
  });
});

describe("ServerTtsProvider", () => {
  class FakeAudio {
    static instances: FakeAudio[] = []; src = ""; playbackRate = 1; paused = false;
    onplay?: () => void; onended?: () => void; onerror?: () => void; playError?: Error;
    constructor() { FakeAudio.instances.push(this); }
    play() { return this.playError ? Promise.reject(this.playError) : (this.onplay?.(), Promise.resolve()); }
    pause() { this.paused = true; } removeAttribute() { this.src = ""; }
  }
  beforeEach(() => { FakeAudio.instances = []; vi.stubGlobal("Audio", FakeAudio); URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("is unavailable until configured and never guesses languages", async () => {
    expect(new ServerTtsProvider(async () => new Blob(), [], false).isAvailable()).toBe(false);
    const p = new ServerTtsProvider(async () => new Blob(), ["alloy"], true, null);
    expect(p.isAvailable()).toBe(true);
    expect((await p.listVoices())[0]).toMatchObject({ id: "alloy", lang: "und" });
  });
  it("synthesizes, plays at the requested rate and caches repeated text", async () => {
    const synth = vi.fn(async () => new Blob(["a"]));
    const p = new ServerTtsProvider(synth, ["alloy"], true);
    const onEnd = vi.fn();
    p.speak("hello", { rate: 1.5, voiceId: "alloy" }, { onEnd, onError: vi.fn() });
    await flush();
    const a = FakeAudio.instances[0];
    expect(a.src).toBe("blob:x"); expect(a.playbackRate).toBe(1.5);
    a.onended?.(); expect(onEnd).toHaveBeenCalled();
    p.speak("hello", { rate: 1, voiceId: "alloy" }, { onEnd, onError: vi.fn() }); await flush();
    expect(synth).toHaveBeenCalledTimes(1);
    p.prefetch("next", { rate: 1 }); await flush();
    expect(synth).toHaveBeenCalledTimes(2);
  });
  it("reports synthesis failures, autoplay blocks and playback errors", async () => {
    const errors: string[] = [];
    const h = { onEnd: () => {}, onError: (e: TtsError) => errors.push(e.code) };
    new ServerTtsProvider(async () => { throw new Error("provider down"); }, [], true).speak("a", { rate: 1 }, h); await flush();
    const p = new ServerTtsProvider(async () => new Blob(), [], true);
    p.speak("b", { rate: 1 }, h); await flush();
    FakeAudio.instances.at(-1)!.onerror?.();
    p.speak("c", { rate: 1 }, h); FakeAudio.instances.at(-1)!.playError = new DOMException("blocked", "NotAllowedError"); await flush();
    expect(errors).toEqual(["network", "playback", "not_allowed"]);
  });
  it("cancel stops audio and suppresses callbacks", async () => {
    const p = new ServerTtsProvider(async () => new Blob(), [], true);
    const onEnd = vi.fn(); const cancel = p.speak("x", { rate: 1 }, { onEnd, onError: vi.fn() });
    cancel(); await flush();
    FakeAudio.instances[0].onended?.();
    expect(FakeAudio.instances[0].paused).toBe(true); expect(onEnd).not.toHaveBeenCalled();
  });
});
