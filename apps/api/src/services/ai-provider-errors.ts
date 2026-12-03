import { AppError } from "../lib.js";

// Only known provider identifiers survive. Raw messages may contain customer
// data, organization details or credentials and must never reach chats/logs.
const knownCodes = new Set(["insufficient_quota", "credit_balance_exhausted", "billing_hard_limit_reached", "billing_not_active", "rate_limit_exceeded", "requests_limit_reached", "model_not_found", "unsupported_model", "invalid_api_key"]);
export async function boundedProviderJson(response: Response, maxBytes = 65536): Promise<any> {
  if (!response.body) return null;
  const reader = response.body.getReader(); const parts: Uint8Array[] = []; let size = 0;
  try {
    for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > maxBytes) { await reader.cancel(); return null; } parts.push(value); }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch { await reader.cancel().catch(() => undefined); return null; }
}
export function safeProviderCode(body: any): string {
  for (const value of [body?.error?.code, body?.error?.type]) if (typeof value === "string" && knownCodes.has(value)) return value;
  return "unknown";
}
export async function imageProviderError(response: Response) {
  const code = safeProviderCode(await boundedProviderJson(response));
  if (["insufficient_quota", "credit_balance_exhausted", "billing_hard_limit_reached", "billing_not_active"].includes(code))
    return new AppError(502, "AI_PROVIDER_CREDITS", "OpenAI reports unavailable credits or billing quota for this site's connected API project. PHULO must check that the site's API key and funded billing organization match. Adding credits to another organization will not fix this request.");
  if (response.status === 429 && ["rate_limit_exceeded", "requests_limit_reached"].includes(code))
    return new AppError(502, "AI_PROVIDER_RATE_LIMIT", "OpenAI is rate-limiting image requests. Credits may still be available. Wait at least a minute before sending another request; PHULO may need to check the image-model limits.");
  if (response.status === 429)
    return new AppError(502, "AI_PROVIDER_QUOTA_UNKNOWN", "OpenAI rejected this request with a quota or rate-limit error (429). PHULO must check the connected API organization, available credits and image-model limits. This request was not retried automatically.");
  if (response.status === 401) return new AppError(502, "AI_PROVIDER_AUTH", "The site's OpenAI API key could not be authenticated. PHULO needs to check its server connection.");
  if (response.status === 403) return new AppError(502, "AI_PROVIDER_ACCESS", "OpenAI denied this project's image access. PHULO needs to check key permissions, model access and any required organization verification.");
  if (["model_not_found", "unsupported_model"].includes(code)) return new AppError(502, "AI_PROVIDER_MODEL", "The configured image model is not available to the site's API project. PHULO needs to check its model setting.");
  return new AppError(502, "AI_PROVIDER_REJECTED", "AI could not complete this request. It was not retried automatically. Contact PHULO if it continues.");
}
