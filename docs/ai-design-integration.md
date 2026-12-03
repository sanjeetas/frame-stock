# AI design integration

The existing local upload/sample demo remains free of provider requests. Real image generation and uploaded-image editing use the OpenAI Images API, with private account-owned images and chat history. The integration is disabled by default.

## Activate on the existing Render service

1. Set up an OpenAI API project with usage billing and access to the selected image model. A ChatGPT subscription does not supply API credits.
2. Add `OPENAI_API_KEY` in Render → service → Environment using a project API key. Never put it in chat, client-side variables, Git, or `.env.example`.
3. Set `AI_DESIGN_ENABLED=true`. Optionally set `OPENAI_IMAGE_MODEL` (default `gpt-image-2.5-sunburst`), `AI_DESIGN_DAILY_LIMIT` (default 3 attempts per account), and `AI_DESIGN_GLOBAL_DAILY_LIMIT` (default 10 attempts site-wide) and deploy.
4. Sign in, open AI editing, upload a PNG/JPG/WebP, and request an edit. Review the first actual result and provider usage before broad access. Set `AI_DESIGN_ENABLED=false` and redeploy to disable new requests.

Image generation incurs provider charges. Daily limits count attempts, including provider errors; they are not currency budgets. Set billing controls in the provider project too. The adapter requests one low-quality PNG per call and never automatically retries a billable request.

## Behaviour and limits

Uploads are limited to 8 MB and 25 megapixels. Existing storage sanitization converts images to private PNGs up to 1600 pixels; this is a preview workflow, not a promise of print-ready vector artwork or exact physical dimensions. Each account has at most 30 stored images and 30 chats, with 20 requests per chat. Existing site storage quota applies. Image text and design details require human review before printing.

Each edit uses the selected image (normally the latest result) and the new instruction. Chats store requests and results; this does not perform a web search. Source images and instructions are sent to OpenAI only on Send in enabled AI mode. Images and jobs enforce authenticated ownership and mutation requests require CSRF. Account IDs protect against asynchronous account switches.

MongoDB stores job status, request IDs, quotas and a global provider lease. Duplicate request IDs reuse the existing job. One request runs site-wide at a time; busy requests fail without a provider call. Work is not automatically restarted after a server interruption. A request unconfirmed after five minutes is marked failed when checked, and is never automatically retried.

Tests use a fake provider to verify request format, private uploads, ownership, idempotency, quotas and error handling without paid calls. A real provider smoke test requires the owner's API configuration.

Official API guide: https://developers.openai.com/api/docs/guides/image-generation

## Credit and rate-limit troubleshooting

HTTP 429 is classified using bounded, allowlisted OpenAI error identifiers: credit/billing quota, rate limits, or unknown quota/rate-limit rejection. Raw provider messages, prompts, credentials and response bodies are never exposed in chat or diagnostic logs. Failed job records preserve a safe application error code and their original timestamp. Refreshing a failed chat does not regenerate an image; a new request must be explicitly sent.

When the enabled service starts, one read-only model metadata request checks the configured model and key without generating an image. `AI_CONNECTION_CHECK` logs contain only metadata status, the configured model, an allowlisted error code and, when available, the final six characters of the connected organization/project IDs. This does not verify credit balance or image billing access. `AI_IMAGE_PROVIDER_FAILURE` logs contain only the safe application code.

After purchasing credits, confirm the funded API organization/project is the one connected to the website key. Credits in another organization do not fund this key. Check image-model limits as well; credits do not eliminate rate limits. Do not purchase more credits solely because a historical failed chat still shows an error.

Explicit billing, authentication, model-access and rate-limit rejections restore
both daily reservations. Each ledger records the refunded job ID atomically with
the decrement, so restarts and concurrent recovery cannot refund twice. Startup
recovers these failures from the last three days, including the original exact
429 message. Successful requests, timeouts and unusable results retain their
reservations because provider work may have been billed. This restores site
allowance only; it does not refund an OpenAI payment or automatically retry.
