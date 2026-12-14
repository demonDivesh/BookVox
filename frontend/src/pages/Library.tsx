import { Library as LibraryIcon, Search, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { BookCard, BookCardSkeleton } from "@/components/BookCard";
import { OcrDialog } from "@/components/OcrDialog";
import { Button, EmptyState, ErrorState, Modal } from "@/components/ui";
import { useBooks, useDeleteBook, errorMessage } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { toast } from "@/stores/toasts";
import type { Book } from "@/types/api";
import { cn } from "@/utils/cn";

const SORTS = [{ v: "recent", l: "Recently read" }, { v: "added", l: "Recently added" }, { v: "title", l: "Title A–Z" }, { v: "progress", l: "Progress" }];
const FILTERS = [{ v: "", l: "All" }, { v: "ready", l: "Ready" }, { v: "needs_ocr", l: "Needs OCR" }, { v: "failed", l: "Failed" }];

export default function Library() {
  const [q, setQ] = useState(""), [sort, setSort] = useState("recent"), [status, setStatus] = useState("");
  const dq = useDebounced(q, 250);
  const { data, isPending, isError, error, refetch } = useBooks({ q: dq || undefined, sort, status: status || undefined });
  const del = useDeleteBook();
  const [toDelete, setToDelete] = useState<Book | null>(null);
  const [ocrBook, setOcrBook] = useState<Book | null>(null);
  const books = data?.items ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-semibold tracking-tight">Library</h1><p className="mt-1 text-sm text-muted">{data ? `${data.total} book${data.total === 1 ? "" : "s"}` : "Your uploaded books"}</p></div>
        <Link to="/upload"><Button variant="primary" icon={<Upload className="h-4 w-4" />}>Upload</Button></Link>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
          <input type="search" aria-label="Search books" placeholder="Search your books…" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 w-full rounded-xl border border-line bg-surface pr-4 pl-10 text-sm transition placeholder:text-muted focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/10" />
        </div>
        <select aria-label="Sort books" value={sort} onChange={(e) => setSort(e.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-sm">{SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</select>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => <button key={f.v} aria-pressed={status === f.v} onClick={() => setStatus(f.v)} className={cn("rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all", status === f.v ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-fg")}>{f.l}</button>)}
      </div>

      {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} title="Couldn’t load your library" />
        : isPending ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <BookCardSkeleton key={i} />)}</div>
        : books.length === 0 ? <EmptyState icon={<LibraryIcon className="h-6 w-6" />} title={dq || status ? "No books match" : "No books yet"} description={dq || status ? "Try a different search or filter." : "Upload a PDF to build your library."} action={!dq && !status ? <Link to="/upload"><Button variant="primary">Upload a PDF</Button></Link> : undefined} />
        : <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{books.map((b, i) => <BookCard key={b.id} book={b} index={i} onDelete={setToDelete} onOcr={setOcrBook} />)}</div>}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this book?"
        footer={<><Button variant="ghost" onClick={() => setToDelete(null)}>Cancel</Button><Button variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={del.isPending} onClick={() => toDelete && del.mutate(toDelete.id, { onSuccess: () => { toast.success(`Deleted “${toDelete.title}”`); setToDelete(null); }, onError: (e) => toast.error(e.message) })}>Delete</Button></>}>
        “{toDelete?.title}”, its extracted text, bookmarks, notes, highlights and chat history will be permanently removed.
      </Modal>
      <OcrDialog book={ocrBook} onClose={() => setOcrBook(null)} />
    </div>
  );
}
