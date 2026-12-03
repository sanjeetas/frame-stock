import type { Config } from "../config/env.js";
import { boundedProviderJson, safeProviderCode } from "./ai-provider-errors.js";

/** Read-only model metadata: no image generation, prompts or paid retries. */
export async function checkAiConnection(config: Config, transport: typeof fetch = fetch) {
  if (!config.AI_DESIGN_ENABLED || !config.OPENAI_API_KEY?.trim()) return { state: "disabled" };
  try {
    const response = await transport(`https://api.openai.com/v1/models/${encodeURIComponent(config.OPENAI_IMAGE_MODEL)}`, { headers: { Authorization: `Bearer ${config.OPENAI_API_KEY}` }, redirect: "error", signal: AbortSignal.timeout(10000) });
    const body = await boundedProviderJson(response);
    const organization = response.headers.get("openai-organization") || "";
    const project = response.headers.get("openai-project") || "";
    let availableImageModels: string[] | undefined;
    if (response.status === 404) {
      try {
        const list = await transport("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${config.OPENAI_API_KEY}` }, redirect: "error", signal: AbortSignal.timeout(10000) });
        const metadata = await boundedProviderJson(list, 512 * 1024);
        if (list.ok && Array.isArray(metadata?.data)) availableImageModels = metadata.data.map((item: any) => item?.id).filter((value: unknown): value is string => typeof value === "string" && /^gpt-image-[a-zA-Z0-9.-]{1,60}$/.test(value)).slice(0, 10);
      } catch { /* Optional metadata access must never prevent server startup. */ }
    }
    return { state: response.ok ? "model_metadata_accessible" : "model_metadata_unavailable", httpStatus: response.status, ...(availableImageModels ? { availableImageModels } : {}), model: config.OPENAI_IMAGE_MODEL, providerCode: response.ok ? "none" : safeProviderCode(body), organizationEnding: /^org[-_][a-zA-Z0-9]{6,100}$/.test(organization) ? organization.slice(-6) : null, projectEnding: /^proj_[a-zA-Z0-9]{6,100}$/.test(project) ? project.slice(-6) : null };
  } catch { return { state: "metadata_check_unavailable" }; }
}
