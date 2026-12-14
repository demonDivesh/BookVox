import "pdfjs-dist/web/pdf_viewer.css";
import { useEffect, useRef, useState } from "react";
import { ErrorState, Spinner } from "@/components/ui";
import { usePlayerStore } from "@/features/audio/player";
import { matchSpans } from "@/utils/pdfHighlight";
import { loadPdf, pdfjs } from "./pdf";
import { SelectionLayer } from "./SelectionLayer";

export function PdfView({ url, bookId, page, zoom }: { url: string; bookId: string; page: number; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const textDiv = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; message?: string; w: number; h: number; rendered: number }>({ status: "loading", w: 0, h: 0, rendered: 0 });
  const sentence = usePlayerStore((s) => (s.paragraph && s.paragraph.page === page && s.status !== "idle" ? s.paragraph.text.slice(s.charStart, s.charEnd) : ""));

  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    setState((s) => ({ ...s, status: "loading" }));
    (async () => {
      try {
        const doc = await loadPdf(url);
        if (page > doc.numPages) throw new Error("This page does not exist in the PDF.");
        const pg = await doc.getPage(page);
        if (cancelled || !canvas.current || !textDiv.current) return;
        const viewport = pg.getViewport({ scale: zoom });
        const dpr = window.devicePixelRatio || 1;
        const c = canvas.current;
        c.width = Math.floor(viewport.width * dpr); c.height = Math.floor(viewport.height * dpr);
        c.style.width = `${Math.floor(viewport.width)}px`; c.style.height = `${Math.floor(viewport.height)}px`;
        task = pg.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        await task.promise;
        if (cancelled) return;
        const td = textDiv.current;
        td.replaceChildren();
        td.style.setProperty("--scale-factor", String(viewport.scale));
        td.style.setProperty("--total-scale-factor", String(viewport.scale));
        await new pdfjs.TextLayer({ textContentSource: pg.streamTextContent(), container: td, viewport }).render();
        if (!cancelled) setState((s) => ({ status: "ready", w: viewport.width, h: viewport.height, rendered: s.rendered + 1 }));
      } catch (e) {
        if (cancelled || (e instanceof Error && e.name === "RenderingCancelledException")) return;
        setState((s) => ({ ...s, status: "error", message: e instanceof Error ? e.message : "Could not render this page." }));
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [url, page, zoom]);

  // Best-effort narration highlight on the PDF text layer.
  useEffect(() => {
    const td = textDiv.current;
    if (!td || state.status !== "ready") return;
    td.querySelectorAll(".pdf-hl").forEach((n) => n.classList.remove("pdf-hl"));
    if (!sentence) return;
    const spans = Array.from(td.querySelectorAll("span")).filter((s) => s.children.length === 0 && s.textContent);
    matchSpans(spans.map((s) => s.textContent ?? ""), sentence).forEach((i) => spans[i].classList.add("pdf-hl"));
  }, [sentence, state.status, state.rendered]);

  return (
    <div className="flex min-h-full justify-center overflow-auto px-4 pt-8 pb-40">
      <div ref={wrap} className="relative">
        {state.status === "error" ? <ErrorState message={state.message ?? "Could not render this page."} title="PDF page failed to render" /> : (
          <div className="animate-fade-in relative overflow-hidden rounded-lg bg-white shadow-card ring-1 ring-line" style={{ width: state.w || undefined, minHeight: state.h || 400, minWidth: 300 }}>
            <canvas ref={canvas} className="block" />
            <div ref={textDiv} className="textLayer" />
            {state.status === "loading" && <div className="absolute inset-0 flex items-center justify-center bg-white/70"><Spinner className="h-7 w-7" /></div>}
          </div>
        )}
        <SelectionLayer containerRef={wrap} bookId={bookId} page={page} />
      </div>
    </div>
  );
}
