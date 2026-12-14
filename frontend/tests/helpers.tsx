import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import type { AppConfig, Book, Chapter, Page } from "@/types/api";

export interface Call { method: string; path: string; query: URLSearchParams; body: unknown }
type Handler = unknown | ((c: Call) => unknown | Promise<unknown>);
type Route = [string, RegExp, Handler];

export class HttpError {
  constructor(public status: number, public code: string, public message: string) {}
}

/** Stubs fetch with a route table so the real API client is exercised end to end. */
export function mockApi(routes: Record<string, Handler>) {
  const table: Route[] = Object.entries(routes).map(([k, h]) => {
    const [method, pattern] = k.split(" ");
    return [method, new RegExp(`^${pattern.replace(/:\w+/g, "[^/]+")}$`), h];
  });
  const calls: Call[] = [];
  const impl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://localhost");
    const method = (init.method ?? "GET").toUpperCase();
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    const call: Call = { method, path: url.pathname, query: url.searchParams, body };
    calls.push(call);
    const route = table.find(([m, re]) => m === method && re.test(url.pathname));
    if (!route) return new Response(JSON.stringify({ error: { code: "not_mocked", message: `No mock for ${method} ${url.pathname}` } }), { status: 599 });
    const out = typeof route[2] === "function" ? await (route[2] as (c: Call) => unknown)(call) : route[2];
    if (out instanceof HttpError) return new Response(JSON.stringify({ error: { code: out.code, message: out.message, details: null } }), { status: out.status });
    if (out === undefined) return new Response(null, { status: 204 });
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  vi.stubGlobal("fetch", vi.fn(impl));
  return { calls, find: (method: string, re: RegExp) => calls.filter((c) => c.method === method && re.test(c.path)) };
}

export function renderWith(ui: ReactElement, { route = "/" }: { route?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnWindowFocus: false }, mutations: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter></QueryClientProvider>) };
}

export const makeBook = (over: Partial<Book> = {}): Book => ({
  id: "b1", title: "Biology Primer", filename: "primer.pdf", size_bytes: 120000, page_count: 3, status: "ready", status_detail: null,
  processed_pages: 3, language: "en", ocr_used: false, scanned_pages: 0, current_page: 1, completion: 0, created_at: "2026-01-01T00:00:00Z", last_opened_at: null, ...over,
});

export const config = (over: Partial<AppConfig> = {}): AppConfig => ({
  llm: { configured: true, provider: "openai_compatible", model: "test-model" }, tts: { provider: "none", configured: false, voices: [], languages: null },
  ocr: { available: true, languages: ["eng", "hin"] }, upload: { max_mb: 100, max_pages: 3000 }, explanation: { languages: ["en", "hinglish"], modes: ["simple", "detailed", "deep"] }, ...over,
});

const para = (idx: number, page: number, text: string, kind: "body" | "heading" = "body") => {
  const narration: [number, number][] = []; let pos = 0;
  for (const s of text.split(/(?<=\.)\s+/)) { narration.push([text.indexOf(s, pos), text.indexOf(s, pos) + s.length]); pos = text.indexOf(s, pos) + s.length; }
  return { idx, page, kind, text, narration };
};
export const PAGES: Record<number, Page> = {
  1: { number: 1, paragraphs: [para(0, 1, "Chapter 1: Photosynthesis", "heading"), para(1, 1, "Photosynthesis converts light energy into chemical energy. Plants absorb sunlight using chlorophyll.")] },
  2: { number: 2, paragraphs: [para(2, 2, "Cellular respiration releases the energy stored in glucose. Mitochondria are the main site.")] },
  3: { number: 3, paragraphs: [] },
};
export const CHAPTERS: Chapter[] = [
  { id: 1, order: 0, title: "Chapter 1: Photosynthesis", level: 1, start_page: 1, start_idx: 0, end_idx: 1 },
  { id: 2, order: 1, title: "Chapter 2: Respiration", level: 1, start_page: 2, start_idx: 2, end_idx: 2 },
];
export const pagesRoute = (c: Call) => { const n = Number(c.query.get("start")); return { book_id: "b1", page_count: 3, start: n, limit: 1, pages: PAGES[n] ? [PAGES[n]] : [] }; };
