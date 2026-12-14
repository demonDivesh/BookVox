import type { RefObject } from "react";
import { player } from "@/features/audio/player";
import { errorMessage, useAnnotationMutations } from "@/hooks/queries";
import { useTextSelection } from "@/hooks/useTextSelection";
import { useReader } from "@/stores/reader";
import { toast } from "@/stores/toasts";
import { SelectionPopover, type HighlightColor } from "./SelectionPopover";

/** Floating actions for selected text (explain / highlight / note / copy / listen), shared by the text and PDF views. */
export function SelectionLayer({ containerRef, bookId, page }: { containerRef: RefObject<HTMLElement | null>; bookId: string; page: number }) {
  const { selection, clear } = useTextSelection(containerRef);
  const { addHighlight, addNote } = useAnnotationMutations(bookId);
  const explain = useReader((s) => s.explain);
  if (!selection) return null;

  const done = () => { window.getSelection()?.removeAllRanges(); clear(); };
  const idx = selection.paragraphIdx;
  const fail = (e: unknown) => toast.error(errorMessage(e));

  return (
    <SelectionPopover
      selection={selection}
      onClose={done}
      onExplain={() => { explain({ scope: "selection", text: selection.text.slice(0, 6000), page, label: selection.text }); done(); }}
      onHighlight={(color: HighlightColor) => {
        addHighlight.mutate({ page_number: page, paragraph_idx: idx, text: selection.text.split(/\n+/)[0].slice(0, 4000), color }, { onSuccess: () => toast.success("Highlight saved"), onError: fail });
        done();
      }}
      onNote={(content) => { addNote.mutate({ page_number: page, paragraph_idx: idx, quote: selection.text.slice(0, 1000), content }, { onSuccess: () => toast.success("Note saved"), onError: fail }); done(); }}
      onCopy={() => { void navigator.clipboard?.writeText(selection.text).then(() => toast.success("Copied")).catch(() => toast.error("Could not copy")); done(); }}
      onListen={idx !== null ? () => { void player.seekToParagraph(idx).then(() => player.play()); done(); } : undefined}
    />
  );
}
