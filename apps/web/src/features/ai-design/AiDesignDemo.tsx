import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Download, MessageCircle, Plus, Send, Sparkles, Upload, ImagePlus, X } from "lucide-react";
import { applyDemoPrompt, demoScope, designSvg, initialDesign, palette, readRevisions, type Revision } from "./demoDesign";
import { openUploadedDesign, parseResizeRequest, resizeUploadedDesign, type UploadedDesign, type ResizedDesign } from "./uploadedDesign";
import "./aiDesignDemo.css";
const examples = ["Create a logo for Meera Cafe", "Change green to blue", "Make it a gold badge", "Name: Bloom Studio", "Use a leaf symbol", "Tagline: Made with love"];
export function AiDesignDemo({ accountId, aiEnabled = false }: { accountId?: string; aiEnabled?: boolean }) {
  const scope = demoScope(accountId);
  const [revisions, setRevisions] = useState<Revision[]>(() => {
    try { return readRevisions(sessionStorage.getItem(scope)); } catch { return []; }
  });
  const [selected, setSelected] = useState(revisions.at(-1)?.id || 0);
  const [input, setInput] = useState("");
  const [hint, setHint] = useState("");
  const [kit, setKit] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [uploaded, setUploaded] = useState<UploadedDesign | null>(null);
  const [resized, setResized] = useState<ResizedDesign | null>(null);
  const [uploadMessages, setUploadMessages] = useState<{ request: string; reply: string }[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [width, setWidth] = useState("1200");
  const [height, setHeight] = useState("800");
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => () => { if (uploaded) URL.revokeObjectURL(uploaded.url); }, [uploaded]);
  useEffect(() => () => { if (resized) URL.revokeObjectURL(resized.url); }, [resized]);
  useEffect(() => { if (chat.current) chat.current.scrollTop = chat.current.scrollHeight; }, [uploadMessages, uploaded]);
  function removeUpload() {
    generation.current++; setUploaded(null); setResized(null); setUploadMessages([]); setUploadError(""); setBusy(false); setHint("");
    if (fileInput.current) fileInput.current.value = "";
  }
  async function attach(file: File) {
    const token = ++generation.current; setBusy(true); setUploadError(""); setHint("");
    try {
      const opened = await openUploadedDesign(file);
      if (token !== generation.current) { URL.revokeObjectURL(opened.url); return; }
      setUploaded(opened); setResized(null); setUploadMessages([]); setKit(false);
      const scale = Math.min(1, 4096 / Math.max(opened.width, opened.height));
      setWidth(String(Math.max(1, Math.round(opened.width * scale)))); setHeight(String(Math.max(1, Math.round(opened.height * scale))));
    } catch (error) { if (token === generation.current) setUploadError((error as Error).message); }
    finally { if (token === generation.current) setBusy(false); }
  }
  async function resize(width: number, height: number, request: string) {
    if (!uploaded || busy) return;
    const token = generation.current; setBusy(true); setHint("");
    try {
      const result = await resizeUploadedDesign(uploaded, width, height);
      if (token !== generation.current) { URL.revokeObjectURL(result.url); return; }
      setResized(result); setWidth(String(width)); setHeight(String(height));
      setUploadMessages(rows => [...rows, { request, reply: `Resized to a ${width} × ${height} px canvas. The complete original is fitted inside without cropping or stretching. This is a local resize, not an AI edit.` }].slice(-16));
    } catch (error) { if (token === generation.current) setHint((error as Error).message); }
    finally { if (token === generation.current) setBusy(false); }
  }
  const current = revisions.find(r => r.id === selected)?.design || revisions.at(-1)?.design || initialDesign;
  const svg = designSvg(current);
  const image = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  useEffect(() => {
    try { sessionStorage.setItem(scope, JSON.stringify(revisions)); } catch { /* The demo still works if storage is disabled. */ }
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [revisions, scope]);
  function send(text: string) {
    const request = text.trim().slice(0, 500);
    if (!request || busy) return;
    if (uploaded) {
      try {
        const size = parseResizeRequest(request);
        if (size) void resize(size.width, size.height, request);
        else setUploadMessages(rows => [...rows, { request, reply: aiEnabled ? "Your design is attached to the local demo. Switch to AI editing above for creative changes, or resize the image here." : "Your uploaded design is attached. AI colour and artwork edits are not connected in this demo. You can resize it here: try ‘resize to 1200 x 800 px’, or use the width and height controls." }].slice(-16));
        setInput(""); setHint("");
      } catch (error) { setHint((error as Error).message); }
      return;
    }
    const result = applyDemoPrompt(request, current);
    if (!result.supported) { setHint(result.reply); return; }
    const id = (revisions.at(-1)?.id || 0) + 1;
    setRevisions(rows => [...rows, { id, design: result.design, request, reply: result.reply }].slice(-16));
    setSelected(id); setInput(""); setHint("");
  }
  function submit(event: FormEvent) { event.preventDefault(); send(input); }
  function showPreview() { document.querySelector(".ai-demo-preview")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" }); }
  function download() {
    if (uploaded) {
      const a = document.createElement("a"); a.href = resized?.url || uploaded.url;
      const base = uploaded.name.replace(/\.[^.]+$/, "").replace(/[^a-z\d_-]+/gi, "-").slice(0, 60) || "design";
      a.download = resized ? `${base}-${resized.width}x${resized.height}.png` : uploaded.name;
      a.click(); return;
    }
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a"); a.href = url;
    a.download = (current.name.replace(/[^a-z\d_-]+/gi, "-").slice(0, 50) || "phulo-logo") + "-demo.svg";
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="ai-demo" aria-labelledby="ai-demo-title">
    <div className="ai-demo-intro">
      <div><p className="ai-demo-eyebrow"><Sparkles size={15} /> PHULO DESIGN LAB</p>
        <h1 id="ai-demo-title">An idea. A conversation.<br /><em>Your next brand.</em></h1>
        <p>Describe a logo, then refine its name, colours and style in the same chat.</p>
      </div>
      <div className="ai-demo-disclosure" role="note"><span>INTERACTIVE DEMO</span><p>{aiEnabled ? "This is the local demo. Switch to AI editing above for live generation and uploaded-image edits." : "Upload your design or try sample logos. Live AI generation and AI image editing are not connected. No payment needed."}</p><small>{aiEnabled ? "This is the local demo. Select AI editing above for real AI generation." : "This is a sample demo. Real AI editing awaits the site connection."}</small></div>
    </div>
    <div className="ai-demo-upload-entry">
      <div><strong><ImagePlus size={19} /> Have a design already?</strong><p>Upload your own image to preview and resize. PNG, JPG or WebP · up to 10 MB.</p></div>
      <input ref={fileInput} type="file" id="ai-design-upload" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a design image" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void attach(file); }} />
      <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={17} /> {busy ? "Preparing image…" : uploaded ? "Replace design" : "Upload design"}</button>
      {uploadError && <p className="ai-demo-upload-error" role="alert">{uploadError}</p>}
    </div>
    <div className="ai-demo-workspace">
      <section className="ai-demo-chat" aria-label="Design demo conversation">
        <header><div className="ai-demo-avatar"><Sparkles size={21} /></div><div><h2>Design together</h2><p>{uploaded ? "Your uploaded design" : "Sample logo assistant"}</p></div><button type="button" className="ai-demo-new" onClick={() => { setRevisions([]); setSelected(0); setHint(""); setInput(""); removeUpload(); }}><Plus size={15} /> New chat</button></header>
        <div ref={chat} className="ai-demo-messages" role="log" aria-live="polite" aria-label="Chat messages">
          <div className="ai-demo-assistant"><span>DEMO ASSISTANT</span><p>{uploaded ? aiEnabled ? "Your image is attached locally. Switch to AI editing above for colour and artwork changes, or preview and resize here." : "Your image is attached. Preview it, resize its pixel canvas, or download the original. AI colour and artwork editing is not connected yet." : "Let’s try a brand idea. Start with a sample logo, then ask me to change its name, colour or layout."}</p><p className="ai-demo-help">{uploaded ? "Try ‘resize to 1200 x 800 px’. The complete image is preserved; different proportions add transparent padding." : "Try ‘Create a logo for Meera Cafe’ → ‘Make it blue’ → ‘Make it a badge’."}</p></div>
          {uploaded && <><button type="button" className="ai-demo-result" onClick={showPreview}><img src={uploaded.url} alt="Your attached original design" /><div><strong>{uploaded.name}</strong><small>Original · {uploaded.width} × {uploaded.height} px</small></div><ArrowUpRight size={16} /></button>{uploadMessages.map((row, index) => <div key={index} className="ai-demo-turn"><div className="ai-demo-user"><span>YOU</span><p>{row.request}</p></div><div className="ai-demo-assistant"><span>DEMO ASSISTANT</span><p>{row.reply}</p></div></div>)}</>}
          {!uploaded && !revisions.length && <div className="ai-demo-starters"><p>START WITH AN IDEA</p><button onClick={() => send(examples[0]!)}>A warm, welcoming café <ArrowUpRight size={17} /></button><button onClick={() => send("Create a logo for Bloom Studio with a green leaf symbol")}>A fresh creative studio <ArrowUpRight size={17} /></button><button onClick={() => send("Create a logo for Nova with a gold spark symbol")}>A bold new business <ArrowUpRight size={17} /></button></div>}
          {!uploaded && revisions.map(row => <div key={row.id} className="ai-demo-turn"><div className="ai-demo-user"><span>YOU</span><p>{row.request}</p></div><div className="ai-demo-assistant"><span>DEMO ASSISTANT</span><p>{row.reply}</p><button className={"ai-demo-result " + (selected === row.id ? "is-selected" : "")} onClick={() => { setSelected(row.id); if (window.matchMedia("(max-width: 850px)").matches) showPreview(); }} aria-label={`View design version ${row.id}`} aria-pressed={selected === row.id}><img src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(designSvg(row.design))} alt={`${row.design.name} sample logo, version ${row.id}`} /><div><strong>{row.design.name}</strong><small>Sample · version {row.id}</small></div><ArrowUpRight size={16} /></button></div></div>)}
        </div>
        <form className="ai-demo-composer" onSubmit={submit}><div className="ai-demo-suggestions">{(uploaded ? ["Resize to 1200 x 800 px", "Resize to 1000 x 1000 px"] : examples.slice(revisions.length ? 1 : 0)).map(example => <button key={example} type="button" onClick={() => send(example)}>{example}</button>)}</div>
          <label htmlFor="ai-design-prompt">Your design request</label><div className="ai-demo-input"><textarea id="ai-design-prompt" value={input} onChange={e => setInput(e.target.value)} maxLength={500} rows={2} placeholder={uploaded ? "Tell us what to change… e.g. resize to 1200 x 800 px" : "Make a logo for my brand, or change its colour to blue…"} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} /><button type="submit" disabled={!input.trim() || busy} aria-label="Send design request"><Send size={19} /></button></div>
          <button type="button" className="ai-demo-mobile-preview" onClick={showPreview}>View current design <ArrowUpRight size={16} /></button>
          {hint && <p className="ai-demo-hint" role="status">{hint}</p>}<small>{uploaded ? "Your file stays on this device. It is not sent to AI or stored on the server. Refresh or New chat removes the attachment." : "Demo changes stay in this browser tab, separately for each signed-in account. No server chat history is created."}</small>
        </form>
      </section>
      <section className="ai-demo-preview" aria-label="Current design preview">
        <header><div><p className="ai-demo-eyebrow">YOUR CREATIVE SPACE</p><h2>{uploaded ? "Your uploaded design." : revisions.length ? "Your idea, taking shape." : "A little inspiration to begin."}</h2></div><span className="ai-demo-live">{uploaded ? "LOCAL IMAGE PREVIEW" : "SAMPLE PREVIEW"}</span></header>
        {!uploaded && <div className="ai-demo-preview-tabs" role="group" aria-label="Preview type"><button aria-pressed={!kit} onClick={() => setKit(false)}>Logo</button><button aria-pressed={kit} onClick={() => setKit(true)}>Brand kit</button></div>}
        <div className={"ai-demo-artboard " + (uploaded ? "ai-demo-uploaded-board" : kit ? "is-kit" : "")}><img className="ai-demo-logo" src={uploaded ? resized?.url || uploaded.url : image} alt={uploaded ? `${uploaded.name} — uploaded design preview` : `${current.name} ${current.style} sample logo`} />{!uploaded && kit && <div className="ai-demo-kit"><div style={{ background: current.color }}><strong>{current.name}</strong><small>{current.tagline}</small></div><div className="ai-demo-kit-label"><span style={{ background: current.color }} /><p>{current.name}<small>Brand colour · {current.color.toUpperCase()}</small></p></div></div>}</div>
        {uploaded && <div className="ai-demo-file-details"><strong>{uploaded.name}</strong><p>Original: {uploaded.width} × {uploaded.height} px</p>{resized && <p role="status">Resized canvas: {resized.width} × {resized.height} px</p>}<button type="button" onClick={removeUpload}><X size={14} /> Remove file / use sample logos</button></div>}
        {uploaded && <form className="ai-demo-resize" onSubmit={e => { e.preventDefault(); void resize(Number(width), Number(height), `Resize to ${width} x ${height} px`); }}><h3>Resize your design</h3><div><label htmlFor="ai-upload-width">Width (px)<input id="ai-upload-width" type="number" min="1" max="4096" step="1" required value={width} onChange={e => setWidth(e.target.value)} /></label><span>×</span><label htmlFor="ai-upload-height">Height (px)<input id="ai-upload-height" type="number" min="1" max="4096" step="1" required value={height} onChange={e => setHeight(e.target.value)} /></label></div><button type="submit" disabled={busy}>{busy ? "Preparing image…" : "Resize image"}</button><p>Whole image, no cropping or stretching. Different proportions add transparent padding. Pixel resizing does not recover missing detail.</p></form>}
        {!uploaded && <><div className="ai-demo-tools"><div><strong>Make it yours</strong><p>Pick a colour, or ask in the chat.</p></div><div className="ai-demo-swatches">{palette.map(color => <button key={color.value} style={{ background: color.value }} onClick={() => send(`Make it ${color.name.toLowerCase()}`)} aria-label={`Use ${color.name} colour`} aria-pressed={current.color === color.value} />)}</div></div>
        <div className="ai-demo-style" role="group" aria-label="Logo style">{(["minimal", "badge", "wordmark"] as const).map(style => <button key={style} aria-pressed={current.style === style} onClick={() => send(`Use a ${style} layout`)}>{style}</button>)}</div></>}
        <button className="ai-demo-download" disabled={busy} onClick={download}><Download size={18} /> {uploaded ? resized ? "Download resized PNG" : "Download original image" : "Download sample SVG"}</button><p className="ai-demo-footnote">{uploaded ? "Preview and resize happen locally. Use AI editing mode for creative image changes when enabled." : "Editable vector sample. This demo does not search the web, generate AI images, or charge for requests."}</p>
      </section>
    </div>
    <div className="ai-demo-next"><MessageCircle size={23} /><div><strong>Try the conversation first.</strong><p>{aiEnabled ? "Switch to AI editing above to create images, edit uploaded artwork and keep a private chat history." : "AI image creation and uploaded-image editing will be available after PHULO finishes its AI connection."}</p></div><a href="#contact">Talk to PHULO <ArrowUpRight size={17} /></a></div>
  </section>;
}
