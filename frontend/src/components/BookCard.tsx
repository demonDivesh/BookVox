import { FileWarning, Loader2, ScanText, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge, IconButton, ProgressBar } from "@/components/ui";
import type { Book } from "@/types/api";
import { cn } from "@/utils/cn";
import { languageName, pct, timeAgo } from "@/utils/format";

export function coverStyle(title: string): React.CSSProperties {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 48) % 360;
  return { background: `linear-gradient(145deg, hsl(${a} 70% 52%), hsl(${b} 72% 38%))` };
}

export function BookCover({ book, className }: { book: Pick<Book, "title">; className?: string }) {
  return (
    <div style={coverStyle(book.title)} className={cn("relative flex aspect-[3/4] items-end overflow-hidden rounded-xl p-3 text-white shadow-inner", className)}>
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_0%_0%,rgba(255,255,255,.28),transparent_55%)]" />
      <div className="absolute inset-y-0 left-2 w-px bg-white/25" />
      <span className="relative line-clamp-4 text-[13px] leading-snug font-semibold drop-shadow">{book.title}</span>
    </div>
  );
}

export function StatusBadge({ book }: { book: Book }) {
  switch (book.status) {
    case "ready": return <Badge tone="success">Ready</Badge>;
    case "needs_ocr": return <Badge tone="warn"><ScanText className="h-3 w-3" />Needs OCR</Badge>;
    case "failed": return <Badge tone="danger"><FileWarning className="h-3 w-3" />Failed</Badge>;
    default: return <Badge tone="accent"><Loader2 className="h-3 w-3 animate-spin" />Processing</Badge>;
  }
}

export function BookCard({ book, index = 0, onDelete, onOcr }: { book: Book; index?: number; onDelete: (b: Book) => void; onOcr?: (b: Book) => void }) {
  const processing = book.status === "queued" || book.status === "processing";
  return (
    <article style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }} className="animate-fade-up hover-lift group flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3">
      <Link to={`/read/${book.id}`} aria-label={`Open ${book.title}`} className="block"><BookCover book={book} className="transition-transform duration-500 group-hover:scale-[1.02]" /></Link>
      <div className="flex flex-1 flex-col gap-2 px-1">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/read/${book.id}`} className="line-clamp-2 text-sm font-semibold hover:text-accent">{book.title}</Link>
          <IconButton size="sm" label={`Delete ${book.title}`} onClick={() => onDelete(book)} className="-mt-1 -mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"><Trash2 className="h-4 w-4" /></IconButton>
        </div>
        <div className="flex flex-wrap items-center gap-1.5"><StatusBadge book={book} /><Badge>{book.page_count} pages</Badge>{book.language && <Badge>{languageName(book.language)}</Badge>}</div>
        {processing ? (
          <div className="mt-auto"><ProgressBar value={book.page_count ? book.processed_pages / book.page_count : 0} /><p className="mt-1.5 text-[11px] text-muted">Extracting text… {book.processed_pages}/{book.page_count}</p></div>
        ) : book.status === "needs_ocr" ? (
          <div className="mt-auto flex items-center justify-between gap-2"><p className="text-[11px] text-muted">Scanned PDF — no selectable text.</p>{onOcr && <button onClick={() => onOcr(book)} className="text-xs font-medium text-accent hover:underline">Run OCR</button>}</div>
        ) : book.status === "failed" ? (
          <p className="mt-auto text-[11px] text-red-500">{book.status_detail}</p>
        ) : (
          <div className="mt-auto"><ProgressBar value={book.completion} /><p className="mt-1.5 flex justify-between text-[11px] text-muted"><span>{pct(book.completion)} read · p.{book.current_page}</span><span>{timeAgo(book.last_opened_at ?? book.created_at)}</span></p></div>
        )}
      </div>
    </article>
  );
}

export function BookCardSkeleton() {
  return <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3"><div className="skeleton aspect-[3/4] rounded-xl" /><div className="skeleton h-4 w-3/4 rounded-lg" /><div className="skeleton h-3 w-1/2 rounded-lg" /></div>;
}
