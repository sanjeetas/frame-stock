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
