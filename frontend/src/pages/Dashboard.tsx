import { ArrowRight, BookOpen, Headphones, Languages, Sparkles, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { BookCard, BookCardSkeleton, BookCover } from "@/components/BookCard";
import { Button, Card, EmptyState, ProgressRing, Skeleton } from "@/components/ui";
import { useBooks, useConfig, useDeleteBook } from "@/hooks/queries";
import { toast } from "@/stores/toasts";
import { pct, timeAgo } from "@/utils/format";

const STEPS = [
  { icon: Upload, title: "Upload a PDF", text: "Text is extracted page by page with chapters detected; scanned books can be OCR’d." },
  { icon: Headphones, title: "Listen with live highlighting", text: "Sentence-by-sentence narration that resumes exactly where you left off." },
  { icon: Languages, title: "Learn in English or Hinglish", text: "Explain any selection, page or chapter, or chat with the book — grounded in its pages." },
];

export default function Dashboard() {
  const { data, isPending, isError } = useBooks({ sort: "recent" });
  const { data: config } = useConfig();
  const del = useDeleteBook();
  const books = data?.items ?? [];
  const ready = books.filter((b) => b.status === "ready");
  const current = ready.find((b) => b.completion > 0 && b.completion < 1) ?? ready[0];
  const totalPages = books.reduce((n, b) => n + b.page_count, 0);
  const avg = ready.length ? ready.reduce((n, b) => n + b.completion, 0) / ready.length : 0;
  const stats = [{ label: "Books", value: String(data?.total ?? 0) }, { label: "Pages", value: totalPages.toLocaleString() }, { label: "Ready to read", value: String(ready.length) }, { label: "Avg. progress", value: pct(avg) }];

  return (
    <div className="space-y-10">
      <section className="mesh relative overflow-hidden rounded-3xl border border-line p-7 md:p-12">
        <div className="animate-float absolute -top-10 -right-10 h-56 w-56 rounded-full bg-accent-2/25 blur-3xl" />
        <div className="animate-float absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-accent/25 blur-3xl [animation-delay:-3s]" />
        <div className="relative max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3 py-1 text-xs font-medium text-muted backdrop-blur"><Sparkles className="h-3.5 w-3.5 text-accent" />Read · Listen · Understand</span>
          <h1 className="mt-5 text-4xl leading-[1.1] font-semibold tracking-tight md:text-5xl">Turn any PDF into an <span className="gradient-text">audiobook</span> and a patient tutor.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">Upload a book, follow along as it’s read aloud, and ask for explanations in English or natural Hinglish — always grounded in the actual pages.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/upload"><Button variant="primary" size="lg" icon={<Upload className="h-4 w-4" />}>Upload a PDF</Button></Link>
            {current && <Link to={`/read/${current.id}`}><Button size="lg" icon={<BookOpen className="h-4 w-4" />}>Continue reading</Button></Link>}
          </div>
        </div>
      </section>

      <section aria-label="Statistics" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s, i) => (
          <Card key={s.label} className="animate-fade-up p-4" style={{ animationDelay: `${i * 70}ms` }}>
            <p className="text-xs text-muted">{s.label}</p>
            {isPending ? <Skeleton className="mt-2 h-7 w-16" /> : <p className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</p>}
          </Card>
        ))}
      </section>

      {current && (
        <section aria-label="Continue reading">
          <h2 className="mb-3 text-lg font-semibold">Continue where you left off</h2>
          <Card className="hover-lift animate-fade-up flex flex-col gap-5 p-4 sm:flex-row sm:items-center">
            <BookCover book={current} className="w-28 shrink-0" />
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-xl font-semibold">{current.title}</h3>
              <p className="mt-1 text-sm text-muted">Page {current.current_page} of {current.page_count} · opened {timeAgo(current.last_opened_at ?? current.created_at)}</p>
            </div>
            <div className="flex items-center gap-4"><ProgressRing value={current.completion} size={56} /><Link to={`/read/${current.id}`}><Button variant="primary" icon={<ArrowRight className="h-4 w-4" />}>Resume</Button></Link></div>
          </Card>
        </section>
      )}

      <section aria-label="Recent books">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">Recent books</h2>{books.length > 0 && <Link to="/library" className="text-sm font-medium text-accent hover:underline">View library</Link>}</div>
        {isError ? <p className="text-sm text-muted">Could not load your books.</p> : isPending ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <BookCardSkeleton key={i} />)}</div>
        ) : books.length === 0 ? (
          <Card><EmptyState icon={<BookOpen className="h-6 w-6" />} title="Your library is empty" description="Upload your first PDF to start reading and listening." action={<Link to="/upload"><Button variant="primary">Upload a PDF</Button></Link>} /></Card>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{books.slice(0, 4).map((b, i) => <BookCard key={b.id} book={b} index={i} onDelete={(x) => del.mutate(x.id, { onSuccess: () => toast.success(`Deleted “${x.title}”`), onError: (e) => toast.error(e.message) })} />)}</div>
        )}
      </section>

      <section aria-label="How it works" className="grid gap-4 md:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <Card key={title} className="hover-lift animate-fade-up p-5" style={{ animationDelay: `${i * 90}ms` }}>
            <div className="gradient-bg mb-4 flex h-10 w-10 items-center justify-center rounded-xl text-white"><Icon className="h-5 w-5" /></div>
            <h3 className="font-semibold">{title}</h3><p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
          </Card>
        ))}
      </section>

      {config && !config.llm.configured && (
        <Card className="flex items-start gap-3 border-amber-500/30 bg-amber-500/5 p-4 text-sm"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /><p><strong>AI explanations are not configured.</strong> Reading and listening work now; add <code className="rounded bg-surface-2 px-1">BOOKVOX_LLM_API_KEY</code> and <code className="rounded bg-surface-2 px-1">BOOKVOX_LLM_MODEL</code> to the backend to enable explanations and chat. <Link to="/settings" className="font-medium text-accent hover:underline">See settings</Link></p></Card>
      )}
    </div>
  );
}
