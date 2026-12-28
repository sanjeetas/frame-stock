import { containerIdPattern, measurementIdPattern } from "../web/tag-manager.js";
import { z } from "zod";
const schema = z.object({
  GTM_CONTAINER_ID: z.preprocess(value => typeof value === "string" ? value.trim() || undefined : value, z.string().regex(containerIdPattern, "Use a GTM container ID such as GTM-XXXXXXX").optional()),
  GA4_MEASUREMENT_ID: z.preprocess(value => typeof value === "string" ? value.trim() || undefined : value, z.string().regex(measurementIdPattern, "Use a GA4 measurement ID such as G-XXXXXXX").optional()),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  AI_DESIGN_ENABLED: z.preprocess(v => typeof v === "boolean" ? String(v) : v, z.enum(["true", "false"]).default("false")).transform(v => v === "true"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_IMAGE_MODEL: z.string().regex(/^gpt-image-[a-z0-9.-]+$/).default("gpt-image-2.5-sunburst"),
  AI_DESIGN_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
  AI_DESIGN_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(10),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  MONGODB_URI: z.string().min(1),
  FRONTEND_ORIGIN: z.url().default("http://localhost:5173"),
  FRONTEND_ORIGIN_SECONDARY: z.preprocess(value => value === "" ? undefined : value, z.url().optional()),
  ACCESS_TOKEN_SECRET: z.string().min(32),
  CSRF_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(900)
    .default(600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(0),
  UPLOAD_STORAGE_LIMIT_MB: z.coerce.number().int().min(1).max(400).default(400),
});
export type Config = z.infer<typeof schema>;
export function parseConfig(
  input: NodeJS.ProcessEnv | Record<string, unknown>,
): Config {
  const env = schema.parse({
    ...input,
    FRONTEND_ORIGIN:
      input.FRONTEND_ORIGIN ||
      input.RENDER_EXTERNAL_URL ||
      "http://localhost:5173",
  });
  if (env.AI_DESIGN_ENABLED && !env.OPENAI_API_KEY?.trim()) throw new Error("OPENAI_API_KEY is required when AI_DESIGN_ENABLED=true");
  const frontend = new URL(env.FRONTEND_ORIGIN);
  if (!["http:", "https:"].includes(frontend.protocol))
    throw new Error("Frontend origin must use HTTP or HTTPS");
  if (env.NODE_ENV === "production" && frontend.protocol !== "https:")
    throw new Error("Production frontend must use HTTPS");
  env.FRONTEND_ORIGIN = frontend.origin;
  if (env.FRONTEND_ORIGIN_SECONDARY) {
    const secondary = new URL(env.FRONTEND_ORIGIN_SECONDARY);
    if (!["http:", "https:"].includes(secondary.protocol) || secondary.username || secondary.password)
      throw new Error("Secondary frontend origin must be an HTTP or HTTPS origin without credentials");
    if (env.NODE_ENV === "production" && secondary.protocol !== "https:")
      throw new Error("Production secondary frontend must use HTTPS");
    env.FRONTEND_ORIGIN_SECONDARY = secondary.origin;
  }
  if (env.COOKIE_SAME_SITE === "none" && env.NODE_ENV !== "production")
    throw new Error("SameSite=None requires production HTTPS cookies");
  if (env.ACCESS_TOKEN_SECRET === env.CSRF_SECRET)
    throw new Error("Use separate access-token and CSRF secrets");
  return env;
}
