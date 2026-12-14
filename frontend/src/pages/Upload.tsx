import { AlertCircle, CheckCircle2, FileText, Loader2, UploadCloud, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { OcrDialog } from "@/components/OcrDialog";
import { Badge, Button, Card, ProgressBar } from "@/components/ui";
import { useBook, useConfig } from "@/hooks/queries";
import { ApiError, uploadBook } from "@/services/api";
import type { Book } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatBytes } from "@/utils/format";

type Phase = "uploading" | "processing" | "done" | "error";
interface Item { key: number; file: File; phase: Phase; progress: number; bookId?: string; duplicate?: boolean; error?: string; abort: AbortController }

export function validateFile(file: File, maxMb: number): string | null {
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Only .pdf files are supported.";
  if (file.type && !["application/pdf", "application/x-pdf"].includes(file.type)) return "This file is not a PDF.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > maxMb * 1024 * 1024) return `Too large (${formatBytes(file.size)}). The limit is ${maxMb} MB.`;
  return null;
}

function ProcessingRow({ item, onOcr }: { item: Item; onOcr: (b: Book) => void }) {
  const { data: book } = useBook(item.bookId);
  const busy = !book || book.status === "queued" || book.status === "processing";
  if (busy) return (
    <div className="mt-3"><ProgressBar value={book && book.page_count ? book.processed_pages / book.page_count : 0} />
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3 w-3 animate-spin" />Extracting text{book ? ` — page ${book.processed_pages} of ${book.page_count}` : "…"}</p></div>
  );
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      {book.status === "ready" && <><CheckCircle2 className="h-4 w-4 text-emerald-500" /><span>{item.duplicate ? "Already in your library." : "Ready."}</span>{book.status_detail && <span className="text-xs text-muted">{book.status_detail}</span>}<Link to={`/read/${book.id}`} className="ml-auto"><Button size="sm" variant="primary">Open book</Button></Link></>}
      {book.status === "needs_ocr" && <><AlertCircle className="h-4 w-4 text-amber-500" /><span className="flex-1">{book.status_detail}</span><Button size="sm" onClick={() => onOcr(book)}>Run OCR</Button></>}
      {book.status === "failed" && <><AlertCircle className="h-4 w-4 text-red-500" /><span className="flex-1 text-red-500">{book.status_detail}</span></>}
    </div>
  );
}

export default function Upload() {
  const { data: config } = useConfig();
  const maxMb = config?.upload.max_mb ?? 100;
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [ocrBook, setOcrBook] = useState<Book | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const patch = (key: number, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const start = useCallback((files: File[]) => {
    for (const file of files) {
      const key = ++seq.current, abort = new AbortController();
      const problem = validateFile(file, maxMb);
      setItems((xs) => [{ key, file, phase: problem ? "error" : "uploading", progress: 0, error: problem ?? undefined, abort }, ...xs]);
      if (problem) continue;
      uploadBook(file, (f) => patch(key, { progress: f }), abort.signal)
        .then((r) => patch(key, { phase: "processing", progress: 1, bookId: r.book.id, duplicate: r.duplicate }))
        .catch((e: unknown) => patch(key, { phase: "error", error: e instanceof ApiError ? e.message : "Upload failed." }));
    }
  }, [maxMb]);

  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); start(Array.from(e.dataTransfer.files)); };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header><h1 className="text-3xl font-semibold tracking-tight">Upload a book</h1><p className="mt-1 text-sm text-muted">PDF files up to {maxMb} MB. Text is extracted on your own machine — nothing is sent to an AI until you ask for an explanation.</p></header>
      <div role="button" tabIndex={0} aria-label="Choose PDF files to upload" onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
        className={cn("group relative cursor-pointer overflow-hidden rounded-3xl border-2 border-dashed p-12 text-center transition-all duration-300", drag ? "scale-[1.015] border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent/60")}>
        <div className="mesh absolute inset-0 opacity-60" />
        <div className="relative flex flex-col items-center gap-4">
          <div className={cn("gradient-bg flex h-16 w-16 items-center justify-center rounded-2xl text-white shadow-[0_12px_30px_-10px_var(--accent)] transition-transform duration-500", drag ? "-translate-y-2 scale-110" : "animate-float")}><UploadCloud className="h-8 w-8" /></div>
          <div><p className="text-lg font-semibold">{drag ? "Drop to upload" : "Drag & drop your PDF here"}</p><p className="mt-1 text-sm text-muted">or click to browse your files</p></div>
          <Button variant="primary" tabIndex={-1} className="pointer-events-none">Choose files</Button>
        </div>
        <input ref={input} data-testid="file-input" type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { start(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>

      <ul className="space-y-3" aria-label="Uploads">
        {items.map((it) => (
          <li key={it.key}><Card className="animate-slide-up p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><FileText className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{it.file.name}</p><p className="text-xs text-muted">{formatBytes(it.file.size)}</p></div>
              {it.phase === "uploading" && <><Badge tone="accent">Uploading {Math.round(it.progress * 100)}%</Badge><button aria-label={`Cancel ${it.file.name}`} onClick={() => it.abort.abort()} className="text-muted hover:text-fg"><X className="h-4 w-4" /></button></>}
              {it.phase === "error" && <Badge tone="danger">Failed</Badge>}
            </div>
            {it.phase === "uploading" && <ProgressBar value={it.progress} className="mt-3" />}
            {it.phase === "error" && <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-red-500"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{it.error}</p>}
            {(it.phase === "processing" || it.phase === "done") && it.bookId && <ProcessingRow item={it} onOcr={setOcrBook} />}
          </Card></li>
        ))}
      </ul>
      <OcrDialog book={ocrBook} onClose={() => setOcrBook(null)} />
    </div>
  );
}
