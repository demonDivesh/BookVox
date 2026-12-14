import { voicesForLanguage, type VoiceInfo } from "./types";

/** Best default voice for a language: prefers on-device voices and exact regional matches. Returns undefined if none exist. */
export function pickDefaultVoice(voices: VoiceInfo[], lang: string | null | undefined): VoiceInfo | undefined {
  const matches = voicesForLanguage(voices, lang);
  if (!lang || lang === "und" || matches.length === 0) return lang && lang !== "und" ? undefined : voices[0];
  const exact = matches.filter((v) => v.lang.toLowerCase().replace("_", "-") === lang.toLowerCase());
  const pool = exact.length ? exact : matches;
  return pool.find((v) => v.local) ?? pool[0];
}

export const SAMPLE_TEXT: Record<string, string> = {
  en: "Hello! This is a preview of how this voice sounds.",
  hi: "नमस्ते! यह इस आवाज़ का एक छोटा सा नमूना है।",
  es: "¡Hola! Esta es una muestra de cómo suena esta voz.",
  fr: "Bonjour ! Voici un aperçu de cette voix.",
  de: "Hallo! Dies ist eine Hörprobe dieser Stimme.",
};
export const sampleFor = (lang: string | null | undefined) => SAMPLE_TEXT[(lang ?? "en").split("-")[0]] ?? SAMPLE_TEXT.en;
