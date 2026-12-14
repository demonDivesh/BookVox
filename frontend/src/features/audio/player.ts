import { create } from "zustand";
import { API_BASE, api } from "@/services/api";
import { useSettings } from "@/stores/settings";
import type { AppConfig } from "@/types/api";
import { AudioEngine, initialPlayerState, type PlayerState } from "./engine";
import { BrowserSpeechProvider } from "./providers/browser";
import { ServerTtsProvider } from "./providers/server";
import type { TtsProvider } from "./types";

export const usePlayerStore = create<PlayerState>(() => ({ ...initialPlayerState }));

const browser = new BrowserSpeechProvider();
let server = new ServerTtsProvider(() => Promise.reject(new Error("not configured")), [], false);
let bookLang: string | null = null;

export const getBrowserProvider = () => browser;
export const getServerProvider = () => server;
export function configureServerTts(cfg: AppConfig["tts"]) {
  server = new ServerTtsProvider((text, voice) => api.synthesize(text, voice, 1), cfg.voices, cfg.configured, cfg.languages);
}
export const setBookLanguage = (lang: string | null) => { bookLang = lang; };
export const activeProvider = (): TtsProvider => (useSettings.getState().ttsProvider === "server" ? server : browser);

/** Debounced progress persistence, flushed with keepalive when the tab is hidden. */
let pending: { bookId: string; idx: number; chunk: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
function flush(keepalive = false) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!pending) return;
  const p = pending; pending = null;
  const body = JSON.stringify({ audio_idx: p.idx, audio_chunk: p.chunk });
  if (keepalive) void fetch(`${API_BASE}/api/books/${p.bookId}/progress`, { method: "PUT", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
  else void api.saveProgress(p.bookId, { audio_idx: p.idx, audio_chunk: p.chunk }).catch(() => {});
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush(true));
  window.addEventListener("pagehide", () => flush(true));
}

export const player = new AudioEngine({
  fetchPage: async (bookId, page) => (await api.page(bookId, page)).paragraphs,
  fetchParagraph: (bookId, idx) => api.paragraph(bookId, idx),
  getProvider: activeProvider,
  getOptions: () => {
    const s = useSettings.getState();
    const key = bookLang ?? "und";
    return { rate: s.rate, voiceId: s.voiceByLang[key], lang: bookLang && bookLang !== "und" ? bookLang : undefined };
  },
  onChange: (s) => {
    usePlayerStore.setState(s);
    if (s.status === "paused" || s.status === "finished") flush();
  },
  onPosition: (bookId, idx, chunk) => {
    pending = { bookId, idx, chunk };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => flush(), 1200);
  },
});
export const flushPlayerProgress = () => flush();
