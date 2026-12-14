import { useEffect, useState } from "react";
import { activeProvider } from "@/features/audio/player";
import type { VoiceInfo } from "@/features/audio/types";
import { useSettings } from "@/stores/settings";

export function useVoices(): { voices: VoiceInfo[]; loading: boolean; available: boolean } {
  const providerId = useSettings((s) => s.ttsProvider);
  const [state, setState] = useState<{ voices: VoiceInfo[]; loading: boolean }>({ voices: [], loading: true });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const p = activeProvider();
    p.listVoices().then((v) => alive && setState({ voices: v, loading: false })).catch(() => alive && setState({ voices: [], loading: false }));
    return () => { alive = false; };
  }, [providerId]);
  return { ...state, available: activeProvider().isAvailable() };
}
