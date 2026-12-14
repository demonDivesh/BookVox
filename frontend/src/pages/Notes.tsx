import { useQueries } from "@tanstack/react-query";
import { Bookmark as BookmarkIcon, Highlighter, StickyNote, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Card, EmptyState, IconButton, Skeleton } from "@/components/ui";
import { keys, useBooks } from "@/hooks/queries";
import { api } from "@/services/api";
import { toast } from "@/stores/toasts";
import type { Book, Bookmark, Highlight, Note } from "@/types/api";
import { cn } from "@/utils/cn";
import { timeAgo } from "@/utils/format";
import { useQueryClient } from "@tanstack/react-query";

type Tab = "bookmarks" | "notes" | "highlights";
const TABS: { id: Tab; label: string; icon: typeof BookmarkIcon }[] = [{ id: "bookmarks", label: "Bookmarks", icon: BookmarkIcon }, { id: "notes", label: "Notes", icon: StickyNote }, { id: "highlights", label: "Highlights", icon: Highlighter }];

export default function Notes() {
  const [tab, setTab] = useState<Tab>("bookmarks");
  const qc = useQueryClient();
  const { data: books, isPending } = useBooks({ sort: "title" });
  const list = books?.items ?? [];
  const results = useQueries({ queries: list.flatMap((b) => [
    { queryKey: keys.bookmarks(b.id), queryFn: () => api.bookmarks(b.id) },
    { queryKey: keys.notes(b.id), queryFn: () => api.notes(b.id) },
    { queryKey: keys.highlights(b.id), queryFn: () => api.highlights(b.id) },
  ]) });

  const rows = list.flatMap((book, i) => {
    const [bm, nt, hl] = [results[i * 3]?.data as Bookmark[] | undefined, results[i * 3 + 1]?.data as Note[] | undefined, results[i * 3 + 2]?.data as Highlight[] | undefined];
    const items = tab === "bookmarks" ? bm : tab === "notes" ? nt : hl;
    return (items ?? []).map((item) => ({ book, item }));
  });
  const loading = isPending || results.some((r) => r.isPending);

  async function remove(book: Book, id: number) {
    try {
      if (tab === "bookmarks") await api.deleteBookmark(book.id, id); else if (tab === "notes") await api.deleteNote(book.id, id); else await api.deleteHighlight(book.id, id);
      await qc.invalidateQueries({ queryKey: [tab, book.id] });
      toast.success("Removed");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not remove."); }
  }

  return (
    <div className="space-y-6">
      <header><h1 className="text-3xl font-semibold tracking-tight">Bookmarks &amp; notes</h1><p className="mt-1 text-sm text-muted">Everything you saved across your books.</p></header>
      <div role="tablist" aria-label="Saved items" className="inline-flex rounded-xl border border-line bg-surface-2 p-0.5">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn("flex items-center gap-2 rounded-[10px] px-4 py-2 text-sm font-medium transition-all", tab === id ? "bg-surface text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg")}><Icon className="h-4 w-4" />{label}</button>
        ))}
      </div>
      {loading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        : rows.length === 0 ? <EmptyState icon={<StickyNote className="h-6 w-6" />} title={`No ${tab} yet`} description="Open a book and use the toolbar or select text to save things here." />
        : <ul className="space-y-3">{rows.map(({ book, item }, i) => {
            const page = item.page_number;
            const body = "content" in item ? item.content : "text" in item ? item.text : (item as Bookmark).label || `Page ${page}`;
            return (
              <li key={`${book.id}-${tab}-${item.id}`} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }} className="animate-fade-up">
                <Card className="hover-lift flex items-start gap-4 p-4">
                  <Link to={`/read/${book.id}?page=${page}`} className="min-w-0 flex-1">
                    <p className="line-clamp-3 text-sm">{"quote" in item && item.quote ? <span className="mb-1 block border-l-2 border-accent pl-2 text-muted italic">{item.quote}</span> : null}{body}</p>
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted"><Badge tone="accent">p.{page}</Badge><span className="truncate">{book.title}</span><span>· {timeAgo(item.created_at)}</span></p>
                  </Link>
                  <IconButton size="sm" label="Remove" onClick={() => remove(book, item.id)}><Trash2 className="h-4 w-4" /></IconButton>
                </Card>
              </li>
            );
          })}</ul>}
    </div>
  );
}
