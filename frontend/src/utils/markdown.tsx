import type { ReactNode } from "react";

/** Tiny safe renderer for the subset of markdown the AI returns (no raw HTML is ever injected). */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|\[p\.[\d\-–, p.]+\])/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const key = `${keyBase}-${i++}`;
    if (t.startsWith("**")) out.push(<strong key={key} className="font-semibold text-fg">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={key} className="rounded bg-surface-2 px-1 py-0.5 text-[0.85em]">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[p.")) out.push(<span key={key} className="mx-0.5 rounded-md bg-accent-soft px-1.5 py-0.5 text-[0.75em] font-medium text-accent">{t.slice(1, -1)}</span>);
    else out.push(<em key={key}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={`l${blocks.length}`} className={`my-2 space-y-1 pl-5 ${list.ordered ? "list-decimal" : "list-disc"} marker:text-accent`}>
        {list.items.map((it, i) => <li key={i}>{inline(it, `li${blocks.length}-${i}`)}</li>)}
      </Tag>,
    );
    list = null;
  };
  lines.forEach((raw, n) => {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line), num = /^\s*\d+[.)]\s+(.*)$/.exec(line), head = /^(#{1,4})\s+(.*)$/.exec(line);
    if (bullet || num) {
      const ordered = !!num;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1]);
      return;
    }
    flush();
    if (!line.trim()) return;
    if (head) blocks.push(<h4 key={n} className="mt-4 mb-1 text-sm font-semibold text-fg">{inline(head[2], `h${n}`)}</h4>);
    else if (/^\*\*[^*]+\*\*:?$/.test(line.trim()))
      blocks.push(<h4 key={n} className="mt-4 mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-accent"><span className="h-px w-3 bg-accent/60" />{line.trim().replace(/\*\*/g, "").replace(/:$/, "")}</h4>);
    else blocks.push(<p key={n} className="my-1.5">{inline(line, `p${n}`)}</p>);
  });
  flush();
  return <div className="text-[13.5px] leading-relaxed text-fg/90">{blocks}</div>;
}
