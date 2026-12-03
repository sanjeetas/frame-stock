import { useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Input, Textarea } from "../../components/ui/input";
import { Field } from "../../components/Field";
import { api } from "../../lib/api";
import { apiBase } from "../../lib/utils";
import { useAuth } from "../auth/AuthProvider";
import type { Order, Product } from "../../types";

export function PrintDesignDialog({ imageId, onClose }: { imageId: string; onClose: () => void }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]), [loading, setLoading] = useState(true);
  const [category, setCategory] = useState(""), [productId, setProductId] = useState("");
  const [options, setOptions] = useState<Record<string, string>>({});
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [orderId, setOrderId] = useState("");
  const submitting = useRef(false);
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
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) || "").trim();
    if (!text("address") || !text("material") || !text("size") || !text("printing") || !form.get("reviewed")) { setError("Complete your print details and check the artwork confirmation."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      const result = await api<Order>("/orders", { method: "POST", body: {
        name: text("name"), phone: text("phone"), address: text("address"), notes: text("notes"),
        items: [{ productId: product.id, quantity: Number(form.get("quantity")), customization: {
          requirements: "Print the attached artwork. PHULO must confirm material, print size, resolution and final price before production.",
          ...(product.customisation ? { options } : {}),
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
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="max-w-3xl">
    <DialogTitle>Print this design</DialogTitle>
    <DialogDescription>Choose what to print, then send your order to PHULO. This form does not use AI credits or collect payment. Materials, resolution and final price will be confirmed before production.</DialogDescription>
    {orderId ? <div role="status" className="space-y-4 py-4"><h2 className="text-lg font-semibold">Order request received</h2><p>Your artwork and print details are attached. Reference: {orderId}</p><p>PHULO will review your request and approve the final price. Payment choices appear after approval.</p><Button asChild><a href="#account" onClick={onClose}>View my orders</a></Button></div> : <form onSubmit={submit} className="space-y-4">
      <img src={`${apiBase}/design-images/${imageId}`} alt="Selected artwork for this print order" className="mx-auto max-h-48 max-w-full rounded-lg object-contain" />
      <p className="text-sm font-semibold">1. Choose your product and print details</p>
      {loading ? <p role="status">Loading printing products…</p> : <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">{id => <select id={id} required disabled={busy || uncertain} value={category} onChange={e => { setCategory(e.target.value); setProductId(""); setOptions({}); }} className="w-full rounded-lg border p-3"><option value="">Choose a category</option>{[...new Set(products.map(row => row.category))].sort().map(value => <option key={value}>{value}</option>)}</select>}</Field>
        <Field label="Product">{id => <select id={id} required disabled={!category || busy || uncertain} value={productId} onChange={e => { setProductId(e.target.value); const next = products.find(row => row.id === e.target.value); setOptions(Object.fromEntries((next?.customisation?.options || []).map(field => [field.key, field.values[0]!]))); }} className="w-full rounded-lg border p-3"><option value="">Choose a product</option>{products.filter(row => row.category === category).map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select>}</Field>
        {product?.customisation?.options.map(field => <Field label={field.label} key={field.key}>{id => <select id={id} required disabled={busy || uncertain} value={options[field.key] || ""} onChange={e => setOptions(previous => ({ ...previous, [field.key]: e.target.value }))} className="w-full rounded-lg border p-3">{field.values.map(value => <option key={value}>{value}</option>)}</select>}</Field>)}
        <Field label="Requested material">{id => <Input id={id} name="material" defaultValue="Ask PHULO" required maxLength={100} placeholder="Your material, or Ask PHULO" disabled={busy || uncertain} />}</Field>
        <Field label="Print size (include units)">{id => <Input id={id} name="size" required maxLength={100} placeholder="e.g. 12 × 18 inches" disabled={busy || uncertain} />}</Field>
        <Field label="Printing method">{id => <Input id={id} name="printing" defaultValue="Ask PHULO" required maxLength={100} placeholder="Your printing method, or Ask PHULO" disabled={busy || uncertain} />}</Field>
        <Field label="Quantity">{id => <Input id={id} name="quantity" type="number" min={1} max={10000} step={1} defaultValue={1} required disabled={busy || uncertain} />}</Field>
      </div>}
      <p className="text-sm font-semibold">2. Contact and delivery</p>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Name">{id => <Input id={id} name="name" defaultValue={user?.name} minLength={2} maxLength={100} required disabled={busy || uncertain} />}</Field><Field label="Phone / WhatsApp">{id => <Input id={id} name="phone" type="tel" pattern="[+0-9 ()-]{8,20}" maxLength={20} required disabled={busy || uncertain} />}</Field></div>
      <Field label="Delivery address">{id => <Textarea id={id} name="address" maxLength={1000} required disabled={busy || uncertain} />}</Field>
      <Field label="Additional instructions (optional)">{id => <Textarea id={id} name="notes" maxLength={2000} disabled={busy || uncertain} />}</Field>
      <label className="flex items-start gap-3 text-sm"><input name="reviewed" type="checkbox" required disabled={busy || uncertain} className="mt-1" /><span>I selected this artwork for my print request. PHULO will check print suitability and confirm the final price before production.</span></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {uncertain ? <Button asChild><a href="#account" onClick={onClose}>Check my orders</a></Button> : <Button type="submit" className="w-full" disabled={!product || loading || busy}>{busy ? "Submitting order…" : "Submit order request"}</Button>}
      <p className="text-xs text-slate-500">Awaiting PHULO approval → final price → payment or eligible Cash on Delivery. No charge on submission.</p>
    </form>}
  </DialogContent></Dialog>;
}
