import { createHmac, timingSafeEqual } from "node:crypto";
import type { Config } from "../config/env.js";
import { AppError } from "../lib.js";
import { Order, orderDto } from "../models/order.model.js";
import { ownedOrder } from "./order.service.js";
export function paymentReadiness(config: Config) {
  const configured = !!(config.RAZORPAY_KEY_ID?.trim() && config.RAZORPAY_KEY_SECRET?.trim() && config.RAZORPAY_WEBHOOK_SECRET?.trim());
  const testMode = config.RAZORPAY_KEY_ID?.startsWith("rzp_test_") ?? false;
  const ready = configured && /^rzp_(test|live)_[a-zA-Z0-9]+$/.test(config.RAZORPAY_KEY_ID || "") && (config.NODE_ENV !== "production" || !testMode);
  return { configured, ready, testMode, live: ready && !testMode, provider: "razorpay" };
}
export function validSignature(data: string | Buffer, signature: string, secret: string) {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(data).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
export function createPaymentService(config: Config, transport: typeof fetch = fetch) {
  const ensure = () => { if (!paymentReadiness(config).ready) throw new AppError(503, "PAYMENT_SETUP_REQUIRED", "Online payment is not connected yet. Choose Cash on Delivery for eligible approved orders, or contact PHULO."); };
  async function provider(path: string, body?: object) {
    let response: Response;
    try {
      response = await transport("https://api.razorpay.com/v1/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Basic " + Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString("base64"), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", signal: AbortSignal.timeout(20000) });
    } catch { throw new AppError(502, "PAYMENT_UNCONFIRMED", "Payment connection interrupted. Check this order before retrying; no payment is marked paid without verification."); }
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new AppError(502, response.status >= 500 ? "PAYMENT_UNCONFIRMED" : "PAYMENT_PROVIDER_REJECTED", "The payment provider could not complete this request. Contact PHULO."); }
    if (!response.body) throw new AppError(502, "PAYMENT_UNCONFIRMED", "Payment provider returned an unexpected response.");
    const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
    for (;;) { const part = await reader.read(); if (part.done) break; bytes += part.value.length; if (bytes > 100000) { await reader.cancel(); throw new AppError(502, "PAYMENT_UNCONFIRMED", "Payment provider returned an unexpected response."); } chunks.push(part.value); }
    const text = Buffer.concat(chunks).toString("utf8");
    try { return JSON.parse(text); } catch { throw new AppError(502, "PAYMENT_UNCONFIRMED", "Payment provider returned an unexpected response."); }
  }
  async function confirm(entity: any) {
    if (!entity || typeof entity.order_id !== "string" || typeof entity.id !== "string") throw new AppError(400, "PAYMENT_INVALID", "Invalid payment details.");
    const order = await Order.findOne({ razorpayOrderId: entity.order_id });
    if (!order) throw new AppError(404, "PAYMENT_ORDER_MISSING", "Payment order needs merchant reconciliation.");
    if (entity.amount !== order.razorpayAmount || entity.currency !== "INR") throw new AppError(409, "PAYMENT_AMOUNT_MISMATCH", "Payment amount does not match the approved order.");
    if (Number.isSafeInteger(entity.amount_refunded) && entity.amount_refunded > 0) {
      const reviewed = await Order.findOneAndUpdate({ _id: order._id }, { $set: { paymentStatus: "review", paymentMethod: "online", razorpayPaymentId: entity.id }, $max: { refundedAmount: entity.amount_refunded } }, { returnDocument: "after" });
      return orderDto(reviewed || order);
    }
    if (entity.status !== "captured" || entity.captured !== true) return orderDto(order);
    const updated = await Order.findOneAndUpdate({ _id: order._id, razorpayOrderId: entity.order_id, paymentStatus: { $nin: ["paid", "review"] } }, { $set: { paymentMethod: "online", paymentStatus: order.status === "cancelled" ? "review" : "paid", razorpayPaymentId: entity.id, paidAt: new Date() } }, { returnDocument: "after" });
    return orderDto(updated || order);
  }
  return {
    async checkout(id: string, owner: string) {
      ensure();
      let order = await ownedOrder(id, owner);
      if (order.status !== "confirmed" || !order.approvedAt || order.approvedTotal == null || ["paid", "review"].includes(order.paymentStatus)) throw new AppError(409, "PAYMENT_NOT_AVAILABLE", "Only approved, unpaid orders can open online checkout.");
      const amount = Math.round(order.approvedTotal * 100);
      if (!Number.isSafeInteger(amount) || amount < 100) throw new AppError(400, "PAYMENT_AMOUNT", "Online payment requires an approved amount of at least ₹1.");
      if (!order.razorpayOrderId) {
        const claimed = await Order.findOneAndUpdate({ _id: id, owner, status: "confirmed", approvedAt: { $ne: null }, razorpayOrderId: { $exists: false }, razorpayCreatingAt: null, paymentStatus: { $nin: ["paid", "review", "initiated"] } }, { $set: { razorpayCreatingAt: new Date() } }, { returnDocument: "after" });
        if (!claimed) throw new AppError(409, "PAYMENT_INITIALIZING", "Checkout is being prepared or needs merchant confirmation. Refresh this order before trying again.");
        try {
          const remote = await provider("orders", { amount, currency: "INR", receipt: id, partial_payment: false, notes: { phulo_order_id: id } });
          if (!/^order_[a-zA-Z0-9]+$/.test(remote.id) || remote.amount !== amount || remote.currency !== "INR" || remote.receipt !== id) throw new AppError(502, "PAYMENT_UNCONFIRMED", "Payment order needs merchant confirmation.");
          const saved = await Order.findOneAndUpdate({ _id: id, status: "confirmed", razorpayOrderId: { $exists: false } }, { $set: { razorpayOrderId: remote.id, razorpayAmount: amount, paymentMethod: "online", paymentStatus: "initiated" }, $unset: { razorpayCreatingAt: 1 } }, { returnDocument: "after" });
          if (!saved) throw new AppError(409, "PAYMENT_ORDER_CHANGED", "Order changed while checkout was prepared. Do not pay; contact PHULO.");
          order = saved;
        } catch (error) {
          // Keep the reservation on uncertain provider responses; never create a second provider order blindly.
          if (error instanceof AppError && error.code === "PAYMENT_PROVIDER_REJECTED") await Order.updateOne({ _id: id, razorpayOrderId: { $exists: false } }, { $unset: { razorpayCreatingAt: 1 } });
          throw error;
        }
      }
      return { keyId: config.RAZORPAY_KEY_ID, orderId: order.razorpayOrderId, amount: order.razorpayAmount, currency: "INR", testMode: paymentReadiness(config).testMode, name: order.name, contact: order.phone };
    },
    async verify(id: string, owner: string, paymentId: string, remoteOrderId: string, signature: string) {
      ensure(); const order = await ownedOrder(id, owner);
      if (!order.razorpayOrderId || remoteOrderId !== order.razorpayOrderId || !validSignature(`${order.razorpayOrderId}|${paymentId}`, signature, config.RAZORPAY_KEY_SECRET!)) throw new AppError(400, "PAYMENT_SIGNATURE", "Payment verification failed. No payment has been marked paid.");
      const entity = await provider("payments/" + paymentId);
      if (entity.id !== paymentId || entity.order_id !== order.razorpayOrderId) throw new AppError(409, "PAYMENT_ORDER_MISMATCH", "Payment belongs to a different order.");
      return confirm(entity);
    },
    async webhook(raw: Buffer, signature: string) {
      ensure();
      if (!validSignature(raw, signature, config.RAZORPAY_WEBHOOK_SECRET!)) throw new AppError(400, "PAYMENT_SIGNATURE", "Invalid webhook signature.");
      let event: any; try { event = JSON.parse(raw.toString("utf8")); } catch { throw new AppError(400, "PAYMENT_INVALID", "Invalid webhook body."); }
      if (event.event === "payment.captured") await confirm(event.payload?.payment?.entity);
      else if (event.event === "refund.processed") {
        const refund = event.payload?.refund?.entity;
        if (typeof refund?.payment_id === "string" && /^pay_[a-zA-Z0-9]+$/.test(refund.payment_id)) await confirm(await provider("payments/" + refund.payment_id));
      }
      return { received: true };
    },
  };
}
