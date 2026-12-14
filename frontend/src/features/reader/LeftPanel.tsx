import { useQuery } from "@tanstack/react-query";
import { BookMarked, Check, ListTree, Pencil, Play, Search, Sparkles, Trash2, X } from "lucide-react";
import { useState } from "react";
import { EmptyState, IconButton, Skeleton, Spinner } from "@/components/ui";
import { player, usePlayerStore } from "@/features/audio/player";
import { errorMessage, useAnnotationMutations, useBookmarks, useChapters, useHighlights, useNotes } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { api } from "@/services/api";
import { useReader, type LeftTab } from "@/stores/reader";
import { toast } from "@/stores/toasts";
import { cn } from "@/utils/cn";
import { chapterForPage } from "@/utils/chapters";

const TABS: { id: LeftTab; label: string; icon: typeof ListTree }[] = [{ id: "chapters", label: "Contents", icon: ListTree }, { id: "saved", label: "Saved", icon: BookMarked }, { id: "search", label: "Search", icon: Search }];

function ChaptersTab({ bookId, go }: { bookId: string; go: (page: number, idx?: number) => void }) {
  const { data: chapters, isPending, isError } = useChapters(bookId);
  const page = useReader((s) => s.page);
  const explain = useReader((s) => s.explain);
  const playingRange = usePlayerStore((s) => s.rangeEnd);
  if (isPending) return <div className="space-y-2 p-3">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10" />)}</div>;
  if (isError || !chapters) return <p className="p-4 text-sm text-muted">Could not load chapters.</p>;
  if (chapters.length === 0) return <EmptyState icon={<ListTree className="h-5 w-5" />} title="No chapters" description="No text was found to build a table of contents." />;
  const current = chapterForPage(chapters, page);
  return (
    <ul className="space-y-0.5 p-2">
      {chapters.map((c, i) => (
        <li key={c.id} style={{ animationDelay: `${Math.min(i, 14) * 25}ms` }} className="animate-slide-left">
          <div className={cn("group flex items-center gap-1 rounded-xl pr-1 transition-colors", current?.id === c.id ? "bg-accent-soft" : "hover:bg-surface-2")}>
            <button onClick={() => go(c.start_page, c.start_idx)} aria-current={current?.id === c.id ? "true" : undefined} className="min-w-0 flex-1 px-3 py-2.5 text-left">
              <span className={cn("line-clamp-2 text-[13px] leading-snug font-medium", current?.id === c.id ? "text-accent" : "text-fg")}>{c.title}</span>{" "}
              <span className="text-[11px] text-muted">p.{c.start_page}</span>
            </button>
            <div className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <IconButton size="sm" label={`Listen to ${c.title}`} active={playingRange === c.end_idx} onClick={() => void player.playRange(c.start_idx, c.end_idx)}><Play className="h-3.5 w-3.5" /></IconButton>
              <IconButton size="sm" label={`Explain ${c.title}`} onClick={() => explain({ scope: "chapter", chapter_id: c.id, label: c.title })}><Sparkles className="h-3.5 w-3.5" /></IconButton>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SavedTab({ bookId, go }: { bookId: string; go: (page: number, idx?: number) => void }) {
  const { data: bookmarks = [] } = useBookmarks(bookId);
  const { data: notes = [] } = useNotes(bookId);
  const { data: highlights = [] } = useHighlights(bookId);
  const m = useAnnotationMutations(bookId);
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const fail = (e: unknown) => toast.error(errorMessage(e));
  if (!bookmarks.length && !notes.length && !highlights.length)
    return <EmptyState icon={<BookMarked className="h-5 w-5" />} title="Nothing saved yet" description="Bookmark pages, select text to highlight it, or add notes while you read." />;
  const head = (t: string, n: number) => n > 0 && <h3 className="px-3 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">{t} · {n}</h3>;
  return (
    <div className="pb-4">
      {head("Bookmarks", bookmarks.length)}
      <ul className="space-y-0.5 px-2">{bookmarks.map((b) => (
        <li key={b.id} className="group flex items-center rounded-xl hover:bg-surface-2">
          <button onClick={() => go(b.page_number, b.paragraph_idx ?? undefined)} className="min-w-0 flex-1 px-3 py-2 text-left"><span className="line-clamp-1 text-[13px] font-medium">{b.label || `Page ${b.page_number}`}</span><span className="text-[11px] text-muted">p.{b.page_number}</span></button>
          <IconButton size="sm" label="Remove bookmark" onClick={() => m.deleteBookmark.mutate(b.id, { onError: fail })} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"><Trash2 className="h-3.5 w-3.5" /></IconButton>
        </li>))}</ul>
      {head("Notes", notes.length)}
      <ul className="space-y-1.5 px-2">{notes.map((n) => (
        <li key={n.id} className="group rounded-xl border border-line bg-surface p-3">
          {n.quote && <p className="mb-1.5 line-clamp-2 border-l-2 border-accent pl-2 text-[11px] text-muted italic">{n.quote}</p>}
          {editing?.id === n.id ? (
            <div className="space-y-2"><textarea aria-label="Edit note" autoFocus value={editing.text} onChange={(e) => setEditing({ id: n.id, text: e.target.value })} rows={3} className="w-full resize-none rounded-lg border border-line bg-surface-2 p-2 text-xs focus:border-accent focus:outline-none" />
              <div className="flex justify-end gap-1"><IconButton size="sm" label="Cancel edit" onClick={() => setEditing(null)}><X className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" label="Save note" disabled={!editing.text.trim()} onClick={() => m.updateNote.mutate({ id: n.id, content: editing.text.trim() }, { onSuccess: () => setEditing(null), onError: fail })}><Check className="h-3.5 w-3.5" /></IconButton></div></div>
          ) : (<>
            <button onClick={() => go(n.page_number, n.paragraph_idx ?? undefined)} className="block w-full text-left text-[13px]">{n.content}</button>
            <div className="mt-1.5 flex items-center justify-between"><span className="text-[11px] text-muted">p.{n.page_number}</span>
              <span className="flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"><IconButton size="sm" label="Edit note" onClick={() => setEditing({ id: n.id, text: n.content })}><Pencil className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" label="Delete note" onClick={() => m.deleteNote.mutate(n.id, { onError: fail })}><Trash2 className="h-3.5 w-3.5" /></IconButton></span></div>
          </>)}
        </li>))}</ul>
      {head("Highlights", highlights.length)}
      <ul className="space-y-1 px-2">{highlights.map((h) => (
        <li key={h.id} className="group flex items-start rounded-xl hover:bg-surface-2">
          <button onClick={() => go(h.page_number, h.paragraph_idx ?? undefined)} className="min-w-0 flex-1 px-3 py-2 text-left"><span className={cn("line-clamp-3 rounded px-0.5 text-[13px]", h.color === "yellow" ? "bg-[var(--hl)]" : `hl-${h.color}`)}>{h.text}</span><span className="mt-0.5 block text-[11px] text-muted">p.{h.page_number}</span></button>
          <IconButton size="sm" label="Remove highlight" onClick={() => m.deleteHighlight.mutate(h.id, { onError: fail })} className="mt-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"><Trash2 className="h-3.5 w-3.5" /></IconButton>
        </li>))}</ul>
    </div>
  );
}

function SearchTab({ bookId, go }: { bookId: string; go: (page: number, idx?: number) => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const { data, isFetching, isError, error } = useQuery({ queryKey: ["search", bookId, dq], queryFn: () => api.search(bookId, dq), enabled: dq.length >= 2, staleTime: 60_000 });
  return (
    <div className="flex h-full flex-col">
      <div className="relative p-3">
        <Search className="pointer-events-none absolute top-1/2 left-6 h-4 w-4 -translate-y-1/2 text-muted" />
        <input autoFocus type="search" aria-label="Search in this book" placeholder="Search in this book…" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-full rounded-xl border border-line bg-surface-2 pr-3 pl-9 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/10" />
        {isFetching && <Spinner className="absolute top-1/2 right-6 h-4 w-4 -translate-y-1/2" />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {isError ? <p className="p-3 text-sm text-red-500">{errorMessage(error)}</p>
          : dq.length < 2 ? <p className="p-4 text-center text-xs text-muted">Type at least 2 characters.</p>
          : data && data.hits.length === 0 ? <p className="p-4 text-center text-sm text-muted">No matches for “{dq}”.</p>
          : data && (<>
            <p className="px-3 pb-2 text-[11px] text-muted">{data.total} match{data.total === 1 ? "" : "es"}{data.total > data.hits.length ? ` · showing first ${data.hits.length}` : ""}</p>
            <ul className="space-y-0.5">{data.hits.map((h, i) => {
              const at = h.snippet.toLowerCase().indexOf(dq.toLowerCase());
              return (
                <li key={`${h.paragraph_idx}-${i}`}><button onClick={() => go(h.page, h.paragraph_idx)} className="w-full rounded-xl px-3 py-2 text-left transition hover:bg-surface-2">
                  <span className="line-clamp-3 text-[13px] leading-snug text-fg/85">{at < 0 ? h.snippet : <>{h.snippet.slice(0, at)}<mark className="hl">{h.snippet.slice(at, at + dq.length)}</mark>{h.snippet.slice(at + dq.length)}</>}</span>
                  <span className="text-[11px] text-muted">p.{h.page}</span></button></li>);
            })}</ul></>)}
      </div>
    </div>
  );
}

export function LeftPanel({ bookId, go }: { bookId: string; go: (page: number, idx?: number) => void }) {
  const tab = useReader((s) => s.leftTab);
  const openLeft = useReader((s) => s.openLeft);
  return (
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="Book navigation" className="flex gap-1 border-b border-line p-2">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => openLeft(id)} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all", tab === id ? "bg-accent-soft text-accent" : "text-muted hover:text-fg")}><Icon className="h-3.5 w-3.5" />{label}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" key={tab}>
        <div className="animate-fade-in h-full">{tab === "chapters" ? <ChaptersTab bookId={bookId} go={go} /> : tab === "saved" ? <SavedTab bookId={bookId} go={go} /> : <SearchTab bookId={bookId} go={go} />}</div>
      </div>
    </div>
  );
}
