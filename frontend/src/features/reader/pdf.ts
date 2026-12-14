import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentLoadingTask } from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export { pdfjs };

const tasks = new Map<string, PDFDocumentLoadingTask>();

export function loadPdf(url: string) {
  let t = tasks.get(url);
  if (!t) {
    t = pdfjs.getDocument({ url });
    t.promise.catch(() => tasks.delete(url));
    tasks.set(url, t);
  }
  return t.promise;
}

export function releasePdf(url: string): void {
  const t = tasks.get(url);
  tasks.delete(url);
  void t?.destroy().catch(() => {});
}
