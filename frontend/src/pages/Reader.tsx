import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, FileText, PanelLeft, PanelRight, ScanText, Search, Type, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ThemeToggle } from "@/components/AppShell";
import { OcrDialog } from "@/components/OcrDialog";
import { Button, ErrorState, IconButton, ProgressBar, Segmented, Spinner } from "@/components/ui";
import { AiPanel } from "@/features/ai/AiPanel";
import { flushPlayerProgress, player, setBookLanguage, usePlayerStore } from "@/features/audio/player";
import { PlayerBar } from "@/features/audio/PlayerBar";
import { LeftPanel } from "@/features/reader/LeftPanel";
import { PdfView } from "@/features/reader/PdfView";
import { TextView } from "@/features/reader/TextView";
import { errorMessage, useAnnotationMutations, useBook, useBookmarks, useProgress } from "@/hooks/queries";
import { api } from "@/services/api";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { toast } from "@/stores/toasts";
import { cn } from "@/utils/cn";
import { clamp } from "@/utils/format";

export default function Reader() {
  const { bookId = "" } = useParams();
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const { data: book, isPending, isError, error, refetch } = useBook(bookId);
  const { data: progress } = useProgress(bookId);
  const { data: bookmarks = [] } = useBookmarks(bookId);
  const { addBookmark, deleteBookmark } = useAnnotationMutations(bookId);
  const reader = useReader();
  const { readingView, zoom, textSize, followAudio, set } = useSettings();
  const [ocrOpen, setOcrOpen] = useState(false);
  const [pageInput, setPageInput] = useState("1");
  const initialized = useRef<string | null>(null);
  const page = reader.page;
  const pageCount = book?.page_count ?? 1;

  // ---- initialise once per book: restore reading position and attach the audio engine -----------
  useEffect(() => {
    if (!book || !progress || book.status !== "ready" || initialized.current === bookId) return;
    initialized.current = bookId;
    const requested = Number(sp.get("page"));
    reader.reset(clamp(requested > 0 ? requested : progress.current_page || 1, 1, book.page_count));
    const lang = useSettings.getState().langByBook[bookId] ?? book.language;
    setBookLanguage(lang);
    if (usePlayerStore.getState().bookId !== bookId) void player.load(bookId, book.page_count, { idx: progress.audio_idx, chunk: progress.audio_chunk });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, progress, bookId]);

  useEffect(() => () => { player.pause(); flushPlayerProgress(); void qc.invalidateQueries({ queryKey: ["books"] }); }, [qc]);
  useEffect(() => { setPageInput(String(page)); }, [page]);

  // ---- persist the reading page (debounced) --------------------------------------------------------
  useEffect(() => {
    if (initialized.current !== bookId || !book || book.status !== "ready") return;
    const t = setTimeout(() => void api.saveProgress(bookId, { current_page: clamp(page, 1, book.page_count) }).catch(() => {}), 700);
    return () => clearTimeout(t);
  }, [page, bookId, book]);

  // ---- follow narration across pages ---------------------------------------------------------------
  const narrPage = usePlayerStore((s) => s.paragraph?.page ?? null);
  const status = usePlayerStore((s) => s.status);
  useEffect(() => { if (followAudio && status === "playing" && narrPage) useReader.getState().setPage(narrPage); }, [narrPage, status, followAudio]);

  const goToPage = useCallback((n: number) => reader.setPage(clamp(Math.round(n) || 1, 1, pageCount)), [reader, pageCount]);
  const go = useCallback((n: number, idx?: number) => { goToPage(n); reader.setFocus(idx ?? null); }, [goToPage, reader]);

  // ---- keyboard shortcuts --------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") goToPage(useReader.getState().page + 1);
      else if (e.key === "ArrowLeft") goToPage(useReader.getState().page - 1);
      else if (e.key === " " && t?.tagName !== "BUTTON") { e.preventDefault(); void player.toggle(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToPage]);

  if (isPending) return <div className="flex h-full items-center justify-center"><Spinner className="h-8 w-8" /></div>;
  if (isError || !book) return <div className="flex h-full items-center justify-center p-6"><div><ErrorState title="Couldn’t open this book" message={errorMessage(error)} onRetry={() => refetch()} /><Link to="/library" className="mt-2 block text-center text-sm font-medium text-accent hover:underline">Back to library</Link></div></div>;

  if (book.status !== "ready") {
    const busy = book.status === "queued" || book.status === "processing";
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <Link to="/library" className="absolute top-4 left-4"><Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />}>Library</Button></Link>
        <h1 className="text-xl font-semibold">{book.title}</h1>
        {busy ? <div className="w-72"><ProgressBar value={book.page_count ? book.processed_pages / book.page_count : 0} /><p className="mt-2 text-sm text-muted">Extracting text… page {book.processed_pages} of {book.page_count}</p></div>
          : <><p className={cn("max-w-md text-sm", book.status === "failed" ? "text-red-500" : "text-muted")}>{book.status_detail}</p>
            {book.status === "needs_ocr" && <Button variant="primary" icon={<ScanText className="h-4 w-4" />} onClick={() => setOcrOpen(true)}>Run OCR</Button>}</>}
        <OcrDialog book={ocrOpen ? book : null} onClose={() => setOcrOpen(false)} />
      </div>
    );
  }

  const bookmarked = bookmarks.find((b) => b.page_number === page && b.paragraph_idx === null);
  const toggleBookmark = () => bookmarked
    ? deleteBookmark.mutate(bookmarked.id, { onSuccess: () => toast.info("Bookmark removed"), onError: (e) => toast.error(errorMessage(e)) })
    : addBookmark.mutate({ page_number: page, label: `Page ${page}` }, { onSuccess: () => toast.success("Page bookmarked"), onError: (e) => toast.error(errorMessage(e)) });
  const zoomBy = (dir: 1 | -1) => readingView === "text" ? set({ textSize: clamp(textSize + dir, 14, 28) }) : set({ zoom: clamp(Math.round((zoom + dir * 0.15) * 100) / 100, 0.5, 3) });
  const commitPage = () => { const n = parseInt(pageInput, 10); const target = Number.isNaN(n) ? page : clamp(n, 1, pageCount); setPageInput(String(target)); goToPage(target); };

  const panel = "glass absolute inset-y-0 z-30 h-full border-line transition-all duration-300 ease-out lg:static lg:z-auto";
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="glass relative z-30 flex items-center gap-1 border-b border-line px-2 py-2 sm:gap-2 sm:px-3">
        <Link to="/library" aria-label="Back to library"><IconButton label="Back to library"><ArrowLeft className="h-[18px] w-[18px]" /></IconButton></Link>
        <IconButton label="Toggle contents panel" active={reader.leftOpen} onClick={reader.toggleLeft}><PanelLeft className="h-[18px] w-[18px]" /></IconButton>
        <h1 className="mx-1 hidden min-w-0 flex-1 truncate text-sm font-semibold md:block">{book.title}</h1>
        <div className="flex-1 md:hidden" />
        <div className="flex items-center gap-1">
          <IconButton label="Previous page" disabled={page <= 1} onClick={() => goToPage(page - 1)}><ChevronLeft className="h-[18px] w-[18px]" /></IconButton>
          <form onSubmit={(e) => { e.preventDefault(); commitPage(); }} className="flex items-center gap-1.5 text-sm">
            <input aria-label="Page number" inputMode="numeric" value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))} onBlur={commitPage} className="h-8 w-12 rounded-lg border border-line bg-surface-2 text-center text-sm tabular-nums focus:border-accent focus:outline-none" />
            <span className="text-muted">/ {pageCount}</span>
          </form>
          <IconButton label="Next page" disabled={page >= pageCount} onClick={() => goToPage(page + 1)}><ChevronRight className="h-[18px] w-[18px]" /></IconButton>
        </div>
        <div className="mx-1 hidden items-center gap-1 sm:flex">
          <Segmented size="sm" label="Reading view" value={readingView} onChange={(v) => set({ readingView: v })} options={[{ value: "text", label: "Text" }, { value: "pdf", label: "PDF" }]} />
          <IconButton label="Zoom out" onClick={() => zoomBy(-1)}><ZoomOut className="h-[18px] w-[18px]" /></IconButton>
          <IconButton label="Zoom in" onClick={() => zoomBy(1)}><ZoomIn className="h-[18px] w-[18px]" /></IconButton>
        </div>
        <IconButton label="Search in book" onClick={() => reader.openLeft("search")}><Search className="h-[18px] w-[18px]" /></IconButton>
        <IconButton label={bookmarked ? "Remove bookmark from this page" : "Bookmark this page"} active={!!bookmarked} onClick={toggleBookmark}>{bookmarked ? <BookmarkCheck className="h-[18px] w-[18px]" /> : <Bookmark className="h-[18px] w-[18px]" />}</IconButton>
        <ThemeToggle className="hidden sm:flex" />
        <IconButton label="Toggle AI panel" active={reader.rightOpen} onClick={reader.toggleRight}><PanelRight className="h-[18px] w-[18px]" /></IconButton>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {(reader.leftOpen || reader.rightOpen) && <div aria-hidden className="animate-fade-in absolute inset-0 z-20 bg-black/40 lg:hidden" onClick={() => { if (reader.leftOpen) reader.toggleLeft(); if (reader.rightOpen) reader.toggleRight(); }} />}
        <aside aria-label="Book navigation" aria-hidden={!reader.leftOpen} className={cn(panel, "left-0 border-r", reader.leftOpen ? "translate-x-0 lg:w-80" : "-translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0")}>
          <div className="h-full w-[min(88vw,20rem)] overflow-hidden lg:w-80">{reader.leftOpen && <LeftPanel bookId={bookId} go={go} />}</div>
        </aside>

        <main className="relative min-w-0 flex-1 overflow-y-auto scroll-smooth" id="reader-scroll">
          {readingView === "text" ? <TextView bookId={bookId} page={page} pageCount={pageCount} /> : <PdfView url={api.fileUrl(bookId)} bookId={bookId} page={page} zoom={zoom} />}
          <div className="pointer-events-none sticky bottom-3 flex justify-center sm:hidden"><div className="pointer-events-auto glass flex items-center gap-1 rounded-full border border-line px-1 py-1 shadow-card">
            <IconButton size="sm" label="Zoom out" onClick={() => zoomBy(-1)}><ZoomOut className="h-4 w-4" /></IconButton><Type className="h-4 w-4 text-muted" />
            <IconButton size="sm" label="Zoom in" onClick={() => zoomBy(1)}><ZoomIn className="h-4 w-4" /></IconButton>
            <IconButton size="sm" label={readingView === "text" ? "Switch to PDF view" : "Switch to text view"} onClick={() => set({ readingView: readingView === "text" ? "pdf" : "text" })}><FileText className="h-4 w-4" /></IconButton></div></div>
        </main>

        <aside aria-label="AI assistant" aria-hidden={!reader.rightOpen} className={cn(panel, "right-0 border-l", reader.rightOpen ? "translate-x-0 lg:w-[24rem]" : "translate-x-full lg:w-0 lg:translate-x-0 lg:border-l-0")}>
          <div className="h-full w-[min(92vw,24rem)] overflow-hidden lg:w-[24rem]">{reader.rightOpen && <AiPanel book={book} go={go} />}</div>
        </aside>
      </div>
      <PlayerBar book={book} readerPage={page} onLocate={(n) => go(n)} />
    </div>
  );
}
