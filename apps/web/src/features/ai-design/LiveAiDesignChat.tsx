import { PrintDesignDialog } from "./PrintDesignDialog";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Download, Plus, Send, Upload } from "lucide-react";
import { api } from "../../lib/api";
import { apiBase } from "../../lib/utils";
import { openUploadedDesign, type UploadedDesign } from "./uploadedDesign";
export interface AiStatus { enabled: boolean; dailyLimit: number; uploadLimitMB: number }
interface Job { id: string; chatId: string; requestId: string; prompt: string; status: "pending" | "running" | "succeeded" | "failed"; sourceImageId?: string; resultImageId?: string; message: string; errorCode?: string; createdAt?: string }
interface Chat { chatId: string; title: string }
const imageUrl = (id: string) => `${apiBase}/design-images/${id}`;
export function LiveAiDesignChat({ status, accountId, onSignIn, onDemo }: { status: AiStatus; accountId?: string; onSignIn: () => void; onDemo: () => void }) {
  const [chatId, setChatId] = useState<string>(() => crypto.randomUUID());
  const [chats, setChats] = useState<Chat[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [input, setInput] = useState("");
  const [printImageId, setPrintImageId] = useState<string>();
  const [sourceId, setSourceId] = useState<string>();
  const [attachment, setAttachment] = useState<UploadedDesign | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [posting, setPosting] = useState(false);
  const [pollId, setPollId] = useState<string>();
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const pending = useRef<{ prompt: string; sourceId?: string; requestId: string } | null>(null);
  const busy = posting || !!pollId;
  const ready = status.enabled && !!accountId;
  useEffect(() => () => { if (attachment) URL.revokeObjectURL(attachment.url); }, [attachment]);
  const loadChats = async () => { const result = await api<Chat[]>("/ai-design/chats"); setChats(result.data); return result.data; };
  async function openChat(id: string) {
    if (busy) return;
    setPosting(true); setError("");
    try {
      const result = await api<Job[]>(`/ai-design/chats/${id}`);
      setChatId(id); setJobs(result.data); setAttachment(null); setFile(null); setInput(""); pending.current = null; setUncertain(false);
      setSourceId(result.data.filter(row => row.resultImageId).at(-1)?.resultImageId || result.data.at(-1)?.sourceImageId);
      const last = result.data.at(-1); if (last && ["pending", "running"].includes(last.status)) setPollId(last.id);
    } catch (e) { setError((e as Error).message); }
    finally { setPosting(false); }
  }
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void api<Chat[]>("/ai-design/chats").then(result => { if (live) setChats(result.data); }).catch(e => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [ready]);
  useEffect(() => {
    if (!pollId || !ready) return;
    let live = true; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const row = (await api<Job>(`/ai-design/jobs/${pollId}`)).data;
        if (!live) return;
        setJobs(rows => rows.map(old => old.id === row.id ? row : old));
        if (["pending", "running"].includes(row.status)) timer = setTimeout(() => void poll(), 2000);
        else {
          setPollId(undefined); pending.current = null; setUncertain(false);
          if (row.resultImageId) { setSourceId(row.resultImageId); setAttachment(null); setFile(null); }
          void loadChats().catch(() => undefined);
        }
      } catch { if (live) { setPollId(undefined); setUncertain(true); setError("We could not confirm the result. Refresh this chat before sending another request; it may still be running."); } }
    };
    void poll(); return () => { live = false; clearTimeout(timer); };
  }, [pollId, ready]);
  async function choose(file: File) {
    if (!ready || busy) return;
    setPosting(true); setError("");
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("Choose an image smaller than 8 MB for AI editing.");
      const opened = await openUploadedDesign(file);
      if (!mounted.current) { URL.revokeObjectURL(opened.url); return; }
      if (opened.width * opened.height > 25000000) { URL.revokeObjectURL(opened.url); throw new Error("Choose an image up to 25 megapixels for AI editing."); }
      setAttachment(opened); setFile(file); setSourceId(undefined); pending.current = null;
    } catch (e) { setError((e as Error).message); }
    finally { setPosting(false); }
  }
  async function send() {
    const prompt = input.trim(); if (!ready || busy || uncertain || prompt.length < 3) return;
    setPosting(true); setError("");
    try {
      let id = sourceId;
      if (file) {
        id = (await api<{ id: string }>(`/ai-design/images?accountId=${accountId}`, { method: "POST", raw: file })).data.id;
        if (!mounted.current) return;
        setSourceId(id); setFile(null);
      }
      const requestId = pending.current?.prompt === prompt && pending.current.sourceId === id ? pending.current.requestId : crypto.randomUUID();
      pending.current = { prompt, sourceId: id, requestId };
      const row = (await api<Job>("/ai-design/jobs", { method: "POST", body: { accountId, chatId, requestId, prompt, ...(id ? { sourceImageId: id } : {}) } })).data;
      setJobs(rows => rows.some(old => old.id === row.id) ? rows.map(old => old.id === row.id ? row : old) : [...rows, row]); setInput("");
      if (["pending", "running"].includes(row.status)) setPollId(row.id);
      else if (row.resultImageId) { setSourceId(row.resultImageId); setAttachment(null); }
      void loadChats().catch(() => undefined);
    } catch (e) { setError((e as Error).message); }
    finally { setPosting(false); }
  }
  async function printDesign() {
    if (!ready || busy) return;
    setPosting(true); setError("");
    try {
      let id = sourceId;
      if (file) {
        id = (await api<{ id: string }>("/design-images", { method: "POST", raw: file })).data.id;
        setSourceId(id); setFile(null);
      }
      if (id) setPrintImageId(id);
    } catch (e) { setError((e as Error).message); }
    finally { setPosting(false); }
  }
  async function download() {
    if (!sourceId) return;
    setError("");
    try {
      await api("/auth/me");
      const response = await fetch(imageUrl(sourceId), { credentials: "include" });
      if (!response.ok) throw new Error("Sign in again to download this private design.");
      const url = URL.createObjectURL(await response.blob()); const a = document.createElement("a"); a.href = url; a.download = "phulo-ai-design.png"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
  }
  if (!status.enabled) return <section className="ai-live-setup"><h2>AI editing is awaiting connection</h2><p>PHULO needs to finish connecting its AI account. Your uploaded image will not be sent to an AI service until this is enabled.</p><button onClick={onDemo}>Upload, preview and resize in the demo <ArrowUpRight size={17} /></button></section>;
  if (!accountId) return <section className="ai-live-setup"><h2>Your designs, your private chat</h2><p>Sign in to generate designs or edit your uploaded artwork. Each account has its own chat history and images.</p><button onClick={onSignIn}>Sign in to use AI design</button></section>;
  return <section className="ai-live" aria-label="AI design editing">
    <header><div><h1>Create and edit with AI</h1><p>Upload a design, describe the change, then refine the result in this chat.</p></div><button disabled={busy} onClick={() => { setChatId(crypto.randomUUID()); setJobs([]); setSourceId(undefined); setAttachment(null); setFile(null); setError(""); setInput(""); setUncertain(false); pending.current = null; }}><Plus size={17} /> New chat</button></header>
    <p className="ai-live-notice">AI requests use your site's allowance: up to {status.dailyLimit} attempts per account daily. Explicit billing and access rejections do not use this allowance; uncertain or timed-out requests may still count. When you send, your instruction and selected design are sent to OpenAI. AI results may need text and print-detail corrections.</p>
    <div className="ai-live-grid"><section className="ai-live-conversation"><div className="ai-live-history"><label htmlFor="ai-live-history">Your chats</label><select id="ai-live-history" disabled={busy} value={chats.some(row => row.chatId === chatId) ? chatId : ""} onChange={e => { if (e.target.value) void openChat(e.target.value); }}><option value="">New design conversation</option>{chats.map(row => <option key={row.chatId} value={row.chatId}>{row.title}</option>)}</select><button disabled={busy} onClick={() => void openChat(chatId)}>Refresh chat</button></div>
      <div className="ai-live-messages" role="log" aria-live="polite">{!jobs.length && <p>Start with “Create a logo for Meera Cafe”, or upload your design and ask “Change the background to blue”.</p>}{jobs.map(row => <article key={row.id}><p className="ai-live-prompt">{row.prompt}</p>{row.createdAt && <small>{new Date(row.createdAt).toLocaleString()}</small>}<p>{row.status === "pending" || row.status === "running" ? "AI is working on this design. It can take a few minutes. Requests are not retried automatically." : row.message}</p>{row.status === "failed" && <p className="text-xs text-slate-500">This is a past failed attempt. Refresh chat only reloads its status; it does not send a new AI request or use new credits. After a billing change, send a new request below to test again. {row.errorCode && <span>Reference: {row.errorCode}.</span>}</p>}{row.resultImageId && <button disabled={busy} onClick={() => { setSourceId(row.resultImageId); setAttachment(null); setFile(null); }}><img src={imageUrl(row.resultImageId)} alt="Your private AI design result" /><span>Use this version for the next edit</span></button>}</article>)}</div>
      <form onSubmit={e => { e.preventDefault(); void send(); }}><label htmlFor="ai-live-prompt">Describe your design or edit</label><textarea id="ai-live-prompt" rows={3} maxLength={2000} value={input} onChange={e => setInput(e.target.value)} placeholder="Change this design’s background to blue…" disabled={busy} /><button type="submit" disabled={busy || uncertain || input.trim().length < 3}><Send size={17} /> {busy ? "AI request in progress…" : "Send to AI · uses allowance"}</button></form>
    </section><section className="ai-live-preview"><input ref={upload} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" aria-label="Choose an image for AI editing" onChange={e => { const chosen = e.target.files?.[0]; e.target.value = ""; if (chosen) void choose(chosen); }} /><button className="ai-live-upload" disabled={busy} onClick={() => upload.current?.click()}><Upload size={17} /> Upload design</button><p>PNG, JPG, WebP · up to 8 MB. The source is stored privately when you send.</p><div>{attachment ? <img src={attachment.url} alt={`${attachment.name} — selected for AI editing`} /> : sourceId ? <img src={imageUrl(sourceId)} alt="Current private design for AI editing" /> : <span>Your design preview will appear here.</span>}</div>{attachment && <p>{attachment.name} · {attachment.width} × {attachment.height} px</p>}{(sourceId || file) && <button className="ai-print-button" disabled={busy || uncertain} onClick={() => void printDesign()}>Print this design</button>}<p className="text-xs">Create or upload → choose printing details → submit order → PHULO approves the final price. Opening the print form uses no AI credits.</p>{sourceId && <button onClick={() => void download()}><Download size={17} /> Download design PNG</button>}</section></div>
    {printImageId && <PrintDesignDialog key={printImageId} imageId={printImageId} onClose={() => setPrintImageId(undefined)} />}
    {error && <p role="alert" className="ai-live-error">{error}</p>}
  </section>;
}
