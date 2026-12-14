import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Eraser, MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, IconButton, Modal, Skeleton } from "@/components/ui";
import { errorMessage, keys, useChatHistory } from "@/hooks/queries";
import { ApiError, api } from "@/services/api";
import { useReader } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { toast } from "@/stores/toasts";
import type { Book, ChatMessage, ExplainLanguage, SourceRef } from "@/types/api";
import { cn } from "@/utils/cn";
import { Markdown } from "@/utils/markdown";
import { NotConfigured } from "./ExplainTab";

export function ChatTab({ book, go }: { book: Book; go: (page: number, idx?: number) => void }) {
  const qc = useQueryClient();
  const { data: history, isPending } = useChatHistory(book.id);
  const { explainLanguage: language, explainMode: mode } = useSettings();
  const page = useReader((s) => s.page);
  const [draft, setDraft] = useState("");
  const [pendingQ, setPendingQ] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ q: string; message: string; code: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const send = useMutation({
    mutationFn: (v: { q: string; language?: ExplainLanguage }) => api.chat(book.id, { question: v.q, language: v.language ?? language, mode, current_page: page }),
    onMutate: (v) => { setPendingQ(v.q); setFailed(null); },
    onSuccess: (r, v) => {
      const t = Date.now();
      qc.setQueryData<ChatMessage[]>(keys.chat(book.id), (old = []) => [...old, { id: -t, role: "user", content: v.q, sources: null }, { id: -t - 1, role: "assistant", content: r.answer, sources: r.sources }]);
    },
    onError: (e, v) => setFailed({ q: v.q, message: errorMessage(e), code: e instanceof ApiError ? e.code : "" }),
    onSettled: () => setPendingQ(null),
  });

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [history?.length, pendingQ, failed]);

  const submit = (q: string, lang?: ExplainLanguage) => { const t = q.trim(); if (!t || send.isPending) return; setDraft(""); send.mutate({ q: t, language: lang }); };
  const suggestions: { q: string; lang?: ExplainLanguage }[] = [
    { q: "What is this chapter about?" }, { q: "What are the important concepts?" }, { q: `Explain page ${page}` }, { q: "Give me an example" },
    { q: "Explain this topic in simple Hinglish", lang: "hinglish" }, { q: "Summarize this chapter" },
  ];

  async function clear() {
    try { await api.clearChat(book.id); qc.setQueryData(keys.chat(book.id), []); setConfirmClear(false); toast.success("Conversation cleared"); } catch (e) { toast.error(errorMessage(e)); }
  }
  const sources = (s: SourceRef[] | null) => s && s.length > 0 && (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5"><span className="text-[11px] text-muted">Sources</span>
      {[...new Map(s.map((x) => [x.page, x])).values()].map((x) => <button key={x.page} title={x.snippet ?? undefined} onClick={() => go(x.page, x.paragraph_idx ?? undefined)} className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent transition hover:brightness-125">p.{x.page}</button>)}</div>
  );

  const messages = history ?? [];
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {isPending ? <Skeleton className="h-16" /> : messages.length === 0 && !pendingQ ? (
          <div className="animate-fade-up space-y-4 pt-4 text-center">
            <div className="gradient-bg mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-white"><MessageSquareText className="h-6 w-6" /></div>
            <div><h3 className="font-semibold">Ask this book anything</h3><p className="mx-auto mt-1 max-w-[16rem] text-xs leading-relaxed text-muted">Answers come from retrieved passages and cite their pages. Questions the book doesn’t cover are flagged.</p></div>
            <div className="flex flex-wrap justify-center gap-2">{suggestions.map((s) => <button key={s.q} onClick={() => submit(s.q, s.lang)} className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs transition hover:border-accent hover:text-accent">{s.q}</button>)}</div>
          </div>
        ) : null}
        {messages.map((m) => m.role === "user" ? (
          <div key={m.id} className="animate-slide-right flex justify-end"><p className="gradient-bg max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-white shadow-card">{m.content}</p></div>
        ) : (
          <div key={m.id} className="animate-slide-left"><div className="max-w-full rounded-2xl rounded-bl-md border border-line bg-surface p-4 shadow-card">
            <Markdown text={m.content} />
            {m.sources && m.sources.length === 0 && <Badge tone="warn" className="mt-3">Not found in the book</Badge>}
            {sources(m.sources)}
          </div></div>
        ))}
        {pendingQ && (<>
          <div className="animate-slide-right flex justify-end"><p className="gradient-bg max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-white">{pendingQ}</p></div>
          <div role="status" aria-label="Assistant is typing" className="flex w-16 gap-1 rounded-2xl rounded-bl-md border border-line bg-surface px-4 py-3">{[0, 1, 2].map((i) => <span key={i} className="animate-dot h-1.5 w-1.5 rounded-full bg-accent" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
        </>)}
        {failed && (failed.code === "llm_not_configured" ? <NotConfigured message={failed.message} /> : (
          <div role="alert" className="animate-fade-in rounded-2xl border border-red-500/30 bg-red-500/5 p-3 text-sm"><p className="text-red-500">{failed.message}</p><Button size="sm" className="mt-2" onClick={() => submit(failed.q)}>Retry</Button></div>
        ))}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); submit(draft); }} className="border-t border-line p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface-2 p-1.5 transition focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/10">
          <textarea aria-label="Ask a question about this book" rows={1} value={draft} placeholder="Ask about this book…" onChange={(e) => setDraft(e.target.value)} maxLength={2000}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(draft); } }} className="max-h-28 min-h-9 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm focus:outline-none" />
          <button type="submit" aria-label="Send" disabled={!draft.trim() || send.isPending} className={cn("gradient-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition active:scale-90 disabled:opacity-40")}><ArrowUp className="h-4 w-4" /></button>
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted"><span>{language === "hinglish" ? "Replying in Hinglish" : "Replying in English"} · {mode}</span>
          {messages.length > 0 && <IconButton size="sm" label="Clear conversation" onClick={() => setConfirmClear(true)}><Eraser className="h-3.5 w-3.5" /></IconButton>}</div>
      </form>
      <Modal open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear this conversation?" footer={<><Button variant="ghost" onClick={() => setConfirmClear(false)}>Cancel</Button><Button variant="danger" onClick={clear}>Clear</Button></>}>The chat history for this book will be deleted.</Modal>
    </div>
  );
}
