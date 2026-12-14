import { create } from "zustand";
import type { ExplainRequest } from "@/types/api";

export type LeftTab = "chapters" | "saved" | "search";
export type RightTab = "explain" | "chat";
export type ExplainTarget = Pick<ExplainRequest, "scope" | "text" | "paragraph_idx" | "page" | "chapter_id"> & { label?: string };

interface ReaderState {
  page: number; leftOpen: boolean; rightOpen: boolean; leftTab: LeftTab; rightTab: RightTab;
  focusParagraph: number | null; target: ExplainTarget | null; autoRun: number;
  setPage: (p: number) => void;
  toggleLeft: () => void; toggleRight: () => void; openLeft: (t: LeftTab) => void; openRight: (t: RightTab) => void;
  setFocus: (idx: number | null) => void;
  /** Point the AI panel at a target and run it (bumps autoRun so repeated requests re-fire). */
  explain: (t: ExplainTarget) => void;
  setTarget: (t: ExplainTarget | null) => void;
  reset: (page: number) => void;
}

const wide = () => typeof window === "undefined" || window.innerWidth >= 1280;

export const useReader = create<ReaderState>((set) => ({
  page: 1, leftOpen: wide(), rightOpen: wide(), leftTab: "chapters", rightTab: "explain", focusParagraph: null, target: null, autoRun: 0,
  setPage: (page) => set({ page }),
  toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
  toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
  openLeft: (leftTab) => set({ leftOpen: true, leftTab }),
  openRight: (rightTab) => set({ rightOpen: true, rightTab }),
  setFocus: (focusParagraph) => set({ focusParagraph }),
  explain: (target) => set((s) => ({ target, rightOpen: true, rightTab: "explain", autoRun: s.autoRun + 1 })),
  setTarget: (target) => set({ target }),
  reset: (page) => set({ page, focusParagraph: null, target: null, autoRun: 0 }),
}));
