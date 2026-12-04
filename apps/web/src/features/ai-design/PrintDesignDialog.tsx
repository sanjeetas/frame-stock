import { useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Input, Textarea } from "../../components/ui/input";
import { Field } from "../../components/Field";
import { api } from "../../lib/api";
import { apiBase } from "../../lib/utils";
import { useAuth } from "../auth/AuthProvider";
import { DesignEditor } from "../editor/DesignEditor";
import { ProductVariations } from "../editor/ProductVariations";
import { MagnetTemplates } from "../editor/MagnetTemplates";
import { createProductSettings } from "../editor/studioTemplates";
import { applyMagnetLayout } from "../editor/magnetTemplate";
import { StudioPreview } from "../editor/StudioPreview";
import { attachTemplateArtwork } from "./templateArtwork";
import type { Order, Product, DesignSettings } from "../../types";

export function PrintDesignDialog({ imageId, onClose }: { imageId: string; onClose: () => void }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]), [loading, setLoading] = useState(true);
  const [category, setCategory] = useState(""), [productId, setProductId] = useState("");
  const [options, setOptions] = useState<Record<string, string>>({});
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [orderId, setOrderId] = useState("");
  const submitting = useRef(false);
  const [design, setDesign] = useState<DesignSettings>();
  const [editorOpen, setEditorOpen] = useState(false), [choosingTemplate, setChoosingTemplate] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  function openTemplate(settings: DesignSettings) {
    try { setDesign(attachTemplateArtwork(settings, imageId)); setChoosingTemplate(false); setEditorOpen(true); setError(""); }
    catch (e) { setError((e as Error).message); }
  }
  function changeOptions(next: Record<string, string>) { setOptions(next); setDesign(undefined); }
  function chooseMagnet(id: string, year: number) {
    if (!product) return;
    const configured = createProductSettings(product, options);
    openTemplate({ ...configured, studio: applyMagnetLayout(configured.studio!, id, year) });
  }
  const product = products.find(row => row.id === productId);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const rows: Product[] = [];
      for (let page = 1; page <= 20; page++) {
        const result = await api<Product[]>(`/products?limit=100&page=${page}`, { signal: controller.signal });
        rows.push(...result.data.filter(row => row.kind === "product"));
        if (page >= (result.meta?.pages || 1)) break;
      }
      if (!controller.signal.aborted) setProducts(rows);
    })().catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || !user || submitting.current || uncertain || orderId) return;
    if (product.customisation && (!design?.artworkApproved || !design.studio)) { setError("Customise this product in its template and approve the preview first."); return; }
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) || "").trim();
    if (!text("address") || !text("material") || !text("size") || !text("printing") || !form.get("reviewed")) { setError("Complete your print details and check the artwork confirmation."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      const result = await api<Order>("/orders", { method: "POST", body: {
        name: text("name"), phone: text("phone"), address: text("address"), notes: text("notes"),
        items: [{ productId: product.id, quantity: Number(form.get("quantity")), customization: {
          requirements: "Print the attached artwork. PHULO must confirm material, print size, resolution and final price before production.",
          ...(product.customisation ? { options, design } : {}),
          printArtwork: { imageId, material: text("material"), size: text("size"), printing: text("printing"), reviewed: true },
        } }],
      } });
      setOrderId(result.data.id);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (!status || status >= 500) { setUncertain(true); setError("We could not confirm submission. Check My account for this order before submitting again. No payment is taken here."); }
      else setError((e as Error).message);
    } finally { submitting.current = false; setBusy(false); }
  }
  return <><Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className={choosingTemplate ? "max-w-6xl" : "max-w-3xl"}>
    <DialogTitle>Print this design</DialogTitle>
    <DialogDescription>Choose what to print, then send your order to PHULO. This form does not use AI credits or collect payment. Materials, resolution and final price will be confirmed before production.</DialogDescription>
    {choosingTemplate && product && <section>{error && <p role="alert" className="text-red-700">{error}</p>}<Button variant="outline" onClick={() => setChoosingTemplate(false)}>Back to print order</Button>{product.customisation?.family === "Magnets" && product.title !== "Magnet Calendars" ? <MagnetTemplates selected={design?.studio?.template || ""} disabled={false} product={product} scene={createProductSettings(product, options).studio} quantity={Number(formRef.current?.elements.namedItem("quantity") && (formRef.current.elements.namedItem("quantity") as HTMLInputElement).value) || 1} onSelect={chooseMagnet} onUpload={() => chooseMagnet("full-photo", new Date().getUTCFullYear() + 1)} /> : <ProductVariations product={product} options={options} onOptionsChange={changeOptions} selected={design?.studio?.template} onSelect={openTemplate} />}</section>}
    {orderId ? <div role="status" className="space-y-4 py-4"><h2 className="text-lg font-semibold">Order request received</h2><p>Your artwork and print details are attached. Reference: {orderId}</p><p>PHULO will review your request and approve the final price. Payment choices appear after approval.</p><Button asChild><a href="#account" onClick={onClose}>View my orders</a></Button></div> : <form ref={formRef} onSubmit={submit} className={choosingTemplate ? "hidden" : "space-y-4"}>
      <img src={`${apiBase}/design-images/${imageId}`} alt="Selected artwork for this print order" className="mx-auto max-h-48 max-w-full rounded-lg object-contain" />
      <p className="text-sm font-semibold">1. Choose your product and print details</p>
      {loading ? <p role="status">Loading printing products…</p> : <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">{id => <select id={id} required disabled={busy || uncertain} value={category} onChange={e => { setCategory(e.target.value); setProductId(""); setOptions({}); setDesign(undefined); }} className="w-full rounded-lg border p-3"><option value="">Choose a category</option>{[...new Set(products.map(row => row.category))].sort().map(value => <option key={value}>{value}</option>)}</select>}</Field>
        <Field label="Product">{id => <select id={id} required disabled={!category || busy || uncertain} value={productId} onChange={e => { setProductId(e.target.value); setDesign(undefined); const next = products.find(row => row.id === e.target.value); setOptions(Object.fromEntries((next?.customisation?.options || []).map(field => [field.key, field.values[0]!]))); }} className="w-full rounded-lg border p-3"><option value="">Choose a product</option>{products.filter(row => row.category === category).map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select>}</Field>
        {product?.customisation?.options.map(field => <Field label={field.label} key={field.key}>{id => <select id={id} required disabled={busy || uncertain} value={options[field.key] || ""} onChange={e => changeOptions({ ...options, [field.key]: e.target.value })} className="w-full rounded-lg border p-3">{field.values.map(value => <option key={value}>{value}</option>)}</select>}</Field>)}
        <Field label="Requested material">{id => <Input id={id} name="material" defaultValue="Ask PHULO" required maxLength={100} placeholder="Your material, or Ask PHULO" disabled={busy || uncertain} />}</Field>
        <Field label="Print size (include units)">{id => <Input id={id} name="size" required maxLength={100} placeholder="e.g. 12 × 18 inches" disabled={busy || uncertain} />}</Field>
        <Field label="Printing method">{id => <Input id={id} name="printing" defaultValue="Ask PHULO" required maxLength={100} placeholder="Your printing method, or Ask PHULO" disabled={busy || uncertain} />}</Field>
        <Field label="Quantity">{id => <Input id={id} name="quantity" type="number" min={1} max={10000} step={1} defaultValue={1} required disabled={busy || uncertain} />}</Field>
      </div>}
      {product?.customisation && <section className="space-y-3 rounded-xl border p-4"><h2 className="font-semibold">Customise this product in its template</h2><p className="text-sm">Choose an existing template, position your image, then approve the product preview. You will return here with your final design attached. No AI credits are used.</p><Button type="button" disabled={busy || uncertain} onClick={() => { if (design?.artworkApproved) setEditorOpen(true); else setChoosingTemplate(true); }}>{design?.artworkApproved ? "Edit approved design" : "Choose template & customise"}</Button>{design?.artworkApproved && <><p role="status" className="text-sm text-emerald-800">Customised preview approved and attached to this order.</p><StudioPreview settings={design} side={design.productOptions?.sides === "Back only" ? "back" : "front"} />{design.studio?.twoSided && design.productOptions?.sides !== "Back only" && <StudioPreview settings={design} side="back" />}</>}</section>}
      {product && !product.customisation && <p className="rounded-lg bg-slate-50 p-3 text-sm">This product goes directly to a print order request with your selected artwork. No template step is needed.</p>}
      <p className="text-sm font-semibold">2. Contact and delivery</p>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Name">{id => <Input id={id} name="name" defaultValue={user?.name} minLength={2} maxLength={100} required disabled={busy || uncertain} />}</Field><Field label="Phone / WhatsApp">{id => <Input id={id} name="phone" type="tel" pattern="[+0-9 ()-]{8,20}" maxLength={20} required disabled={busy || uncertain} />}</Field></div>
      <Field label="Delivery address">{id => <Textarea id={id} name="address" maxLength={1000} required disabled={busy || uncertain} />}</Field>
      <Field label="Additional instructions (optional)">{id => <Textarea id={id} name="notes" maxLength={2000} disabled={busy || uncertain} />}</Field>
      <label className="flex items-start gap-3 text-sm"><input name="reviewed" type="checkbox" required disabled={busy || uncertain} className="mt-1" /><span>I selected this artwork for my print request. PHULO will check print suitability and confirm the final price before production.</span></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {uncertain ? <Button asChild><a href="#account" onClick={onClose}>Check my orders</a></Button> : <Button type="submit" className="w-full" disabled={!product || loading || busy || (!!product.customisation && !design?.artworkApproved)}>{busy ? "Submitting order…" : "Submit order request"}</Button>}
      <p className="text-xs text-slate-500">Awaiting PHULO approval → final price → payment or eligible Cash on Delivery. No charge on submission.</p>
    </form>}
  </DialogContent></Dialog>
    <DesignEditor open={editorOpen} onOpenChange={setEditorOpen} startInEditor product={product} initial={design} quantity={Number((formRef.current?.elements.namedItem("quantity") as HTMLInputElement | null)?.value) || 1} onSignIn={() => setError("Sign in again before customising your product.")} onApply={settings => { setDesign(settings); if (settings.productOptions) setOptions(settings.productOptions); setError(""); }} />
  </>;
}
