import { AlertTriangle, Check, Info, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useToasts } from "@/stores/toasts";
import { cn } from "@/utils/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";
const VARIANTS: Record<Variant, string> = {
  primary: "gradient-bg text-white shadow-[0_6px_20px_-6px_var(--accent)] hover:brightness-110 active:scale-[.97]",
  secondary: "bg-surface-2 text-fg border border-line hover:border-accent/50 hover:bg-accent-soft active:scale-[.97]",
  ghost: "text-muted hover:text-fg hover:bg-surface-2 active:scale-[.97]",
  danger: "bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500/20 active:scale-[.97]",
};
const SIZES: Record<Size, string> = { sm: "h-8 px-3 text-xs gap-1.5", md: "h-10 px-4 text-sm gap-2", lg: "h-12 px-6 text-[15px] gap-2" };

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode }
export function Button({ variant = "secondary", size = "md", loading, icon, className, children, disabled, ...p }: BtnProps) {
  return (
    <button disabled={disabled || loading} className={cn("inline-flex items-center justify-center rounded-xl font-medium transition-all duration-200 disabled:pointer-events-none disabled:opacity-50", VARIANTS[variant], SIZES[size], className)} {...p}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

interface IconBtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { label: string; active?: boolean; size?: "sm" | "md" }
export function IconButton({ label, active, size = "md", className, children, ...p }: IconBtnProps) {
  return (
    <button aria-label={label} title={label} aria-pressed={active} className={cn("inline-flex shrink-0 items-center justify-center rounded-xl transition-all duration-200 active:scale-90 disabled:pointer-events-none disabled:opacity-40", size === "sm" ? "h-8 w-8" : "h-10 w-10", active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg", className)} {...p}>
      {children}
    </button>
  );
}

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("rounded-2xl border border-line bg-surface shadow-card", className)} {...p} />;

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "accent" | "success" | "warn" | "danger"; children: ReactNode; className?: string }) {
  const tones = { neutral: "bg-surface-2 text-muted", accent: "bg-accent-soft text-accent", success: "bg-emerald-500/12 text-emerald-500", warn: "bg-amber-500/12 text-amber-500", danger: "bg-red-500/12 text-red-500" };
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>;
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 aria-label="Loading" className={cn("h-5 w-5 animate-spin text-accent", className)} />;
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton rounded-xl", className)} />;

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="animate-fade-up flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="relative">
        <div className="absolute inset-0 animate-glow rounded-full bg-accent/25 blur-xl" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-surface text-accent">{icon}</div>
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry, title = "Something went wrong" }: { message: string; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="animate-fade-in flex flex-col items-center gap-3 px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-500"><AlertTriangle className="h-6 w-6" /></div>
      <h3 className="font-semibold">{title}</h3>
      <p className="max-w-md text-sm text-muted">{message}</p>
      {onRetry && <Button onClick={onRetry} size="sm">Try again</Button>}
    </div>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} className={cn("h-1.5 overflow-hidden rounded-full bg-surface-2", className)}>
      <div className="gradient-bg h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${Math.min(Math.max(value, 0), 1) * 100}%` }} />
    </div>
  );
}

export function ProgressRing({ value, size = 44, stroke = 4, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.min(Math.max(value, 0), 1);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${Math.round(v * 100)}% complete`}>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--accent)" /><stop offset="1" stopColor="var(--accent-2)" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#ring)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} className="transition-[stroke-dashoffset] duration-1000 ease-out" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold">{label ?? `${Math.round(v * 100)}%`}</span>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn("rounded-[10px] font-medium transition-all duration-200", size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm", value === o.value ? "bg-surface text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children?: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="animate-fade-in absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="animate-scale-in glass relative w-full max-w-md rounded-2xl border border-line p-6 shadow-2xl outline-none">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="mt-2 text-sm text-muted">{children}</div>
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  const icon = { success: <Check className="h-4 w-4 text-emerald-500" />, error: <AlertTriangle className="h-4 w-4 text-red-500" />, info: <Info className="h-4 w-4 text-accent" /> };
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-24 z-[90] flex w-[min(92vw,22rem)] flex-col gap-2 md:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className="animate-slide-up glass pointer-events-auto flex items-start gap-3 rounded-xl border border-line p-3.5 shadow-card">
          <span className="mt-0.5">{icon[t.kind]}</span>
          <p className="flex-1 text-sm">{t.message}</p>
          <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-muted hover:text-fg"><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="gradient-bg flex h-9 w-9 items-center justify-center rounded-xl shadow-[0_6px_18px_-6px_var(--accent)]">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h6a3 3 0 0 1 3 3v11a2.5 2.5 0 0 0-2.5-2.5H4z" /><path d="M20 5h-5v11h4.5a.5.5 0 0 0 .5-.5z" opacity=".7" /><path d="M22 9v4" /></svg>
      </div>
      {!compact && <span className="text-[17px] font-semibold tracking-tight">BookVox <span className="gradient-text">AI</span></span>}
    </div>
  );
}

export function Equalizer({ active, className }: { active: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex h-4 items-end gap-[3px]", className)}>
      {[0, 0.2, 0.4, 0.1].map((d, i) => (
        <span key={i} className={cn("w-[3px] origin-bottom rounded-full bg-current", active ? "animate-eq" : "scale-y-[.3]")} style={{ height: "100%", animationDelay: `${d}s` }} />
      ))}
    </span>
  );
}

export function Popover({ trigger, children, align = "end", label }: { trigger: (p: { open: boolean; toggle: () => void }) => ReactNode; children: ReactNode; align?: "start" | "end"; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && <div role="dialog" aria-label={label} className={cn("animate-scale-in glass absolute bottom-full z-50 mb-3 w-72 rounded-2xl border border-line p-4 shadow-2xl", align === "end" ? "right-0 origin-bottom-right" : "left-0 origin-bottom-left")}>{children}</div>}
    </div>
  );
}
