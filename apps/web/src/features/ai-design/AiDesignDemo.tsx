import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Download, MessageCircle, Plus, Send, Sparkles } from "lucide-react";
import { applyDemoPrompt, demoScope, designSvg, initialDesign, palette, readRevisions, type Revision } from "./demoDesign";
import "./aiDesignDemo.css";
const examples = ["Create a logo for Meera Cafe", "हरे की जगह नीला कर दो", "Make it a gold badge", "Name: Bloom Studio", "Use a leaf symbol", "Tagline: Made with love"];
export function AiDesignDemo({ accountId }: { accountId?: string }) {
  const scope = demoScope(accountId);
  const [revisions, setRevisions] = useState<Revision[]>(() => {
    try { return readRevisions(sessionStorage.getItem(scope)); } catch { return []; }
  });
  const [selected, setSelected] = useState(revisions.at(-1)?.id || 0);
  const [input, setInput] = useState("");
  const [hint, setHint] = useState("");
  const [kit, setKit] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  const current = revisions.find(r => r.id === selected)?.design || revisions.at(-1)?.design || initialDesign;
  const svg = designSvg(current);
  const image = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  useEffect(() => {
    try { sessionStorage.setItem(scope, JSON.stringify(revisions)); } catch { /* The demo still works if storage is disabled. */ }
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [revisions, scope]);
  function send(text: string) {
    const request = text.trim().slice(0, 500);
    if (!request) return;
    const result = applyDemoPrompt(request, current);
    if (!result.supported) { setHint(result.reply); return; }
    const id = (revisions.at(-1)?.id || 0) + 1;
    setRevisions(rows => [...rows, { id, design: result.design, request, reply: result.reply }].slice(-16));
    setSelected(id); setInput(""); setHint("");
  }
  function submit(event: FormEvent) { event.preventDefault(); send(input); }
  function showPreview() { document.querySelector(".ai-demo-preview")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" }); }
  function download() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a"); a.href = url;
    a.download = (current.name.replace(/[^a-z\d_-]+/gi, "-").slice(0, 50) || "phulo-logo") + "-demo.svg";
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="ai-demo" aria-labelledby="ai-demo-title">
    <div className="ai-demo-intro">
      <div><p className="ai-demo-eyebrow"><Sparkles size={15} /> PHULO DESIGN LAB</p>
        <h1 id="ai-demo-title">An idea. A conversation.<br /><em>Your next brand.</em></h1>
        <p>Describe a logo, then refine it in the same chat. नाम, रंग और style बदलकर देखिए।</p>
      </div>
      <div className="ai-demo-disclosure" role="note"><span>INTERACTIVE DEMO</span><p>Editable sample logos — live AI generation is not connected yet. No payment or API key needed.</p><small>यह sample demo है; अभी असली AI API नहीं जुड़ी है।</small></div>
    </div>
    <div className="ai-demo-workspace">
      <section className="ai-demo-chat" aria-label="Design demo conversation">
        <header><div className="ai-demo-avatar"><Sparkles size={21} /></div><div><h2>Design together</h2><p>Sample logo assistant</p></div><button type="button" className="ai-demo-new" onClick={() => { setRevisions([]); setSelected(0); setHint(""); setInput(""); }}><Plus size={15} /> New chat</button></header>
        <div ref={chat} className="ai-demo-messages" role="log" aria-live="polite" aria-label="Chat messages">
          <div className="ai-demo-assistant"><span>DEMO ASSISTANT</span><p>Let’s try a brand idea. Start with a sample logo, then ask me to change its name, colour or layout.</p><p className="ai-demo-help">Try “Create a logo for Meera Cafe” → “नीला कर दो” → “Make it a badge”.</p></div>
          {!revisions.length && <div className="ai-demo-starters"><p>START WITH AN IDEA</p><button onClick={() => send(examples[0]!)}>A warm, welcoming café <ArrowUpRight size={17} /></button><button onClick={() => send("Create a logo for Bloom Studio with a green leaf symbol")}>A fresh creative studio <ArrowUpRight size={17} /></button><button onClick={() => send("Create a logo for Nova with a gold spark symbol")}>A bold new business <ArrowUpRight size={17} /></button></div>}
          {revisions.map(row => <div key={row.id} className="ai-demo-turn"><div className="ai-demo-user"><span>YOU</span><p>{row.request}</p></div><div className="ai-demo-assistant"><span>DEMO ASSISTANT</span><p>{row.reply}</p><button className={"ai-demo-result " + (selected === row.id ? "is-selected" : "")} onClick={() => { setSelected(row.id); if (window.matchMedia("(max-width: 850px)").matches) showPreview(); }} aria-label={`View design version ${row.id}`} aria-pressed={selected === row.id}><img src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(designSvg(row.design))} alt={`${row.design.name} sample logo, version ${row.id}`} /><div><strong>{row.design.name}</strong><small>Sample · version {row.id}</small></div><ArrowUpRight size={16} /></button></div></div>)}
        </div>
        <form className="ai-demo-composer" onSubmit={submit}><div className="ai-demo-suggestions">{examples.slice(revisions.length ? 1 : 0).map(example => <button key={example} type="button" onClick={() => send(example)}>{example}</button>)}</div>
          <label htmlFor="ai-design-prompt">Your design request</label><div className="ai-demo-input"><textarea id="ai-design-prompt" value={input} onChange={e => setInput(e.target.value)} maxLength={500} rows={2} placeholder="Make a logo for my brand… या ‘रंग नीला कर दो’" onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} /><button type="submit" disabled={!input.trim()} aria-label="Send design request"><Send size={19} /></button></div>
          <button type="button" className="ai-demo-mobile-preview" onClick={showPreview}>View current design <ArrowUpRight size={16} /></button>
          {hint && <p className="ai-demo-hint" role="status">{hint}</p>}<small>Demo changes stay in this browser tab, separately for each signed-in account. No server chat history is created.</small>
        </form>
      </section>
      <section className="ai-demo-preview" aria-label="Current design preview">
        <header><div><p className="ai-demo-eyebrow">YOUR CREATIVE SPACE</p><h2>{revisions.length ? "Your idea, taking shape." : "A little inspiration to begin."}</h2></div><span className="ai-demo-live">SAMPLE PREVIEW</span></header>
        <div className="ai-demo-preview-tabs" role="group" aria-label="Preview type"><button aria-pressed={!kit} onClick={() => setKit(false)}>Logo</button><button aria-pressed={kit} onClick={() => setKit(true)}>Brand kit</button></div>
        <div className={"ai-demo-artboard " + (kit ? "is-kit" : "")}><img className="ai-demo-logo" src={image} alt={`${current.name} ${current.style} sample logo`} />{kit && <div className="ai-demo-kit"><div style={{ background: current.color }}><strong>{current.name}</strong><small>{current.tagline}</small></div><div className="ai-demo-kit-label"><span style={{ background: current.color }} /><p>{current.name}<small>Brand colour · {current.color.toUpperCase()}</small></p></div></div>}</div>
        <div className="ai-demo-tools"><div><strong>Make it yours</strong><p>Pick a colour, or ask in the chat.</p></div><div className="ai-demo-swatches">{palette.map(color => <button key={color.value} style={{ background: color.value }} onClick={() => send(`Make it ${color.name.toLowerCase()}`)} aria-label={`Use ${color.name} colour`} aria-pressed={current.color === color.value} />)}</div></div>
        <div className="ai-demo-style" role="group" aria-label="Logo style">{(["minimal", "badge", "wordmark"] as const).map(style => <button key={style} aria-pressed={current.style === style} onClick={() => send(`Use a ${style} layout`)}>{style}</button>)}</div>
        <button className="ai-demo-download" onClick={download}><Download size={18} /> Download sample SVG</button><p className="ai-demo-footnote">Editable vector sample. This demo does not search the web, generate AI images, or charge for requests.</p>
      </section>
    </div>
    <div className="ai-demo-next"><MessageCircle size={23} /><div><strong>Try the conversation first.</strong><p>Live AI image creation, uploads and private multi-user chat history are the next integration, after you approve this demo.</p></div><a href="#contact">Talk to PHULO <ArrowUpRight size={17} /></a></div>
  </section>;
}
