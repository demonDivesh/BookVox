import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import type { Book } from "@/types/api";

export const keys = {
  config: ["config"] as const,
  books: (p?: object) => ["books", p ?? {}] as const,
  book: (id: string) => ["book", id] as const,
  chapters: (id: string) => ["chapters", id] as const,
  page: (id: string, n: number) => ["page", id, n] as const,
  progress: (id: string) => ["progress", id] as const,
  bookmarks: (id: string) => ["bookmarks", id] as const,
  notes: (id: string) => ["notes", id] as const,
  highlights: (id: string) => ["highlights", id] as const,
  chat: (id: string) => ["chat", id] as const,
};

const busy = (b?: Book) => b && (b.status === "queued" || b.status === "processing");

export const useConfig = () => useQuery({ queryKey: keys.config, queryFn: api.config, staleTime: 60_000, retry: 1 });

export const useBooks = (p: { q?: string; sort?: string; status?: string } = {}) =>
  useQuery({
    queryKey: keys.books(p), queryFn: () => api.books({ ...p, page_size: 100 }),
    refetchInterval: (q) => (q.state.data?.items.some(busy) ? 1500 : false), placeholderData: (prev) => prev,
  });

export const useBook = (id: string | undefined) =>
  useQuery({
    queryKey: keys.book(id ?? ""), queryFn: () => api.book(id!), enabled: !!id,
    refetchInterval: (q) => (busy(q.state.data) ? 1200 : false),
  });

export const useChapters = (id: string, enabled = true) => useQuery({ queryKey: keys.chapters(id), queryFn: () => api.chapters(id), enabled, staleTime: Infinity });
export const useProgress = (id: string) => useQuery({ queryKey: keys.progress(id), queryFn: () => api.progress(id), staleTime: 0, gcTime: 0 });

export const usePage = (id: string, n: number, enabled = true) =>
  useQuery({ queryKey: keys.page(id, n), queryFn: () => api.page(id, n), enabled: enabled && n >= 1, staleTime: Infinity, placeholderData: (p) => p });

export const useBookmarks = (id: string) => useQuery({ queryKey: keys.bookmarks(id), queryFn: () => api.bookmarks(id) });
export const useNotes = (id: string) => useQuery({ queryKey: keys.notes(id), queryFn: () => api.notes(id) });
export const useHighlights = (id: string) => useQuery({ queryKey: keys.highlights(id), queryFn: () => api.highlights(id) });
export const useChatHistory = (id: string) => useQuery({ queryKey: keys.chat(id), queryFn: () => api.chatHistory(id), staleTime: Infinity });

export function useDeleteBook() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.deleteBook(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["books"] }) });
}

export function useAnnotationMutations(id: string) {
  const qc = useQueryClient();
  const inval = (k: readonly unknown[]) => () => qc.invalidateQueries({ queryKey: k });
  return {
    addBookmark: useMutation({ mutationFn: (b: Parameters<typeof api.addBookmark>[1]) => api.addBookmark(id, b), onSuccess: inval(keys.bookmarks(id)) }),
    deleteBookmark: useMutation({ mutationFn: (i: number) => api.deleteBookmark(id, i), onSuccess: inval(keys.bookmarks(id)) }),
    addNote: useMutation({ mutationFn: (b: Parameters<typeof api.addNote>[1]) => api.addNote(id, b), onSuccess: inval(keys.notes(id)) }),
    updateNote: useMutation({ mutationFn: (v: { id: number; content: string }) => api.updateNote(id, v.id, v.content), onSuccess: inval(keys.notes(id)) }),
    deleteNote: useMutation({ mutationFn: (i: number) => api.deleteNote(id, i), onSuccess: inval(keys.notes(id)) }),
    addHighlight: useMutation({ mutationFn: (b: Parameters<typeof api.addHighlight>[1]) => api.addHighlight(id, b), onSuccess: inval(keys.highlights(id)) }),
    deleteHighlight: useMutation({ mutationFn: (i: number) => api.deleteHighlight(id, i), onSuccess: inval(keys.highlights(id)) }),
  };
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong.");
