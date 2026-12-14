import type {
  AppConfig, Book, BookList, Bookmark, Chapter, ChatMessage, ChatRequest, ChatResponse, ExplainRequest, ExplainResponse,
  Highlight, LlmTestResult, Note, Page, PagesResult, Paragraph, Progress, SearchResult, SummarizeRequest, UploadResult,
} from "@/types/api";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

export const API_BASE = (import.meta.env?.VITE_API_BASE as string | undefined) ?? "";

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    const e = body?.error;
    if (e) return new ApiError(res.status, e.code ?? "error", e.message ?? res.statusText, e.details);
  } catch { /* non-JSON error body */ }
  return new ApiError(res.status, "http_error", res.statusText || `Request failed (${res.status})`);
}

export async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, "network_error", "Cannot reach the BookVox server. Is the backend running?");
  }
  if (!res.ok) throw await parseError(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const b = (id: string) => `/api/books/${id}`;

export const api = {
  config: () => request<AppConfig>("/api/config"),
  health: () => request<{ status: string }>("/api/health"),
  testLlm: () => request<LlmTestResult>("/api/llm/test", { method: "POST" }),
  books: (p: { q?: string; sort?: string; status?: string; page?: number; page_size?: number } = {}) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
    return request<BookList>(`/api/books?${qs}`);
  },
  book: (id: string) => request<Book>(b(id)),
  deleteBook: (id: string) => request<void>(b(id), { method: "DELETE" }),
  fileUrl: (id: string) => `${API_BASE}${b(id)}/file`,
  pages: (id: string, start: number, limit = 10) => request<PagesResult>(`${b(id)}/pages?start=${start}&limit=${limit}`),
  page: async (id: string, n: number): Promise<Page> => (await api.pages(id, n, 1)).pages[0] ?? { number: n, paragraphs: [] },
  paragraph: (id: string, idx: number) => request<Paragraph>(`${b(id)}/paragraphs/${idx}`),
  chapters: (id: string) => request<Chapter[]>(`${b(id)}/chapters`),
  search: (id: string, q: string, offset = 0) =>
    request<SearchResult>(`${b(id)}/search?q=${encodeURIComponent(q)}&offset=${offset}`),
  runOcr: (id: string, lang: string) => request<Book>(`${b(id)}/ocr`, { method: "POST", json: { lang } }),
  progress: (id: string) => request<Progress>(`${b(id)}/progress`),
  saveProgress: (id: string, body: Partial<Pick<Progress, "current_page" | "audio_idx" | "audio_chunk">>) =>
    request<Progress>(`${b(id)}/progress`, { method: "PUT", json: body }),

  bookmarks: (id: string) => request<Bookmark[]>(`${b(id)}/bookmarks`),
  addBookmark: (id: string, body: { page_number: number; paragraph_idx?: number | null; label?: string }) =>
    request<Bookmark>(`${b(id)}/bookmarks`, { method: "POST", json: body }),
  deleteBookmark: (id: string, itemId: number) => request<void>(`${b(id)}/bookmarks/${itemId}`, { method: "DELETE" }),
  notes: (id: string) => request<Note[]>(`${b(id)}/notes`),
  addNote: (id: string, body: { page_number: number; paragraph_idx?: number | null; quote?: string | null; content: string }) =>
    request<Note>(`${b(id)}/notes`, { method: "POST", json: body }),
  updateNote: (id: string, itemId: number, content: string) =>
    request<Note>(`${b(id)}/notes/${itemId}`, { method: "PUT", json: { content } }),
  deleteNote: (id: string, itemId: number) => request<void>(`${b(id)}/notes/${itemId}`, { method: "DELETE" }),
  highlights: (id: string) => request<Highlight[]>(`${b(id)}/highlights`),
  addHighlight: (id: string, body: { page_number: number; paragraph_idx?: number | null; text: string; color?: string }) =>
    request<Highlight>(`${b(id)}/highlights`, { method: "POST", json: body }),
  deleteHighlight: (id: string, itemId: number) => request<void>(`${b(id)}/highlights/${itemId}`, { method: "DELETE" }),

  explain: (id: string, body: ExplainRequest) => request<ExplainResponse>(`${b(id)}/explain`, { method: "POST", json: body }),
  summarize: (id: string, body: SummarizeRequest) => request<ExplainResponse>(`${b(id)}/summarize`, { method: "POST", json: body }),
  chat: (id: string, body: ChatRequest) => request<ChatResponse>(`${b(id)}/chat`, { method: "POST", json: body }),
  chatHistory: (id: string) => request<ChatMessage[]>(`${b(id)}/chat/history`),
  clearChat: (id: string) => request<void>(`${b(id)}/chat/history`, { method: "DELETE" }),

  synthesize: async (text: string, voice: string | undefined, speed = 1): Promise<Blob> => {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/api/tts/synthesize`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice, speed }),
      });
    } catch {
      throw new ApiError(0, "network_error", "Cannot reach the BookVox server.");
    }
    if (!res.ok) throw await parseError(res);
    return res.blob();
  },
};

/** Upload with real progress events (fetch cannot report upload progress). */
export function uploadBook(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/books/upload`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "network_error", "Upload failed: cannot reach the server."));
    xhr.onabort = () => reject(new ApiError(0, "aborted", "Upload cancelled."));
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as UploadResult);
      const e = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
      reject(new ApiError(xhr.status, e?.code ?? "http_error", e?.message ?? `Upload failed (${xhr.status})`, e?.details));
    };
    signal?.addEventListener("abort", () => xhr.abort());
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}
