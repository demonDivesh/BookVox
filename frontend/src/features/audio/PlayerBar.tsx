import { AlertTriangle, Gauge, Loader2, LocateFixed, Mic2, Pause, Play, RotateCcw, SkipBack, SkipForward, StepBack, StepForward } from "lucide-react";
import { useState } from "react";
import { Equalizer, IconButton, Popover, Segmented } from "@/components/ui";
import { useChapters } from "@/hooks/queries";
import { useVoices } from "@/hooks/useVoices";
import { useSettings } from "@/stores/settings";
import type { Book } from "@/types/api";
import { chapterForParagraph } from "@/utils/chapters";
import { cn } from "@/utils/cn";
import { languageName } from "@/utils/format";
import { player, setBookLanguage, usePlayerStore } from "./player";
import { voicesForLanguage } from "./types";
import { pickDefaultVoice } from "./voices";

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const LANGS = ["en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "ja", "ko", "zh"];

export function PlayerBar({ book, readerPage, onLocate }: { book: Book; readerPage: number; onLocate: (page: number) => void }) {
  const status = usePlayerStore((s) => s.status);
  const paragraph = usePlayerStore((s) => s.paragraph);
  const error = usePlayerStore((s) => s.error);
  const { rate, ttsProvider, voiceByLang, langByBook, set, setVoice } = useSettings();
  const { data: chapters = [] } = useChapters(book.id);
  const { voices, available } = useVoices();
  const [scrub, setScrub] = useState<number | null>(null);

  const lang = langByBook[book.id] ?? book.language ?? "und";
  const matching = voicesForLanguage(voices, lang);
  const voiceId = voiceByLang[lang];
  const narrPage = paragraph?.page ?? readerPage;
  const chapter = paragraph ? chapterForParagraph(chapters, paragraph.idx) : undefined;
  const playing = status === "playing";
  const noVoiceForLang = available && !!voices.length && lang !== "und" && matching.length === 0 && ttsProvider === "browser";

  const changeLang = (l: string) => {
    set({ langByBook: { ...langByBook, [book.id]: l === "auto" ? (book.language ?? "und") : l } });
    const next = l === "auto" ? (book.language ?? "und") : l;
    setBookLanguage(next);
    const pick = pickDefaultVoice(voices, next);
    if (pick && !useSettings.getState().voiceByLang[next]) setVoice(next, pick.id);
    player.setRate();
  };
  const changeRate = (r: number) => { set({ rate: r }); player.setRate(); };
  const commitScrub = () => { if (scrub !== null) { void player.seekToPage(scrub); setScrub(null); } };

  const label = status === "playing" ? "Pause narration" : status === "finished" ? "Play again" : "Play narration";
  const MainIcon = status === "loading" ? Loader2 : status === "error" ? RotateCcw : status === "finished" ? RotateCcw : playing ? Pause : Play;
  const statusText = status === "error" ? error : status === "finished" ? "Finished" : status === "loading" ? "Preparing…" : status === "idle" ? "Nothing to narrate" : playing ? (chapter?.title ?? "Narrating") : "Paused";

  return (
    <footer aria-label="Audiobook player" className="glass relative z-20 border-t border-line pb-[env(safe-area-inset-bottom)]">
      {status === "error" && error && <div role="alert" className="animate-fade-in flex items-center gap-2 bg-red-500/10 px-4 py-1.5 text-xs text-red-500"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /><span className="flex-1">{error}</span><button className="font-semibold underline" onClick={() => void player.play()}>Retry</button></div>}
      {noVoiceForLang && status !== "error" && <div role="status" className="flex items-center gap-2 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />No installed {languageName(lang)} voice was found in this browser, so narration may sound wrong. Install a voice in your system settings or pick another language.</div>}
      <div className="mx-auto flex max-w-[110rem] items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-5">
        <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex md:basis-1/4">
          <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", playing ? "gradient-bg text-white" : "bg-surface-2 text-muted")}><Equalizer active={playing} /></div>
          <div className="min-w-0"><p className={cn("truncate text-sm font-medium", status === "error" && "text-red-500")}>{statusText}</p><p className="truncate text-xs text-muted">{book.title} · page {narrPage}</p></div>
        </div>

        <div className="flex flex-1 flex-col items-center gap-1.5 md:basis-1/2">
          <div className="flex items-center gap-1 sm:gap-2">
            <IconButton label="Previous paragraph" disabled={!paragraph} onClick={() => void player.prev()}><SkipBack className="h-[18px] w-[18px]" /></IconButton>
            <IconButton label="Back one sentence" disabled={!paragraph} onClick={() => void player.skipChunks(-1)}><StepBack className="h-[18px] w-[18px]" /></IconButton>
            <button aria-label={label} disabled={status === "idle"} onClick={() => void player.toggle()} className="gradient-bg flex h-12 w-12 items-center justify-center rounded-full text-white shadow-[0_8px_24px_-6px_var(--accent)] transition-all duration-200 hover:scale-105 active:scale-90 disabled:opacity-40">
              <MainIcon className={cn("h-5 w-5", status === "loading" && "animate-spin", MainIcon === Play && "translate-x-0.5")} fill={MainIcon === Play || MainIcon === Pause ? "currentColor" : "none"} />
            </button>
            <IconButton label="Forward one sentence" disabled={!paragraph} onClick={() => void player.skipChunks(1)}><StepForward className="h-[18px] w-[18px]" /></IconButton>
            <IconButton label="Next paragraph" disabled={!paragraph} onClick={() => void player.next()}><SkipForward className="h-[18px] w-[18px]" /></IconButton>
          </div>
          <div className="hidden w-full max-w-xl items-center gap-3 sm:flex">
            <span className="w-14 text-right text-[11px] text-muted tabular-nums">p.{scrub ?? narrPage}</span>
            <input type="range" aria-label="Seek to page" min={1} max={Math.max(book.page_count, 1)} value={scrub ?? narrPage} disabled={status === "idle"}
              onChange={(e) => setScrub(Number(e.target.value))} onPointerUp={commitScrub} onKeyUp={commitScrub} onBlur={commitScrub}
              style={{ background: `linear-gradient(90deg, var(--accent) ${(((scrub ?? narrPage) - 1) / Math.max(book.page_count - 1, 1)) * 100}%, var(--line) 0)` }}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md" />
            <span className="w-14 text-[11px] text-muted tabular-nums">{book.page_count}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-0.5 sm:gap-1 md:basis-1/4">
          {narrPage !== readerPage && paragraph && <IconButton label="Jump to narration" onClick={() => onLocate(narrPage)} className="animate-scale-in text-accent"><LocateFixed className="h-[18px] w-[18px]" /></IconButton>}
          <Popover label="Playback speed" trigger={({ toggle, open }) => <button aria-label={`Playback speed ${rate}×`} aria-expanded={open} onClick={toggle} className="flex h-10 min-w-[3.25rem] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold text-muted transition hover:bg-surface-2 hover:text-fg"><Gauge className="h-4 w-4" />{rate}×</button>}>
            <p className="mb-3 text-xs font-semibold">Playback speed</p>
            <div className="grid grid-cols-3 gap-2">{RATES.map((r) => <button key={r} aria-pressed={rate === r} onClick={() => changeRate(r)} className={cn("rounded-lg border py-2 text-sm font-medium transition", rate === r ? "border-accent bg-accent-soft text-accent" : "border-line hover:border-accent/50")}>{r}×</button>)}</div>
          </Popover>
          <Popover label="Voice settings" trigger={({ toggle, open }) => <IconButton label="Voice and language" aria-expanded={open} onClick={toggle}><Mic2 className="h-[18px] w-[18px]" /></IconButton>}>
            <div className="space-y-3">
              <Segmented size="sm" label="Voice provider" value={ttsProvider} onChange={(v) => { set({ ttsProvider: v }); player.setRate(); }} options={[{ value: "browser", label: "Browser" }, { value: "server", label: "Neural" }]} />
              <label className="block text-xs font-medium">Narration language
                <select value={langByBook[book.id] ?? "auto"} onChange={(e) => changeLang(e.target.value)} className="mt-1.5 h-9 w-full rounded-lg border border-line bg-surface-2 px-2 text-sm">
                  <option value="auto">Auto ({languageName(book.language)})</option>
                  {LANGS.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium">Voice
                <select value={voiceId ?? ""} onChange={(e) => { setVoice(lang, e.target.value); player.setRate(); }} disabled={!available} className="mt-1.5 h-9 w-full rounded-lg border border-line bg-surface-2 px-2 text-sm">
                  <option value="">Automatic</option>
                  {(matching.length ? matching : voices).map((v) => <option key={v.id} value={v.id}>{v.name} ({v.lang})</option>)}
                </select>
              </label>
              {!available ? <p className="text-[11px] text-amber-500">{ttsProvider === "server" ? "No neural provider is configured on the server." : "Speech synthesis isn’t available in this browser."}</p>
                : noVoiceForLang ? <p className="text-[11px] text-amber-500">No {languageName(lang)} voice is installed; showing all voices.</p>
                : <p className="text-[11px] text-muted">{ttsProvider === "browser" ? "Browser voices come from your operating system." : "Neural voices are synthesized by your server’s provider."}</p>}
            </div>
          </Popover>
        </div>
      </div>
    </footer>
  );
}
