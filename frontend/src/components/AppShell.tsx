import { BookMarked, Library, LayoutDashboard, Moon, Settings, Sun, Upload, WifiOff } from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Badge, Logo } from "@/components/ui";
import { useConfig } from "@/hooks/queries";
import { useSettings } from "@/stores/settings";
import { cn } from "@/utils/cn";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/library", label: "Library", icon: Library },
  { to: "/upload", label: "Upload", icon: Upload },
  { to: "/notes", label: "Notes", icon: BookMarked },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, set } = useSettings();
  return (
    <button aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title="Toggle theme" onClick={() => set({ theme: theme === "dark" ? "light" : "dark" })}
      className={cn("group relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg", className)}>
      <Sun className={cn("absolute h-[18px] w-[18px] transition-all duration-500", theme === "dark" ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-0 opacity-0")} />
      <Moon className={cn("absolute h-[18px] w-[18px] transition-all duration-500", theme === "dark" ? "-rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100")} />
    </button>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const { data: config, isError, isPending } = useConfig();
  const status = isError ? <Badge tone="danger"><WifiOff className="h-3 w-3" />Offline</Badge> : isPending ? <Badge>Connecting…</Badge> : <Badge tone="success"><span className="h-1.5 w-1.5 animate-glow rounded-full bg-emerald-500" />Connected</Badge>;
  return (
    <div className="flex h-full">
      <aside className="glass hidden w-64 shrink-0 flex-col border-r border-line p-4 md:flex">
        <div className="px-2 pt-2 pb-6"><Logo /></div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn("group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200", isActive ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg")}>
              {({ isActive }) => (<>
                <span className={cn("absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent transition-all duration-300", isActive ? "opacity-100" : "opacity-0")} />
                <Icon className="h-[18px] w-[18px] transition-transform duration-200 group-hover:scale-110" />{label}
              </>)}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center justify-between rounded-xl border border-line bg-surface p-2.5">
          <div className="flex flex-col gap-1 pl-1">{status}<span className="text-[11px] text-muted">{config?.llm.configured ? "AI ready" : isError ? "Start the backend" : "AI not configured"}</span></div>
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass flex items-center justify-between border-b border-line px-4 py-3 md:hidden">
          <Logo /><div className="flex items-center gap-2">{status}<ThemeToggle /></div>
        </header>
        {isError && (
          <div role="alert" className="animate-fade-in flex items-center gap-2 bg-red-500/10 px-4 py-2 text-sm text-red-500">
            <WifiOff className="h-4 w-4" />Cannot reach the BookVox server. Start the backend and reload.
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-y-auto pb-20 md:pb-0">
          <div key={pathname} className="animate-fade-up mx-auto w-full max-w-6xl px-4 py-6 md:px-10 md:py-10"><Outlet /></div>
        </main>
        <nav aria-label="Mobile" className="glass fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-line pb-[env(safe-area-inset-bottom)] md:hidden">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn("flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium transition-colors", isActive ? "text-accent" : "text-muted")}>
              <Icon className="h-5 w-5" />{label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
