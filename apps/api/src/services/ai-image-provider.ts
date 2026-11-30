import sharp from "sharp";
import type { Config } from "../config/env.js";
import { AppError } from "../lib.js";
export async function generateAiImage(config: Config, prompt: string, source?: Buffer, transport: typeof fetch = fetch) {
  let body: BodyInit;
  const headers: Record<string, string> = { Authorization: `Bearer ${config.OPENAI_API_KEY}` };
  const instruction = "Create or edit a design for a printing customer. Follow the requested change. For an uploaded design, preserve its identity, lettering and all elements not requested to change. Return one finished design image without extra captions or a website interface. Customer request: " + prompt;
  let size = "1024x1024";
  if (source) {
    const meta = await sharp(source).metadata();
    size = (meta.width || 1) > (meta.height || 1) ? "1536x1024" : (meta.height || 1) > (meta.width || 1) ? "1024x1536" : size;
    const form = new FormData(); form.set("model", config.OPENAI_IMAGE_MODEL); form.set("prompt", instruction);
    form.set("n", "1"); form.set("quality", "low"); form.set("size", size); form.set("output_format", "png");
    form.set("image[]", new Blob([new Uint8Array(source)], { type: "image/png" }), "customer-design.png"); body = form;
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({ model: config.OPENAI_IMAGE_MODEL, prompt: instruction, n: 1, quality: "low", size, output_format: "png" });
  }
  let response: Response;
  try { response = await transport(`https://api.openai.com/v1/images/${source ? "edits" : "generations"}`, { method: "POST", headers, body, signal: AbortSignal.timeout(150000), redirect: "error" }); }
  catch { throw new AppError(502, "AI_PROVIDER_UNAVAILABLE", "AI did not return a result. The request is not retried automatically. Check your chat before trying again."); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AppError(502, "AI_PROVIDER_REJECTED", response.status === 401 || response.status === 403 ? "The site's AI connection needs attention. Contact PHULO." : response.status === 429 ? "The AI provider allowance is unavailable. Contact PHULO or try later." : "AI could not complete this request. Try a different design instruction.");
  }
  if (!response.body) throw new AppError(502, "AI_OUTPUT_INVALID", "AI returned no image.");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    bytes += value.length;
    if (bytes > 24 * 1024 * 1024) { await reader.cancel(); throw new AppError(502, "AI_OUTPUT_LIMIT", "AI returned an image larger than the site's limit."); }
    chunks.push(value);
  }
  let data: unknown;
  try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new AppError(502, "AI_OUTPUT_INVALID", "AI returned no usable image."); }
  const encoded = (data as { data?: { b64_json?: unknown }[] })?.data?.[0]?.b64_json;
  if (typeof encoded !== "string" || !encoded.length || encoded.length > 22 * 1024 * 1024 || !/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)) throw new AppError(502, "AI_OUTPUT_INVALID", "AI returned no usable image.");
  const image = Buffer.from(encoded, "base64");
  try { const meta = await sharp(image, { limitInputPixels: 25000000 }).metadata(); if (meta.format !== "png") throw Error(); }
  catch { throw new AppError(502, "AI_OUTPUT_INVALID", "AI returned no usable PNG image."); }
  return image;
}
