import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Modal } from "@/components/ui";
import { errorMessage, useConfig } from "@/hooks/queries";
import { api } from "@/services/api";
import { toast } from "@/stores/toasts";
import type { Book } from "@/types/api";

export function OcrDialog({ book, onClose }: { book: Book | null; onClose: () => void }) {
  const { data: config } = useConfig();
  const qc = useQueryClient();
  const [lang, setLang] = useState("eng");
  const [busy, setBusy] = useState(false);
  const available = config?.ocr.available ?? false;
  const langs = config?.ocr.languages ?? [];

  async function run() {
    if (!book) return;
    setBusy(true);
    try {
      await api.runOcr(book.id, lang);
      toast.info("OCR started — this can take a while for long books.");
      await qc.invalidateQueries({ queryKey: ["books"] });
      await qc.invalidateQueries({ queryKey: ["book", book.id] });
      onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <Modal open={!!book} onClose={onClose} title="Run OCR on this scanned book" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!available || langs.length === 0} onClick={run}>Start OCR</Button></>}>
      {available ? (
        <div className="space-y-3">
          <p>“{book?.title}” has no selectable text. OCR reads the page images with Tesseract; accuracy depends on scan quality.</p>
          <label className="block text-xs font-medium text-fg">Document language
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm">
              {langs.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
        </div>
      ) : <p>Tesseract OCR is not installed on the server, so scanned PDFs cannot be read. Install Tesseract (and the language data you need) and restart the backend.</p>}
    </Modal>
  );
}
