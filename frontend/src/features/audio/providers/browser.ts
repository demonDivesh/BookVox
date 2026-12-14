import { TtsError, type SpeakHandlers, type SpeakOptions, type TtsProvider, type VoiceInfo } from "../types";

// Chrome can garbage-collect an utterance before `end` fires, which silently stops narration.
const live = new Set<SpeechSynthesisUtterance>();

/** Zero-cost provider using the browser's Web Speech API. These are the OS/browser voices — not neural voices. */
export class BrowserSpeechProvider implements TtsProvider {
  readonly id = "browser" as const;
  readonly label = "Browser voices (Web Speech)";

  isAvailable(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  }

  private rawVoices(): SpeechSynthesisVoice[] {
    return this.isAvailable() ? window.speechSynthesis.getVoices() : [];
  }

  async listVoices(): Promise<VoiceInfo[]> {
    if (!this.isAvailable()) return [];
    const synth = window.speechSynthesis;
    if (synth.getVoices().length === 0) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 1500);
        synth.addEventListener("voiceschanged", () => { clearTimeout(t); resolve(); }, { once: true });
      });
    }
    return this.rawVoices().map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, provider: "browser", local: v.localService }));
  }

  speak(text: string, opts: SpeakOptions, h: SpeakHandlers): () => void {
    if (!this.isAvailable()) {
      queueMicrotask(() => h.onError(new TtsError("unavailable", "This browser does not support speech synthesis.")));
      return () => {};
    }
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = Math.min(Math.max(opts.rate, 0.5), 3);
    const voice = opts.voiceId ? this.rawVoices().find((v) => v.voiceURI === opts.voiceId) : undefined;
    if (voice) { u.voice = voice; u.lang = voice.lang; } else if (opts.lang) { u.lang = opts.lang; }
    let cancelled = false;
    u.onstart = () => h.onStart?.();
    u.onboundary = (e) => { if (!cancelled && e.name !== "sentence") h.onBoundary?.(e.charIndex, e.charLength ?? 0); };
    u.onend = () => { live.delete(u); if (!cancelled) h.onEnd(); };
    u.onerror = (e) => {
      live.delete(u);
      if (cancelled || e.error === "interrupted" || e.error === "canceled") return;
      if (e.error === "not-allowed") h.onError(new TtsError("not_allowed", "The browser blocked audio. Press play again to allow it."));
      else if (e.error === "language-unavailable" || e.error === "voice-unavailable")
        h.onError(new TtsError("no_voice", "No installed voice can read this language."));
      else h.onError(new TtsError("synthesis", `Speech failed (${e.error}).`));
    };
    live.add(u);
    synth.speak(u);
    return () => { cancelled = true; live.delete(u); synth.cancel(); };
  }
}
