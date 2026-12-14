import { lazy, Suspense, useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { Toaster, Spinner } from "@/components/ui";
import { AppShell } from "@/components/AppShell";
import { configureServerTts } from "@/features/audio/player";
import { useConfig } from "@/hooks/queries";
import Dashboard from "@/pages/Dashboard";
import Library from "@/pages/Library";
import NotFound from "@/pages/NotFound";
import Notes from "@/pages/Notes";
import Settings from "@/pages/Settings";
import Upload from "@/pages/Upload";
import { useSettings } from "@/stores/settings";

const Reader = lazy(() => import("@/pages/Reader"));

export default function App() {
  const theme = useSettings((s) => s.theme);
  const { data: config } = useConfig();
  useEffect(() => { document.documentElement.classList.toggle("dark", theme === "dark"); }, [theme]);
  useEffect(() => { if (config) configureServerTts(config.tts); }, [config]);

  return (
    <>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="library" element={<Library />} />
          <Route path="upload" element={<Upload />} />
          <Route path="notes" element={<Notes />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="read/:bookId" element={<Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner className="h-8 w-8" /></div>}><Reader /></Suspense>} />
        <Route path="*" element={<AppShell />}><Route path="*" element={<NotFound />} /></Route>
      </Routes>
      <Toaster />
    </>
  );
}
