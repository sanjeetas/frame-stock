import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { AiDesignDemo } from "./AiDesignDemo";
import { LiveAiDesignChat, type AiStatus } from "./LiveAiDesignChat";
import "./aiDesignDemo.css";
import "./liveAiDesign.css";
export function AiDesignWorkspace({ accountId, onSignIn }: { accountId?: string; onSignIn: () => void }) {
  const [mode, setMode] = useState<"demo" | "ai">("demo");
  const [status, setStatus] = useState<AiStatus>({ enabled: false, dailyLimit: 3, uploadLimitMB: 8 });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    void api<AiStatus>("/ai-design/status").then(result => { if (live) { setStatus(result.data); if (result.data.enabled) setMode("ai"); } }).catch(() => undefined).finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, []);
  return <><div className="ai-workspace-switch"><div><strong>PHULO Design Studio</strong><small>{!loaded ? "Checking AI connection…" : status.enabled ? "AI editing enabled · sign-in required" : "AI editing: owner setup pending"}</small></div><div role="group" aria-label="Design workspace mode"><button aria-pressed={mode === "demo"} onClick={() => setMode("demo")}>Upload & sample demo</button><button aria-pressed={mode === "ai"} onClick={() => setMode("ai")}>AI editing</button></div></div>{mode === "demo" ? <AiDesignDemo accountId={accountId} aiEnabled={status.enabled} /> : <LiveAiDesignChat status={status} accountId={accountId} onSignIn={onSignIn} onDemo={() => setMode("demo")} />}</>;
}
