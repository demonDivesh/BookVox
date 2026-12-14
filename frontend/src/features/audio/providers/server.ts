import { TtsError, type SpeakHandlers, type SpeakOptions, type TtsProvider, type VoiceInfo } from "../types";

type Synth = (text: string, voice: string | undefined) => Promise<Blob>;
const MAX_CACHE = 12;

/** Neural/cloud voices via the backend `/api/tts/synthesize` proxy (keys never reach the browser). */
export class ServerTtsProvider implements TtsProvider {
  readonly id = "server" as const;
  readonly label = "Neural voices (server)";
  private cache = new Map<string, Promise<string>>();

  constructor(private synth: Synth, private voiceIds: string[], private configured: boolean,
              private languages: string[] | null = null) {}

  isAvailable(): boolean { return this.configured && typeof Audio !== "undefined"; }

  async listVoices(): Promise<VoiceInfo[]> {
    // Languages are only attached when the operator declared them; otherwise we do not guess.
    return this.voiceIds.map((id) => ({ id, name: id, lang: this.languages?.[0] ?? "und", provider: "server" }));
  }

  private url(text: string, voice: string | undefined): Promise<string> {
    const key = `${voice ?? ""}\u0000${text}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.synth(text, voice).then((b) => URL.createObjectURL(b));
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
      if (this.cache.size > MAX_CACHE) {
        const oldest = this.cache.keys().next().value as string;
        this.cache.get(oldest)?.then((u) => URL.revokeObjectURL(u)).catch(() => {});
        this.cache.delete(oldest);
      }
    }
    return p;
  }

  prefetch(text: string, opts: SpeakOptions): void { void this.url(text, opts.voiceId).catch(() => {}); }

  speak(text: string, opts: SpeakOptions, h: SpeakHandlers): () => void {
    let cancelled = false;
    const audio = new Audio();
    this.url(text, opts.voiceId).then((src) => {
      if (cancelled) return;
      audio.src = src;
      audio.playbackRate = opts.rate;
      audio.onplay = () => h.onStart?.();
      audio.onended = () => !cancelled && h.onEnd();
      audio.onerror = () => !cancelled && h.onError(new TtsError("playback", "The audio could not be played."));
      audio.play().catch((e: unknown) => {
        if (cancelled) return;
        const blocked = e instanceof DOMException && e.name === "NotAllowedError";
        h.onError(new TtsError(blocked ? "not_allowed" : "playback",
          blocked ? "The browser blocked audio. Press play again to allow it." : "The audio could not be played."));
      });
    }).catch((e: unknown) => {
      if (!cancelled) h.onError(new TtsError("network", e instanceof Error ? e.message : "Voice provider failed."));
    });
    return () => { cancelled = true; audio.pause(); audio.removeAttribute("src"); };
  }
}
