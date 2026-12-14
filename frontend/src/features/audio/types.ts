export type TtsErrorCode = "unavailable" | "no_voice" | "network" | "synthesis" | "playback" | "not_allowed";

export class TtsError extends Error {
  constructor(public code: TtsErrorCode, message: string) {
    super(message);
    this.name = "TtsError";
  }
}

export interface VoiceInfo { id: string; name: string; lang: string; provider: string; local?: boolean }
export interface SpeakOptions { voiceId?: string; lang?: string; rate: number }
export interface SpeakHandlers {
  onStart?: () => void;
  /** Word boundary inside the spoken text (browser voices only; neural providers cannot report it). */
  onBoundary?: (charIndex: number, length: number) => void;
  onEnd: () => void;
  onError: (e: TtsError) => void;
}

export interface TtsProvider {
  readonly id: "browser" | "server";
  readonly label: string;
  /** True only when this provider can really produce audio right now. */
  isAvailable(): boolean;
  listVoices(): Promise<VoiceInfo[]>;
  /** Start speaking `text`. Returns a function that cancels this utterance silently. */
  speak(text: string, opts: SpeakOptions, handlers: SpeakHandlers): () => void;
  prefetch?(text: string, opts: SpeakOptions): void;
}

/** Voices whose language tag matches `lang` ("en", "en-US", "hi-IN"). Never invents support. */
export function voicesForLanguage(voices: VoiceInfo[], lang: string | null | undefined): VoiceInfo[] {
  if (!lang || lang === "und") return voices;
  const base = lang.toLowerCase().split("-")[0];
  return voices.filter((v) => v.lang.toLowerCase().replace("_", "-").split("-")[0] === base);
}
