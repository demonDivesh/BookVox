import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, FileSearch, Headphones, Sparkles, StickyNote } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ErrorState, IconButton, Skeleton } from "@/components/ui";
import { player, usePlayerStore } from "@/features/audio/player";
import { errorMessage, keys, useAnnotationMutations, useHighlights, usePage } from "@/hooks/queries";
import { api } from "@/services/api";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { toast } from "@/stores/toasts";
import type { Highlight, Paragraph } from "@/types/api";
import { cn } from "@/utils/cn";
import { buildSegments, type Range } from "@/utils/segments";
import { NoteDialog } from "./NoteDialog";
import { SelectionLayer } from "./SelectionLayer";

interface ParaProps { p: Paragraph; highlights: Highlight[]; flash: boolean; textSize: number; onNote: (p: Paragraph) => void; onBookmark: (p: Paragraph) => void }

const ParagraphView = memo(function ParagraphView({ p, highlights, flash, textSize, onNote, onBookmark }: ParaProps) {
  // Only the paragraph being narrated re-renders on sentence/word changes.
  const key = usePlayerStore((s) => (s.paragraph?.idx === p.idx ? `${s.charStart}|${s.charEnd}|${s.wordStart ?? ""}|${s.wordEnd ?? ""}|${s.status}` : ""));
  const explain = useReader((s) => s.explain);
  const ref = useRef<HTMLDivElement>(null);
  const active = key !== "";
  const st = active ? usePlayerStore.getState() : null;

  useEffect(() => {
    if (active && st?.status === "playing" && useSettings.getState().followAudio) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, st?.charStart]);
  useEffect(() => { if (flash) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [flash]);

  const segments = useMemo(() => {
    const ranges: Range[] = [];
    for (const h of highlights) { const i = p.text.indexOf(h.text); if (i >= 0) ranges.push({ start: i, end: i + h.text.length, kind: `hl-${h.color}`, id: h.id }); }
    if (st && st.status !== "idle") {
      ranges.push({ start: st.charStart, end: st.charEnd, kind: "sent" });
      if (st.wordStart !== null && st.wordEnd !== null) ranges.push({ start: st.wordStart, end: st.wordEnd, kind: "word" });
    }
    return buildSegments(p.text, ranges);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.text, highlights, key]);

  const body = segments.map((s) => {
    const hl = s.kinds.find((k) => k.startsWith("hl-"));
    const cls = cn(s.kinds.includes("sent") && "sent-active", s.kinds.includes("word") && "word-active");
    if (hl) return <mark key={s.start} className={cn("hl", hl !== "hl-yellow" && hl, cls)} title="Highlight — manage in the Saved tab">{s.text}</mark>;
    return cls ? <span key={s.start} className={cls}>{s.text}</span> : <span key={s.start}>{s.text}</span>;
  });

  const Tag = p.kind === "heading" ? "h2" : "p";
  return (
    <div ref={ref} data-idx={p.idx} className={cn("group relative -mx-4 rounded-2xl px-4 py-1.5 transition-colors duration-500", flash && "bg-accent-soft ring-2 ring-accent/40")}>
      <div className="absolute -top-3 right-2 z-10 flex gap-0.5 rounded-xl border border-line bg-surface p-0.5 opacity-0 shadow-card transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton size="sm" label="Listen from here" onClick={() => void player.seekToParagraph(p.idx).then(() => player.play())}><Headphones className="h-4 w-4" /></IconButton>
        <IconButton size="sm" label="Explain this paragraph" onClick={() => explain({ scope: "paragraph", paragraph_idx: p.idx, page: p.page, label: p.text })}><Sparkles className="h-4 w-4" /></IconButton>
        <IconButton size="sm" label="Add note" onClick={() => onNote(p)}><StickyNote className="h-4 w-4" /></IconButton>
        <IconButton size="sm" label="Bookmark this paragraph" onClick={() => onBookmark(p)}><Bookmark className="h-4 w-4" /></IconButton>
      </div>
      <Tag className={cn("reading", p.kind === "heading" ? "mt-6 mb-1 font-sans font-semibold tracking-tight" : "text-fg/90")} style={{ fontSize: p.kind === "heading" ? textSize * 1.35 : textSize, lineHeight: p.kind === "heading" ? 1.3 : undefined }}>{body}</Tag>
    </div>
  );
});

export function TextView({ bookId, page, pageCount }: { bookId: string; page: number; pageCount: number }) {
  const qc = useQueryClient();
  const { data, isPending, isError, error, refetch } = usePage(bookId, page);
  const { data: highlights = [] } = useHighlights(bookId);
  const { addBookmark, addNote } = useAnnotationMutations(bookId);
  const textSize = useSettings((s) => s.textSize);
  const focus = useReader((s) => s.focusParagraph);
  const setFocus = useReader((s) => s.setFocus);
  const openLeft = useReader((s) => s.openLeft);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => { if (page < pageCount) void qc.prefetchQuery({ queryKey: keys.page(bookId, page + 1), queryFn: () => api.page(bookId, page + 1), staleTime: Infinity }); }, [bookId, page, pageCount, qc]);
  useEffect(() => { if (focus === null) return; const t = setTimeout(() => setFocus(null), 2200); return () => clearTimeout(t); }, [focus, setFocus]);

  const current = data?.number === page ? data : undefined;
  const byIdx = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights) if (h.paragraph_idx !== null) m.set(h.paragraph_idx, [...(m.get(h.paragraph_idx) ?? []), h]);
    return m;
  }, [highlights]);

  const [noteFor, setNoteFor] = useState<Paragraph | null>(null);
  const saveNote = (content: string) => {
    if (!noteFor) return;
    addNote.mutate({ page_number: noteFor.page, paragraph_idx: noteFor.idx, quote: noteFor.text.slice(0, 300), content }, {
      onSuccess: () => { toast.success("Note saved"); setNoteFor(null); }, onError: (e) => toast.error(errorMessage(e)),
    });
  };
  const saveBookmark = (p: Paragraph) => addBookmark.mutate({ page_number: p.page, paragraph_idx: p.idx, label: p.text.slice(0, 60) }, { onSuccess: () => { toast.success("Bookmarked"); openLeft("saved"); }, onError: (e) => toast.error(errorMessage(e)) });

  return (
    <div ref={container} className="mx-auto w-full max-w-[44rem] px-6 pt-8 pb-40">
      {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} title="Couldn’t load this page" />
        : isPending || !current ? <div className="space-y-4" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        : (
          <div key={page} className="animate-fade-in space-y-3">
            <div className="mb-6 flex items-center gap-3 text-xs font-medium tracking-widest text-muted uppercase"><span>Page {page}</span><span className="h-px flex-1 bg-line" /><span>{pageCount}</span></div>
            {current.paragraphs.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-16 text-center text-muted"><FileSearch className="h-8 w-8" /><p className="text-sm">No text on this page — it may be an image, a figure or blank.</p><p className="text-xs">Switch to the PDF view to see it.</p></div>
            ) : current.paragraphs.map((p) => <ParagraphView key={p.idx} p={p} highlights={byIdx.get(p.idx) ?? []} flash={focus === p.idx} textSize={textSize} onNote={setNoteFor} onBookmark={saveBookmark} />)}
          </div>
        )}
      <SelectionLayer containerRef={container} bookId={bookId} page={page} />
      <NoteDialog open={!!noteFor} quote={noteFor?.text} onClose={() => setNoteFor(null)} onSave={saveNote} saving={addNote.isPending} />
    </div>
  );
}
