import { useEffect, useRef, useState } from "react";
import { Sparkles, WandSparkles, Check, ArrowRight } from "lucide-react";
import { api } from "../../lib/api";
import { apiBase } from "../../lib/utils";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/input";
import type { EditorAiTarget } from "./editorAiArtwork";
interface AiJob { id: string; requestId: string; status: "pending" | "running" | "succeeded" | "failed"; resultImageId?: string; message: string; errorCode?: string }
interface Props { accountId?: string; target: EditorAiTarget; canvasBusy: boolean; onSignIn: () => void; onUpload: () => void; onUse: (id: string, target: EditorAiTarget) => Promise<void>; onBusyChange: (busy: boolean) => void }
export function EditorAiTools({ accountId, target, canvasBusy, onSignIn, onUpload, onUse, onBusyChange }: Props) {
  const [status, setStatus] = useState<{ enabled: boolean; dailyLimit: number }>();
  const [mode, setMode] = useState<"edit" | "generate">("edit");
  const [prompt, setPrompt] = useState(""), [transparent, setTransparent] = useState(false);
  const [job, setJob] = useState<AiJob>(), [posting, setPosting] = useState(false), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(""), [applying, setApplying] = useState(false), [applied, setApplied] = useState(false);
  const chatId = useRef(crypto.randomUUID()), pending = useRef<{ requestId: string; target: EditorAiTarget; prompt: string; transparentBackground: boolean } | undefined>(undefined);
  const mounted = useRef(true), sending = useRef(false);
  const working = posting || applying || job?.status === "pending" || job?.status === "running";
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onBusyChange(!!working); return () => onBusyChange(false); }, [working, onBusyChange]);
  useEffect(() => { const controller = new AbortController(); void api<{ enabled: boolean; dailyLimit: number }>("/ai-design/status", { signal: controller.signal }).then(r => setStatus(r.data)).catch(() => { if (!controller.signal.aborted) setError("AI connection could not be checked. Your manual editor tools still work."); }); return () => controller.abort(); }, []);
  useEffect(() => {
    if (!job || !["pending", "running"].includes(job.status) || uncertain) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try { const row = (await api<AiJob>(`/ai-design/jobs/${job!.id}`, { signal: controller.signal })).data; if (controller.signal.aborted) return; setJob(row); if (["pending", "running"].includes(row.status)) timer = setTimeout(() => void poll(), 2000); }
      catch { if (!controller.signal.aborted) { setUncertain(true); setError("We could not confirm the result. Check request status before sending again; it may still be running."); } }
    }
    timer = setTimeout(() => void poll(), 1000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job?.id, job?.status, uncertain]);
  async function send() {
    if (!accountId) { onSignIn(); return; }
    if (sending.current || working || uncertain || canvasBusy || !status?.enabled || prompt.trim().length < 3) return;
    if (mode === "edit" && (!target.elementId || !target.sourceImageId)) { setError("Select your uploaded photo on the canvas first."); return; }
    const snapshot: EditorAiTarget = mode === "edit" ? { ...target } : { side: target.side };
    const attempt = { requestId: crypto.randomUUID(), target: snapshot, prompt: prompt.trim(), transparentBackground: transparent };
    sending.current = true; pending.current = attempt; setPosting(true); setError(""); setApplied(false); setJob(undefined);
    try {
      const row = (await api<AiJob>("/ai-design/jobs", { method: "POST", body: { accountId, chatId: chatId.current, requestId: attempt.requestId, prompt: attempt.prompt, transparentBackground: transparent, ...(snapshot.sourceImageId ? { sourceImageId: snapshot.sourceImageId } : {}) } })).data;
      if (mounted.current) setJob(row);
    } catch (e) {
      if (!mounted.current) return;
      const statusCode = (e as { status?: number }).status;
      if (!statusCode || statusCode >= 500) { setUncertain(true); setError("Submission could not be confirmed. Check status before trying again; no automatic retry was sent."); }
      else { pending.current = undefined; setError((e as Error).message); }
    } finally { sending.current = false; if (mounted.current) setPosting(false); }
  }
  async function checkStatus() {
    setError("");
    try {
      const row = job ? (await api<AiJob>(`/ai-design/jobs/${job.id}`)).data : (await api<AiJob[]>(`/ai-design/chats/${chatId.current}`)).data.find(row => row.requestId === pending.current?.requestId);
      if (row) { setJob(row); setUncertain(false); } else setError("No confirmed request found yet. Check again shortly or view your saved requests in AI Studio before retrying.");
    } catch (e) { setError((e as Error).message); }
  }
  async function useResult() {
    if (!job?.resultImageId || !pending.current || applying || canvasBusy) return;
    setApplying(true); setError("");
    try { await onUse(job.resultImageId, pending.current.target); setApplied(true); }
    catch (e) { setError((e as Error).message); }
    finally { if (mounted.current) setApplying(false); }
  }
  return <section className="editor-ai-tools" aria-label="AI tools in product editor">
    <div className="editor-ai-heading"><span><Sparkles size={18} /> Made for your product</span><p>Edit your photo here. Your text and other design layers stay editable.</p></div>
    {!accountId ? <Button type="button" onClick={onSignIn}>Sign in to use AI tools</Button> : <>
    <div className="editor-ai-mode" role="group" aria-label="AI image action"><button type="button" aria-pressed={mode === "edit"} disabled={working || uncertain} onClick={() => { setMode("edit"); setTransparent(false); }}>Edit photo</button><button type="button" aria-pressed={mode === "generate"} disabled={working || uncertain} onClick={() => { setMode("generate"); setTransparent(false); }}>Create image</button></div>
    {mode === "edit" && (target.sourceImageId ? <div className="editor-ai-source"><img src={`${apiBase}/design-images/${target.sourceImageId}`} alt="Selected photo for AI editing" /><span>Selected photo · {target.side}</span></div> : <p className="editor-ai-tip">Select an uploaded photo on your canvas, or use Uploads to add one. AI edits only that image.</p>)}
    {mode === "edit" && !target.sourceImageId && <Button type="button" variant="outline" onClick={onUpload} disabled={working || canvasBusy}>Upload photo for AI editing</Button>}
    <div className="editor-ai-shortcuts"><button type="button" disabled={working || uncertain || mode !== "edit"} onClick={() => { setPrompt("Remove the background. Keep the main subject, its details and any lettering unchanged. Return the subject on a fully transparent background."); setTransparent(true); }}><WandSparkles size={16} /> Remove background</button><button type="button" disabled={working || uncertain || mode !== "edit"} onClick={() => { setPrompt("Replace only the background with a clean, softly lit studio background. Keep the subject and all lettering unchanged."); setTransparent(false); }}>Replace background</button></div>
    <label className="editor-ai-label" htmlFor="editor-ai-prompt">{mode === "edit" ? "What should change?" : "Describe your new image"}</label>
    <Textarea id="editor-ai-prompt" rows={4} maxLength={2000} value={prompt} disabled={working || uncertain} placeholder={mode === "edit" ? "Make the background purple. Keep the logo and text unchanged." : "A colourful floral illustration for this product…"} onChange={e => { setPrompt(e.target.value); setTransparent(false); }} />
    <label className="editor-ai-check"><input type="checkbox" checked={transparent} disabled={working || uncertain} onChange={e => setTransparent(e.target.checked)} /> Transparent PNG background</label>
    <p className="editor-ai-cost">AI generation and edits use API credits and your daily allowance{status ? ` (${status.dailyLimit} per account)` : ""}. Moving, resizing and regular editor tools use no AI credits.</p>
    <Button type="button" className="editor-ai-send" disabled={working || uncertain || canvasBusy || !status?.enabled || prompt.trim().length < 3 || (mode === "edit" && !target.sourceImageId)} onClick={() => void send()}><Sparkles size={17} /> {working ? "AI is working…" : "Generate preview · uses credits"}</Button>
    {status && !status.enabled && <p className="editor-ai-tip">AI is awaiting the site's connection. Manual customisation is still available.</p>}
    {uncertain && <Button type="button" variant="outline" onClick={() => void checkStatus()}>Check request status</Button>}
    {job && ["pending", "running"].includes(job.status) && <p role="status" className="editor-ai-tip">Working on one image. Keep the editor open; no automatic retries. This request is also saved in AI Studio.</p>}
    {job?.status === "failed" && <p role="alert" className="editor-ai-error">{job.message}</p>}
    {job?.status === "succeeded" && job.resultImageId && <div className="editor-ai-result"><strong>Preview your result</strong><img src={`${apiBase}/design-images/${job.resultImageId}`} alt="AI result ready to place in your product" /><Button type="button" disabled={applied || applying || canvasBusy} onClick={() => void useResult()}>{applied ? <Check size={17} /> : <ArrowRight size={17} />}{applied ? "Added to your design" : "Use in this design"}</Button><p>Check details before printing. Undo in the editor restores the previous image.</p></div>}
    </>}
    {error && <p role="alert" className="editor-ai-error">{error}</p>}
    <p className="editor-ai-tip">For a plain canvas colour, use Background—no AI request needed.</p>
  </section>;
}
