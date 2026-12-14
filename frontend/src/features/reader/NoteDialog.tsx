import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/ui";

export function NoteDialog({ open, quote, onClose, onSave, saving }: { open: boolean; quote?: string; onClose: () => void; onSave: (content: string) => void; saving?: boolean }) {
  const [text, setText] = useState("");
  useEffect(() => { if (open) setText(""); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Add a note" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!text.trim()} loading={saving} onClick={() => onSave(text.trim())}>Save note</Button></>}>
      {quote && <blockquote className="mb-3 line-clamp-3 border-l-2 border-accent pl-3 text-xs text-muted italic">{quote}</blockquote>}
      <textarea autoFocus aria-label="Note" value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="What do you want to remember?" className="w-full resize-none rounded-xl border border-line bg-surface-2 p-3 text-sm text-fg focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/10" />
    </Modal>
  );
}
