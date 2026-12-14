import { useCallback, useEffect, useState, type RefObject } from "react";

export interface SelectionInfo { text: string; rect: { top: number; left: number; bottom: number; width: number }; paragraphIdx: number | null }

/** Tracks a non-empty text selection inside `ref`, resolving the paragraph (`data-idx`) it starts in. */
export function useTextSelection(ref: RefObject<HTMLElement | null>) {
  const [sel, setSel] = useState<SelectionInfo | null>(null);
  const clear = useCallback(() => setSel(null), []);

  const read = useCallback(() => {
    const s = window.getSelection();
    const root = ref.current;
    if (!s || s.isCollapsed || !root || s.rangeCount === 0) return setSel(null);
    const range = s.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return setSel(null);
    const text = s.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) return setSel(null);
    const r = range.getBoundingClientRect();
    const node = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const holder = node?.closest<HTMLElement>("[data-idx]");
    setSel({ text, rect: { top: r.top, left: r.left, bottom: r.bottom, width: r.width }, paragraphIdx: holder ? Number(holder.dataset.idx) : null });
  }, [ref]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const up = () => setTimeout(read, 10);
    root.addEventListener("mouseup", up); root.addEventListener("touchend", up); root.addEventListener("keyup", up);
    const hide = () => setSel(null);
    window.addEventListener("scroll", hide, true); window.addEventListener("resize", hide);
    return () => {
      root.removeEventListener("mouseup", up); root.removeEventListener("touchend", up); root.removeEventListener("keyup", up);
      window.removeEventListener("scroll", hide, true); window.removeEventListener("resize", hide);
    };
  }, [ref, read]);

  return { selection: sel, clear };
}
