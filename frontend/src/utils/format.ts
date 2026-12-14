export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  const steps: [number, string][] = [[60, "min"], [3600, "hour"], [86400, "day"], [2592000, "month"]];
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 2592000) return `${Math.round(s / 86400)} d ago`;
  void steps;
  return new Date(iso).toLocaleDateString();
}

export function languageName(tag: string | null | undefined): string {
  if (!tag || tag === "und") return "Unknown";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag; } catch { return tag; }
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
export const pct = (f: number) => `${Math.round(clamp(f, 0, 1) * 100)}%`;

export function clip(text: string, n: number): string {
  return text.length <= n ? text : `${text.slice(0, n - 1).trimEnd()}…`;
}
