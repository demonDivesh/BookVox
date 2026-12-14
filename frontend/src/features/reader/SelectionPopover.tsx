import { Copy, Headphones, Highlighter, Send, Sparkles, StickyNote, X } from "lucide-react";
import { useState } from "react";
import type { SelectionInfo } from "@/hooks/useTextSelection";
import { cn } from "@/utils/cn";

export type HighlightColor = "yellow" | "green" | "blue" | "pink";
const COLORS: Record<HighlightColor, string> = { yellow: "bg-yellow-300", green: "bg-green-400", blue: "bg-blue-400", pink: "bg-pink-400" };

interface Props {
  selection: SelectionInfo;
  onExplain: () => void; onHighlight: (c: HighlightColor) => void; onNote: (content: string) => void;
  onCopy: () => void; onListen?: () => void; onClose: () => void;
}

export function SelectionPopover({ selection, onExplain, onHighlight, onNote, onCopy, onListen, onClose }: Props) {
  const [mode, setMode] = useState<"menu" | "note" | "colors">("menu");
  const [note, setNote] = useState("");
  const { rect } = selection;
  const width = mode === "note" ? 288 : 300;
  const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, 8), window.innerWidth - width - 8);
  const above = rect.top > 120;
  const top = above ? rect.top - 8 : rect.bottom + 8;
  const btn = "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-fg transition hover:bg-accent-soft hover:text-accent";

  return (
    <div role="toolbar" aria-label="Selection actions" onMouseDown={(e) => e.preventDefault()} style={{ position: "fixed", top, left, width, transform: above ? "translateY(-100%)" : undefined }}
      className="animate-scale-in glass z-[70] rounded-xl border border-line p-1 shadow-2xl">
      {mode === "menu" && (
        <div className="flex items-center">
          <button className={cn(btn, "text-accent")} onClick={onExplain}><Sparkles className="h-4 w-4" />Explain</button>
          <button className={btn} onClick={() => setMode("colors")} aria-label="Highlight"><Highlighter className="h-4 w-4" /></button>
          <button className={btn} onClick={() => setMode("note")} aria-label="Add note"><StickyNote className="h-4 w-4" /></button>
          {onListen && <button className={btn} onClick={onListen} aria-label="Listen from here"><Headphones className="h-4 w-4" /></button>}
          <button className={btn} onClick={onCopy} aria-label="Copy"><Copy className="h-4 w-4" /></button>
          <button className={cn(btn, "ml-auto text-muted")} onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
      )}
      {mode === "colors" && (
        <div className="flex items-center gap-2 p-1.5">
          <span className="px-1 text-xs text-muted">Highlight</span>
          {(Object.keys(COLORS) as HighlightColor[]).map((c) => <button key={c} aria-label={`${c} highlight`} onClick={() => onHighlight(c)} className={cn("h-6 w-6 rounded-full ring-2 ring-transparent transition hover:scale-110 hover:ring-fg/30", COLORS[c])} />)}
          <button className={cn(btn, "ml-auto h-7")} onClick={() => setMode("menu")}>Back</button>
        </div>
      )}
      {mode === "note" && (
        <form className="flex items-end gap-2 p-1.5" onSubmit={(e) => { e.preventDefault(); if (note.trim()) onNote(note.trim()); }}>
          <textarea autoFocus aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a note…" rows={2} className="min-h-[3.2rem] flex-1 resize-none rounded-lg border border-line bg-surface-2 p-2 text-xs focus:border-accent focus:outline-none" />
          <button type="submit" aria-label="Save note" disabled={!note.trim()} className="gradient-bg flex h-8 w-8 items-center justify-center rounded-lg text-white disabled:opacity-40"><Send className="h-3.5 w-3.5" /></button>
        </form>
      )}
    </div>
  );
}
