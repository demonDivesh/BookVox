import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ExplainLanguage, ExplainMode } from "@/types/api";

export type Theme = "dark" | "light";
export interface SettingsState {
  theme: Theme; ttsProvider: "browser" | "server"; voiceByLang: Record<string, string>; langByBook: Record<string, string>; rate: number;
  followAudio: boolean; explainLanguage: ExplainLanguage; explainMode: ExplainMode; textSize: number;
  readingView: "text" | "pdf"; zoom: number;
  set: (patch: Partial<Omit<SettingsState, "set" | "setVoice">>) => void;
  setVoice: (lang: string, voiceId: string) => void;
}

const prefersDark = () => typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia("(prefers-color-scheme: dark)").matches;

export const useSettings = create<SettingsState>()(persist((set) => ({
  theme: prefersDark() ? "dark" : "light", ttsProvider: "browser", voiceByLang: {}, langByBook: {}, rate: 1, followAudio: true,
  explainLanguage: "en", explainMode: "detailed", textSize: 19, readingView: "text", zoom: 1.2,
  set: (patch) => set(patch),
  setVoice: (lang, voiceId) => set((s) => ({ voiceByLang: { ...s.voiceByLang, [lang]: voiceId } })),
}), { name: "bookvox-settings", partialize: ({ set: _s, setVoice: _v, ...rest }) => rest }));
