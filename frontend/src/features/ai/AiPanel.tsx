import { MessageSquareText, Sparkles } from "lucide-react";
import { Segmented } from "@/components/ui";
import type { Book } from "@/types/api";
import { useReader, type RightTab } from "@/stores/reader";
import { useSettings } from "@/stores/settings";
import { cn } from "@/utils/cn";
import { ChatTab } from "./ChatTab";
import { ExplainTab } from "./ExplainTab";

const TABS: { id: RightTab; label: string; icon: typeof Sparkles }[] = [{ id: "explain", label: "Explain", icon: Sparkles }, { id: "chat", label: "Book chat", icon: MessageSquareText }];

export function AiPanel({ book, go }: { book: Book; go: (page: number, idx?: number) => void }) {
  const tab = useReader((s) => s.rightTab);
  const openRight = useReader((s) => s.openRight);
  const { explainLanguage, explainMode, set } = useSettings();
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-line p-3">
        <div role="tablist" aria-label="AI tools" className="flex gap-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => openRight(id)} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all", tab === id ? "gradient-bg text-white shadow-[0_4px_14px_-4px_var(--accent)]" : "text-muted hover:text-fg")}><Icon className="h-3.5 w-3.5" />{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented size="sm" label="Explanation language" value={explainLanguage} onChange={(v) => set({ explainLanguage: v })} options={[{ value: "en", label: "English" }, { value: "hinglish", label: "Hinglish" }]} />
          <Segmented size="sm" label="Explanation depth" value={explainMode} onChange={(v) => set({ explainMode: v })} options={[{ value: "simple", label: "Simple" }, { value: "detailed", label: "Detailed" }, { value: "deep", label: "Deep" }]} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" key={tab}>
        <div className="animate-fade-in h-full">{tab === "explain" ? <ExplainTab book={book} /> : <ChatTab book={book} go={go} />}</div>
      </div>
    </div>
  );
}
