import { useMutation } from "@tanstack/react-query";
import { BookText, Copy, Languages, Layers, ListChecks, Lightbulb, RefreshCw, Sparkles, StickyNote, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, ErrorState, Skeleton } from "@/components/ui";
import { usePlayerStore } from "@/features/audio/player";
import { errorMessage, useAnnotationMutations, useChapters } from "@/hooks/queries";
import { ApiError, api } from "@/services/api";
import { useReader, type ExplainTarget } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { toast } from "@/stores/toasts";
import type { Book, ExplainAction, ExplainResponse } from "@/types/api";
import { chapterForPage } from "@/utils/chapters";
import { clip } from "@/utils/format";
import { Markdown } from "@/utils/markdown";

const ACTIONS: { id: ExplainAction; label: string; icon: typeof Wand2 }[] = [
  { id: "explain", label: "Explain", icon: Wand2 }, { id: "simplify", label: "Simplify", icon: Layers },
  { id: "examples", label: "Examples", icon: Lightbulb }, { id: "revision_notes", label: "Revision notes", icon: ListChecks },
];
const ACTION_LABEL: Record<string, string> = { explain: "Explanation", simplify: "Simplified", examples: "Examples", revision_notes: "Revision notes", summary: "Summary" };

export function NotConfigured({ message }: { message?: string }) {
  return (
    <div role="alert" className="animate-fade-up rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold"><Sparkles className="h-4 w-4 shrink-0 text-amber-500" />AI isn’t configured yet</p>
      {message && <p className="mt-2 text-xs font-medium text-amber-600 dark:text-amber-400">{message}</p>}
      <p className="mt-2 text-xs leading-relaxed text-muted">Reading and listening work without it. To enable explanations and chat, add these to <code>backend/.env</code> and restart the backend:</p>
      <pre className="mt-2 rounded-lg bg-surface-2 p-2.5 text-[11px] leading-relaxed break-all whitespace-pre-wrap">{`BOOKVOX_LLM_API_KEY=your-key\nBOOKVOX_LLM_MODEL=model-id\n# OpenRouter / other providers:\nBOOKVOX_LLM_BASE_URL=https://openrouter.ai/api/v1`}</pre>
      <p className="mt-2 text-xs text-muted">Then open <Link to="/settings" className="font-medium text-accent hover:underline">Settings → Test connection</Link> to verify it.</p>
    </div>
  );
}

export function ExplainTab({ book }: { book: Book }) {
  const { explainLanguage: language, explainMode: mode, set } = useSettings();
  const page = useReader((s) => s.page);
  const target = useReader((s) => s.target);
  const setTarget = useReader((s) => s.setTarget);
  const autoRun = useReader((s) => s.autoRun);
  const narrated = usePlayerStore((s) => s.paragraph);
  const { data: chapters = [] } = useChapters(book.id);
  const { addNote } = useAnnotationMutations(book.id);
  const [action, setAction] = useState<ExplainAction>("explain");
  const [result, setResult] = useState<(ExplainResponse & { label: string; page: number }) | null>(null);

  const mutation = useMutation({
    mutationFn: async (v: { t: ExplainTarget; action: ExplainAction; refresh?: boolean; language?: typeof language; summary?: "summary" | "revision_notes" | "book" }) => {
      const lang = v.language ?? language;
      if (v.summary) {
        const body = { language: lang, mode, refresh: v.refresh, style: v.summary === "revision_notes" ? "revision_notes" as const : "summary" as const };
        if (v.t.scope === "chapter" && v.summary !== "book") return api.summarize(book.id, { ...body, scope: "chapter", chapter_id: v.t.chapter_id });
        return api.summarize(book.id, { ...body, scope: "book" });
      }
      return api.explain(book.id, { scope: v.t.scope, text: v.t.text, paragraph_idx: v.t.paragraph_idx, page: v.t.page, chapter_id: v.t.chapter_id, language: lang, mode, action: v.action, refresh: v.refresh });
    },
    onSuccess: (r, v) => setResult({ ...r, label: v.t.label ?? v.t.scope, page: v.t.page ?? page }),
  });
  const run = (t: ExplainTarget, a: ExplainAction = action, extra: { refresh?: boolean; language?: typeof language; summary?: "summary" | "revision_notes" | "book" } = {}) => mutation.mutate({ t, action: a, ...extra });

  useEffect(() => {
    const t = useReader.getState().target;
    if (autoRun > 0 && t) { setAction("explain"); mutation.mutate({ t, action: "explain" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);

  const chapter = chapterForPage(chapters, page);
  const choose = (t: ExplainTarget) => { setTarget(t); run(t); };
  const err = mutation.error;
  const notConfigured = err instanceof ApiError && err.code === "llm_not_configured";
  const other = language === "en" ? "hinglish" : "en";

  return (
    <div className="space-y-4 p-4">
      <section aria-label="What to explain">
        <p className="mb-2 text-[11px] font-semibold tracking-wider text-muted uppercase">What to explain</p>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!narrated} icon={<BookText className="h-3.5 w-3.5" />} onClick={() => narrated && choose({ scope: "paragraph", paragraph_idx: narrated.idx, page: narrated.page, label: narrated.text })}>Current paragraph</Button>
          <Button size="sm" icon={<BookText className="h-3.5 w-3.5" />} onClick={() => choose({ scope: "page", page, label: `Page ${page}` })}>This page</Button>
          <Button size="sm" disabled={!chapter} className="col-span-2" icon={<Layers className="h-3.5 w-3.5" />} onClick={() => chapter && choose({ scope: "chapter", chapter_id: chapter.id, page, label: chapter.title })}>This chapter{chapter ? ` — ${clip(chapter.title, 28)}` : ""}</Button>
        </div>
        <p className="mt-2 text-[11px] text-muted">Or select any text in the book and choose <strong>Explain</strong>.</p>
      </section>

      {target && (
        <section aria-label="Selected target" className="animate-scale-in rounded-xl border border-line bg-surface-2 p-3">
          <div className="mb-1.5 flex items-center justify-between"><Badge tone="accent">{target.scope}</Badge><button className="text-[11px] text-muted hover:text-fg" onClick={() => setTarget(null)}>Clear</button></div>
          <p className="line-clamp-3 text-xs leading-relaxed text-fg/80">{target.label ?? target.text}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {ACTIONS.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => { setAction(id); run(target, id); }} disabled={mutation.isPending} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium transition hover:border-accent hover:text-accent disabled:opacity-50"><Icon className="h-3.5 w-3.5" />{label}</button>
            ))}
          </div>
        </section>
      )}

      {chapter && (
        <section aria-label="Summaries" className="flex flex-wrap gap-1.5">
          <button disabled={mutation.isPending} onClick={() => run({ scope: "chapter", chapter_id: chapter.id, label: chapter.title }, "explain", { summary: "summary" })} className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent transition hover:brightness-110 disabled:opacity-50">Summarize chapter</button>
          <button disabled={mutation.isPending} onClick={() => run({ scope: "chapter", chapter_id: chapter.id, label: chapter.title }, "explain", { summary: "revision_notes" })} className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent transition hover:brightness-110 disabled:opacity-50">Chapter revision notes</button>
          <button disabled={mutation.isPending} onClick={() => run({ scope: "chapter", label: "Whole book" }, "explain", { summary: "book" })} className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent transition hover:brightness-110 disabled:opacity-50">Book overview</button>
        </section>
      )}

      {mutation.isPending && (
        <div role="status" aria-live="polite" className="animate-fade-in space-y-3 rounded-2xl border border-line p-4">
          <p className="flex items-center gap-2 text-xs font-medium text-accent">Thinking{[0, 1, 2].map((i) => <span key={i} className="animate-dot h-1 w-1 rounded-full bg-accent" style={{ animationDelay: `${i * 0.15}s` }} />)}</p>
          <Skeleton className="h-3 w-11/12" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-4/5" /><Skeleton className="h-3 w-9/12" />
        </div>
      )}
      {notConfigured ? <NotConfigured message={err.message} /> : err && !mutation.isPending ? <ErrorState title="Couldn’t get an explanation" message={errorMessage(err)} onRetry={() => mutation.variables && mutation.mutate(mutation.variables)} /> : null}

      {result && !mutation.isPending && !err && (
        <article aria-label="AI explanation" className="animate-fade-up rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">{ACTION_LABEL[result.action] ?? result.action}</Badge><Badge>{result.language === "hinglish" ? "Hinglish" : "English"}</Badge><Badge>{result.mode}</Badge>
            {result.cached && <Badge tone="success">Cached</Badge>}
          </div>
          <p className="mb-2 line-clamp-1 text-xs text-muted">{result.label}</p>
          <Markdown text={result.text} />
          {result.condensed && <p className="mt-3 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-600 dark:text-amber-400">Based on a condensed sample of a long passage, not every paragraph.</p>}
          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-3">
            <Button size="sm" variant="ghost" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => void navigator.clipboard?.writeText(result.text).then(() => toast.success("Copied"))}>Copy</Button>
            <Button size="sm" variant="ghost" icon={<StickyNote className="h-3.5 w-3.5" />} onClick={() => addNote.mutate({ page_number: Math.min(Math.max(result.page, 1), book.page_count), quote: result.label.slice(0, 300), content: result.text.slice(0, 9000) }, { onSuccess: () => toast.success("Saved as note"), onError: (e) => toast.error(errorMessage(e)) })}>Save as note</Button>
            <Button size="sm" variant="ghost" icon={<Languages className="h-3.5 w-3.5" />} onClick={() => { set({ explainLanguage: other }); if (mutation.variables) run(mutation.variables.t, mutation.variables.action, { language: other, summary: mutation.variables.summary }); }}>In {other === "en" ? "English" : "Hinglish"}</Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => mutation.variables && run(mutation.variables.t, mutation.variables.action, { refresh: true, summary: mutation.variables.summary })}>Regenerate</Button>
          </div>
        </article>
      )}

      {!result && !mutation.isPending && !err && !target && (
        <div className="rounded-2xl border border-dashed border-line p-5 text-center text-xs leading-relaxed text-muted"><Sparkles className="mx-auto mb-2 h-5 w-5 text-accent" />Pick something above, hover a paragraph and press <strong>✨</strong>, or select text to get an explanation in <strong>English</strong> or <strong>Hinglish</strong>.</div>
      )}
    </div>
  );
}
