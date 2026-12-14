import { CheckCircle2, Cpu, Mic2, Moon, Palette, Play, PlugZap, ScanText, Sparkles, Sun, XCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge, Button, Card, Segmented } from "@/components/ui";
import { activeProvider } from "@/features/audio/player";
import { sampleFor } from "@/features/audio/voices";
import { errorMessage, useConfig } from "@/hooks/queries";
import { api } from "@/services/api";
import type { LlmTestResult } from "@/types/api";
import { useVoices } from "@/hooks/useVoices";
import { useSettings } from "@/stores/settings";
import { toast } from "@/stores/toasts";

const Section = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <Card className="animate-fade-up p-5 md:p-6"><h2 className="mb-5 flex items-center gap-2.5 text-base font-semibold"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">{icon}</span>{title}</h2><div className="space-y-5">{children}</div></Card>
);
const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{label}</p>{hint && <p className="mt-0.5 max-w-md text-xs text-muted">{hint}</p>}</div>{children}</div>
);
const Status = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <span className="flex items-center gap-2 text-sm">{ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-muted" />}{children}</span>
);

export default function Settings() {
  const s = useSettings();
  const { data: config } = useConfig();
  const { voices, available } = useVoices();
  const serverOk = config?.tts.configured ?? false;
  const [test, setTest] = useState<{ busy: boolean; result?: LlmTestResult; error?: string }>({ busy: false });
  async function runTest() {
    setTest({ busy: true });
    try { setTest({ busy: false, result: await api.testLlm() }); } catch (e) { setTest({ busy: false, error: errorMessage(e) }); }
  }
  const lang = "en";
  const voiceId = s.voiceByLang[lang];

  function preview() {
    const p = activeProvider();
    if (!p.isAvailable()) return toast.error("This voice provider is not available.");
    p.speak(sampleFor(lang), { voiceId, lang, rate: s.rate }, { onEnd: () => {}, onError: (e) => toast.error(e.message) });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header><h1 className="text-3xl font-semibold tracking-tight">Settings</h1><p className="mt-1 text-sm text-muted">Stored in this browser. Server configuration lives in the backend’s environment.</p></header>

      <Section icon={<Palette className="h-4 w-4" />} title="Appearance">
        <Row label="Theme"><Segmented label="Theme" value={s.theme} onChange={(v) => s.set({ theme: v })} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} /></Row>
        <Row label="Reading text size" hint="Used in the text reading view."><div className="flex items-center gap-3">{s.theme === "dark" ? <Moon className="h-4 w-4 text-muted" /> : <Sun className="h-4 w-4 text-muted" />}<input type="range" aria-label="Reading text size" min={15} max={26} value={s.textSize} onChange={(e) => s.set({ textSize: Number(e.target.value) })} className="accent-[var(--accent)]" /><span className="w-10 text-right text-sm tabular-nums">{s.textSize}px</span></div></Row>
        <Row label="Default reading view"><Segmented label="Default view" value={s.readingView} onChange={(v) => s.set({ readingView: v })} options={[{ value: "text", label: "Text" }, { value: "pdf", label: "PDF page" }]} /></Row>
      </Section>

      <Section icon={<Mic2 className="h-4 w-4" />} title="Narration">
        <Row label="Voice provider" hint="Browser voices are free and offline-capable but are the operating system’s voices, not neural voices. Neural voices need a provider configured on the server.">
          <Segmented label="Voice provider" value={s.ttsProvider} onChange={(v) => { if (v === "server" && !serverOk) return toast.info("No neural TTS provider is configured on the server."); s.set({ ttsProvider: v }); }} options={[{ value: "browser", label: "Browser" }, { value: "server", label: serverOk ? "Neural" : "Neural (off)" }]} />
        </Row>
        <Row label="Default speed"><div className="flex items-center gap-3"><input type="range" aria-label="Default speed" min={0.75} max={2} step={0.25} value={s.rate} onChange={(e) => s.set({ rate: Number(e.target.value) })} className="accent-[var(--accent)]" /><span className="w-12 text-right text-sm tabular-nums">{s.rate}×</span></div></Row>
        <Row label="English voice" hint={available ? `${voices.length} voice${voices.length === 1 ? "" : "s"} available. Each book picks a voice matching its own language automatically.` : "Speech is not available in this browser or provider."}>
          <div className="flex items-center gap-2">
            <select aria-label="English voice" value={voiceId ?? ""} onChange={(e) => s.setVoice(lang, e.target.value)} disabled={!available} className="h-10 max-w-[14rem] rounded-xl border border-line bg-surface-2 px-3 text-sm">
              <option value="">Automatic</option>
              {voices.filter((v) => v.lang.toLowerCase().startsWith("en") || v.lang === "und").map((v) => <option key={v.id} value={v.id}>{v.name} ({v.lang})</option>)}
            </select>
            <Button size="md" icon={<Play className="h-4 w-4" />} onClick={preview} disabled={!available}>Preview</Button>
          </div>
        </Row>
        <Row label="Follow narration" hint="Automatically turn pages to keep up with the voice."><input type="checkbox" role="switch" aria-label="Follow narration" checked={s.followAudio} onChange={(e) => s.set({ followAudio: e.target.checked })} className="h-5 w-9 cursor-pointer accent-[var(--accent)]" /></Row>
      </Section>

      <Section icon={<Sparkles className="h-4 w-4" />} title="AI explanations">
        <Row label="Default language" hint="Hinglish is conversational Hindi in Roman script with English technical terms."><Segmented label="Explanation language" value={s.explainLanguage} onChange={(v) => s.set({ explainLanguage: v })} options={[{ value: "en", label: "English" }, { value: "hinglish", label: "Hinglish" }]} /></Row>
        <Row label="Default depth"><Segmented label="Explanation depth" value={s.explainMode} onChange={(v) => s.set({ explainMode: v })} options={[{ value: "simple", label: "Simple" }, { value: "detailed", label: "Detailed" }, { value: "deep", label: "Deep" }]} /></Row>
      </Section>

      <Section icon={<Cpu className="h-4 w-4" />} title="Server status">
        {!config ? <p className="text-sm text-muted">Server not reachable.</p> : (<>
          <Row label="AI provider"><Status ok={config.llm.configured}>{config.llm.configured ? <>{config.llm.provider} · <code className="text-xs">{config.llm.model}</code></> : "Not configured"}</Status></Row>
          {!config.llm.configured && <p className="rounded-xl bg-surface-2 p-3 text-xs leading-relaxed break-words text-muted">Add to <code>backend/.env</code> then restart: <code>BOOKVOX_LLM_API_KEY=…</code> and <code>BOOKVOX_LLM_MODEL=…</code> (OpenAI-compatible endpoints such as OpenAI, OpenRouter, Groq or a local Ollama also need <code>BOOKVOX_LLM_BASE_URL</code>; set <code>BOOKVOX_LLM_PROVIDER=anthropic</code> for Anthropic).{config.llm.missing && config.llm.missing.length > 0 && <strong className="mt-2 block text-amber-600 dark:text-amber-400" data-testid="llm-missing">Still missing: {config.llm.missing.join(", ")}</strong>}</p>}
          <Row label="Test the AI connection" hint="Sends one tiny real request so key, model id and credit problems show up here.">
            <Button icon={<PlugZap className="h-4 w-4" />} loading={test.busy} onClick={runTest}>Test connection</Button>
          </Row>
          {test.error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-xs text-red-500">{test.error}</p>}
          {test.result && (test.result.ok
            ? <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4 shrink-0" />Working — {test.result.model} replied.</p>
            : <div role="alert" className="space-y-1 rounded-xl bg-red-500/10 p-3 text-xs text-red-500"><p className="font-medium">{test.result.message}</p>{test.result.details?.provider_message && <p className="text-red-500/80">Provider said: {test.result.details.provider_message}</p>}</div>)}
          <Row label="Neural TTS"><Status ok={serverOk}>{serverOk ? `${config.tts.provider} · ${config.tts.voices.length} voices` : "Not configured (browser voices in use)"}</Status></Row>
          {serverOk && <Row label="Neural language support"><span className="text-sm text-muted">{config.tts.languages?.join(", ") ?? "Not declared by operator — not assumed"}</span></Row>}
          <Row label="OCR (Tesseract)"><Status ok={config.ocr.available}>{config.ocr.available ? <><ScanText className="mr-1 inline h-3.5 w-3.5" />{config.ocr.languages.length} languages</> : "Not installed"}</Status></Row>
          <Row label="Upload limits"><Badge>{config.upload.max_mb} MB · {config.upload.max_pages} pages</Badge></Row>
        </>)}
      </Section>
    </div>
  );
}
