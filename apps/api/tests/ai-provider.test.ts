import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { parseConfig } from "../src/config/env.js";
import { generateAiImage } from "../src/services/ai-image-provider.js";
const values = { NODE_ENV: "test", MONGODB_URI: "mongodb://127.0.0.1/test", ACCESS_TOKEN_SECRET: "access-".repeat(8), CSRF_SECRET: "csrf-".repeat(10) };
const config = parseConfig({ ...values, AI_DESIGN_ENABLED: "true", OPENAI_API_KEY: "fake-server-key" });
test("AI activation is off by default and requires a server-side key", () => {
  assert.equal(parseConfig(values).AI_DESIGN_ENABLED, false);
  assert.throws(() => parseConfig({ ...values, AI_DESIGN_ENABLED: "true" }), /OPENAI_API_KEY/);
  assert.equal(parseConfig({ ...config }).AI_DESIGN_ENABLED, true);
});
test("provider generation and edit requests are bounded and preserve the supplied image", async () => {
  const png = await sharp({ create: { width: 16, height: 8, channels: 3, background: "blue" } }).png().toBuffer();
  let calls = 0;
  const transport: typeof fetch = async (url, init) => {
    calls++;
    assert.equal((init!.headers as Record<string, string>).Authorization, "Bearer fake-server-key");
    assert.equal(init!.redirect, "error");
    assert.ok(init!.signal);
    if (calls === 1) {
      assert.equal(String(url), "https://api.openai.com/v1/images/generations");
      const body = JSON.parse(String(init!.body)); assert.equal(body.n, 1); assert.equal(body.quality, "low"); assert.ok(body.prompt.includes("My new logo"));
    } else {
      assert.equal(String(url), "https://api.openai.com/v1/images/edits");
      const body = init!.body as FormData; assert.equal(body.get("n"), "1"); assert.equal(body.get("size"), "1536x1024");
      assert.deepEqual(Buffer.from(await (body.get("image[]") as Blob).arrayBuffer()), png);
    }
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  };
  assert.deepEqual(await generateAiImage(config, "My new logo", undefined, transport), png);
  assert.deepEqual(await generateAiImage(config, "Make the background green", png, transport), png);
  assert.equal(calls, 2);
});
test("provider failures do not expose raw error bodies or retry billable calls", async () => {
  let calls = 0;
  await assert.rejects(generateAiImage(config, "Test", undefined, async () => { calls++; return Response.json({ error: { message: "private-provider-data fake-server-key" } }, { status: 401 }); }), error => {
    assert.ok(error instanceof Error); assert.doesNotMatch(error.message, /private-provider-data|fake-server-key/); return true;
  });
  assert.equal(calls, 1);
  await assert.rejects(generateAiImage(config, "Test", undefined, async () => Response.json({ data: [{ url: "http://127.0.0.1/private" }] })), /usable image/);
  await assert.rejects(generateAiImage(config, "Test", undefined, async () => Response.json({ data: [{ b64_json: Buffer.from('<svg onload="bad"/>').toString("base64") }] })), /usable PNG/);
});

test("provider credit errors, rate limits and unknown 429 errors remain distinct and safe", async () => {
  const { AppError } = await import("../src/lib.js");
  for (const [providerCode, expected] of [["insufficient_quota", "AI_PROVIDER_CREDITS"], ["credit_balance_exhausted", "AI_PROVIDER_CREDITS"], ["billing_hard_limit_reached", "AI_PROVIDER_CREDITS"], ["rate_limit_exceeded", "AI_PROVIDER_RATE_LIMIT"], ["requests_limit_reached", "AI_PROVIDER_RATE_LIMIT"], ["fake-server-key", "AI_PROVIDER_QUOTA_UNKNOWN"]]) {
    let calls = 0;
    await assert.rejects(generateAiImage(config, "Do not actually generate", undefined, async () => { calls++; return Response.json({ error: { code: providerCode, message: "private-provider-data fake-server-key" } }, { status: 429 }); }), error => {
      assert.ok(error instanceof AppError); assert.equal(error.code, expected); assert.doesNotMatch(error.message, /fake-server-key|private-provider-data/); return true;
    });
    assert.equal(calls, 1);
  }
  await assert.rejects(generateAiImage(config, "Do not actually generate", undefined, async () => new Response("x".repeat(70000), { status: 429 })), /quota or rate-limit/);
});

test("AI connection check only reads model metadata and never exposes keys or raw errors", async () => {
  const { checkAiConnection } = await import("../src/services/ai-connection-check.js");
  let calls = 0;
  const result = await checkAiConnection(config, async (url, init) => {
    calls++; assert.equal(String(url), "https://api.openai.com/v1/models/gpt-image-2.5-sunburst");
    assert.equal(init?.method, undefined); assert.equal(init?.body, undefined);
    return Response.json({ id: config.OPENAI_IMAGE_MODEL }, { headers: { "openai-organization": "org-123456abcdef", "openai-project": "proj_123456abcdef" } });
  });
  assert.equal(result.state, "model_metadata_accessible"); assert.equal("organizationEnding" in result && result.organizationEnding, "abcdef"); assert.equal(calls, 1);
  const denied = await checkAiConnection(config, async () => Response.json({ error: { code: "fake-server-key", message: "private-provider-data" } }, { status: 403 }));
  assert.doesNotMatch(JSON.stringify(denied), /fake-server-key|private-provider-data/);
  assert.equal((await checkAiConnection(parseConfig(values), async () => { throw Error("must not run"); })).state, "disabled");
});

test("missing model metadata can list safe image model names without generating anything", async () => {
  const { checkAiConnection } = await import("../src/services/ai-connection-check.js"); let calls = 0;
  const result = await checkAiConnection(config, async (url, init) => {
    calls++; assert.equal(init?.body, undefined);
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'gpt-image-2' }, { id: 'private-provider-data fake-server-key' }] });
    return Response.json({ error: { code: 'model_not_found' } }, { status: 404 });
  });
  assert.equal(calls, 2); assert.deepEqual('availableImageModels' in result && result.availableImageModels, ['gpt-image-2']);
  assert.doesNotMatch(JSON.stringify(result), /private-provider-data|fake-server-key/);
});

test("transparent background edits use PNG and explicitly request provider transparency", async () => {
  const png = await sharp({ create: { width: 16, height: 16, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0 } } }).png().toBuffer();
  let calls = 0;
  const result = await generateAiImage(config, "Remove the background", png, async (_url, init) => {
    calls++; const form = init!.body as FormData;
    assert.equal(form.get("background"), "transparent"); assert.equal(form.get("output_format"), "png"); assert.equal(form.get("n"), "1");
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  }, { transparentBackground: true });
  assert.equal(calls, 1); assert.equal((await sharp(result).metadata()).hasAlpha, true);
});
