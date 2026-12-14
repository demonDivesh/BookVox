export type BookStatus = "queued" | "processing" | "ready" | "needs_ocr" | "failed";
export type ExplainLanguage = "en" | "hinglish";
export type ExplainMode = "simple" | "detailed" | "deep";
export type ExplainAction = "explain" | "simplify" | "examples" | "revision_notes";

export interface Book {
  id: string; title: string; filename: string; size_bytes: number; page_count: number;
  status: BookStatus; status_detail: string | null; processed_pages: number;
  language: string | null; ocr_used: boolean; scanned_pages: number; current_page: number;
  completion: number; created_at: string; last_opened_at: string | null;
}
export interface BookList { items: Book[]; total: number; page: number; page_size: number }
export interface UploadResult { book: Book; duplicate: boolean }

export interface Paragraph { idx: number; page: number; kind: "body" | "heading"; text: string; narration: [number, number][] }
export interface Page { number: number; paragraphs: Paragraph[] }
export interface PagesResult { book_id: string; page_count: number; start: number; limit: number; pages: Page[] }
export interface Chapter { id: number; order: number; title: string; level: number; start_page: number; start_idx: number; end_idx: number }
export interface SearchHit { paragraph_idx: number; page: number; snippet: string }
export interface SearchResult { query: string; total: number; limit: number; offset: number; hits: SearchHit[] }
export interface Progress { current_page: number; max_page: number; completion: number; audio_idx: number; audio_chunk: number }

export interface Bookmark { id: number; page_number: number; paragraph_idx: number | null; label: string; created_at: string }
export interface Note { id: number; page_number: number; paragraph_idx: number | null; quote: string | null; content: string; created_at: string; updated_at: string }
export interface Highlight { id: number; page_number: number; paragraph_idx: number | null; text: string; color: string; created_at: string }

export interface SourceRef { page: number; paragraph_idx?: number | null; snippet?: string | null }
export interface ExplainRequest {
  scope: "selection" | "paragraph" | "page" | "chapter";
  text?: string; paragraph_idx?: number; page?: number; chapter_id?: number;
  language: ExplainLanguage; mode: ExplainMode; action: ExplainAction; refresh?: boolean;
}
export interface ExplainResponse {
  text: string; cached: boolean; language: ExplainLanguage; mode: ExplainMode; action: string; scope: string;
  condensed: boolean; sources: SourceRef[]; model: string;
}
export interface SummarizeRequest {
  scope: "chapter" | "pages" | "book"; chapter_id?: number; page_start?: number; page_end?: number;
  style: "summary" | "revision_notes"; language: ExplainLanguage; mode: ExplainMode; refresh?: boolean;
}
export interface ChatRequest { question: string; language: ExplainLanguage; mode: ExplainMode; current_page?: number }
export interface ChatResponse { answer: string; sources: SourceRef[]; grounded: boolean; model: string }
export interface ChatMessage { id: number; role: "user" | "assistant"; content: string; sources: SourceRef[] | null }

export interface AppConfig {
  llm: { configured: boolean; provider: string; model: string | null; missing?: string[] };
  tts: { provider: string; configured: boolean; voices: string[]; languages: string[] | null };
  ocr: { available: boolean; languages: string[] };
  upload: { max_mb: number; max_pages: number };
  explanation: { languages: string[]; modes: string[] };
}

export interface LlmTestResult { ok: boolean; provider: string; model: string | null; reply?: string; code?: string; message?: string; details?: { provider_message?: string; missing?: string[] } | null }
