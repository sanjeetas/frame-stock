# PHULO order approval and payments

## Owner checklist (हिंदी)

1. Admin account से वेबसाइट में Sign in करें और `/#admin` खोलें।
2. **Orders & HD access** में customer का address, quantity, artwork और delivery details जाँचें। Final total में delivery और लागू tax सहित ग्राहक से तय की गई रकम भरें। **Approve order** दबाकर amount confirm करें। Approval कोई payment नहीं काटता।
3. Customer के **My account** में Approved by PHULO और approved total दिखेगा। Physical products और delivery address वाले orders पर **Cash on Delivery** चुन सकते हैं। Digital downloads पर COD नहीं है।
4. Online payment account जुड़ने के बाद ही **Pay online with Razorpay** खुलेगा। UPI/card details Razorpay checkout में जाते हैं, PHULO forms में नहीं।
5. Online orders पर captured payment verify होने के बाद dispatch करें। COD में delivery और रकम मिलने की पुष्टि करें। फिर Completed करें। Digital originals केवल completed/verified orders के मालिक को मिलते हैं।
6. Payment setup tab में यही setup और operating instructions मिलेंगे। Dashboard के status cards से pending, confirmed, dispatched, completed और cancelled orders filter कर सकते हैं।

## Razorpay चालू करने के लिए क्या चाहिए

- अपना Razorpay business account: https://dashboard.razorpay.com/
- Account activation में Razorpay आपके business type के अनुसार identity/KYC, business और bank details माँगेगा। Settlement bank account अपनी business details के अनुसार भरें; documents केवल Razorpay में दें।
- असली business/contact details तथा shipping/delivery, cancellation/refund, privacy और terms policies अपनी website पर सही publish करें। Razorpay की website verification पूरी करें। इस implementation ने आपके behalf पर कोई legal/business details नहीं गढ़ी हैं।
- पहले staging site पर Test Mode integration check करें। Production पर test keys से वास्तविक orders paid नहीं किए जा सकते।
- Live account approval और website verification के बाद Live Key ID और Key Secret बनाइए। Render → PHULO service → Environment में `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` डालिए। Secrets chat, Git या browser admin forms में न डालें।
- Razorpay dashboard में webhook बनाएँ: `https://phulo-mern-b4n2.onrender.com/api/payments/razorpay/webhook`। Strong webhook secret बनाकर Razorpay और Render के `RAZORPAY_WEBHOOK_SECRET` में वही value रखें। `payment.captured` और `refund.processed` events चुनें। Razorpay में automatic capture enable करें।
- तीनों settings save करके deploy करें। सभी credentials मौजूद होने और live key mode होने पर online checkout उपलब्ध होता है। यह readiness केवल configuration जाँच है; merchant approval, valid credentials और webhook delivery अलग से verify करें।
- Activation के बाद controlled payment, duplicate callback, reload/webhook और refund checks करें। इस बदलाव की development tests mocked provider पर हैं; कोई real payment नहीं किया गया है।

API keys guide: https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/
Standard checkout: https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/
Webhook validation: https://razorpay.com/docs/webhooks/validate-test/

## Safety and operational limits

The API authenticates the order owner and enforces admin-only approval and CSRF on mutations. Customer-supplied totals are rejected. Approved totals are immutable; provider amounts use integer paise. Concurrent checkout creation has a database reservation and returns an existing provider order on retry. A COD selection cannot overwrite a started online checkout. Failed/uncertain payment attempts never automatically retry a charge or mark an order paid.

The checkout callback is verified with a server-side HMAC using the stored provider order ID; the server also fetches the payment and verifies its order, amount, currency and captured state. Webhooks verify the signature over raw bytes. Repeated capture callbacks are idempotent. Authorized-only payments await capture. Payment does not auto-complete an order or unlock digital files.

A provider timeout or process failure during provider-order creation leaves a reservation for reconciliation; it is not automatically cleared. Search the PHULO order ID in Razorpay receipts and contact the site administrator to reconcile before retrying. This protects against duplicate checkout orders, but does not implement automated reconciliation tooling.

Refunds are issued in the Razorpay dashboard, not this admin panel. Signed refund notifications fetch the provider payment and record the cumulative refund, flag the order for review and block online digital downloads pending review. Out-of-order capture events do not undo that flag. Online orders cannot be cancelled while payment is unsettled; a full provider-recorded refund permits cancellation for statuses that allow cancellation. Completed orders are not reopened.

This release provides order review/approval, agreed total, COD selection, captured online payment, fulfilment status, basic order counts and payment setup instructions. It does not add inventory accounting, automated shipping labels, tax invoices, return requests or automatic refunds. Product/image management and private download controls remain in the existing admin panel.

The public `/#payment-preview` page uses fictional data and local state only. Its simulated approval/payment controls do not call order or payment APIs.
