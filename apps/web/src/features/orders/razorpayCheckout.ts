import { api } from "../../lib/api";
import type { Order } from "../../types";
interface Receipt { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
interface CheckoutOptions { key: string; order_id: string; amount: number; currency: string; name: string; description: string; prefill: { name: string; contact: string }; handler: (receipt: Receipt) => void; modal: { ondismiss: () => void }; theme: { color: string } }
declare global { interface Window { Razorpay?: new (options: CheckoutOptions) => { open(): void; on(event: string, callback: () => void): void } } }
let loading: Promise<void> | undefined;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!loading) loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script"); script.src = "https://checkout.razorpay.com/v1/checkout.js"; script.async = true;
    const timer = setTimeout(() => { script.remove(); loading = undefined; reject(new Error("Razorpay checkout did not load. Check your connection and try again.")); }, 20000);
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => { clearTimeout(timer); script.remove(); loading = undefined; reject(new Error("Could not load Razorpay checkout.")); };
    document.head.appendChild(script);
  });
  return loading;
}
export async function payApprovedOrder(id: string, report: (message: string) => void): Promise<void> {
  await loadCheckout();
  const result = await api<{ keyId: string; orderId: string; amount: number; currency: string; testMode: boolean; name: string; contact: string }>(`/orders/${id}/checkout`, { method: "POST", body: {} });
  const checkout = result.data;
  if (!window.Razorpay) throw new Error("Payment checkout is unavailable.");
  const Razorpay = window.Razorpay;
  return new Promise<void>((resolve) => {
    let verifying = false;
    const instance = new Razorpay({ key: checkout.keyId, order_id: checkout.orderId, amount: checkout.amount, currency: checkout.currency, name: "PHULO Multi Graphics", description: "Approved order " + id.slice(-8).toUpperCase(), prefill: { name: checkout.name, contact: checkout.contact }, theme: { color: "#0e7490" }, modal: { ondismiss: () => { if (!verifying) { report("Checkout closed. Refresh your order to confirm its payment status before retrying."); resolve(); } } }, handler: receipt => {
      verifying = true;
      void api<Order>(`/orders/${id}/payment-verify`, { method: "POST", body: { paymentId: receipt.razorpay_payment_id, orderId: receipt.razorpay_order_id, signature: receipt.razorpay_signature } }).then(response => report(response.data.paymentStatus === "paid" ? "Payment verified by Razorpay. PHULO will process your approved order." : "Payment is awaiting capture confirmation. Refresh this order shortly; do not pay again.")).catch(() => report("We could not confirm the payment yet. Refresh your order or contact PHULO before paying again.")).finally(resolve);
    } });
    instance.on("payment.failed", () => report("Razorpay reported an unsuccessful attempt. Check your order/payment status before retrying."));
    instance.open();
  });
}
