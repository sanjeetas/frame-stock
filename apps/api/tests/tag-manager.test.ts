import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import express from "express";
import request from "supertest";
import { renderTagManagerHtml, tagManagerNonce, webFrontend } from "../src/web/tag-manager.js";
import { parseConfig } from "../src/config/env.js";
import { createApp } from "../src/app.js";
const html = '<!doctype html><html><head><title>PHULO</title></head><body><div id="root"></div><script src="/assets/app.js"></script></body></html>';
const config = { NODE_ENV: "test", MONGODB_URI: "mongodb://127.0.0.1/test", ACCESS_TOKEN_SECRET: "a".repeat(48), CSRF_SECRET: "b".repeat(48) };

test("GTM accepts only public container IDs, defaults off and rejects script/URL injection", () => {
  assert.equal(parseConfig(config).GTM_CONTAINER_ID, undefined);
  assert.equal(parseConfig({ ...config, GTM_CONTAINER_ID: "  " }).GTM_CONTAINER_ID, undefined);
  assert.equal(parseConfig({ ...config, GTM_CONTAINER_ID: " GTM-ABC1234 " }).GTM_CONTAINER_ID, "GTM-ABC1234");
  for (const invalid of ['G-ABC1234', 'https://example.com', 'GTM-ABC1234\" onload=alert(1)', "<script>bad()</script>"]) assert.throws(() => parseConfig({ ...config, GTM_CONTAINER_ID: invalid }));
  assert.equal(renderTagManagerHtml(html), html);
  assert.throws(() => renderTagManagerHtml(html, "GTM-ABC1234", 'bad\"nonce'), /Invalid/);
});

test("GTM goes in head and immediately after body, keeps app assets and propagates the nonce", () => {
  const tagged = renderTagManagerHtml(html, "GTM-ABC1234", "0123456789abcdefghijklmn");
  assert.ok(tagged.indexOf('nonce="0123456789abcdefghijklmn"') < tagged.indexOf("</head>"));
  assert.ok(tagged.indexOf("<noscript>") < tagged.indexOf('<div id="root">'));
  assert.ok(tagged.includes("j.async=true")); assert.ok(tagged.includes("n.nonce||n.getAttribute('nonce')"));
  assert.ok(tagged.includes('src="/assets/app.js"'));
  assert.equal((tagged.match(/googletagmanager.com\/gtm.js/g) || []).length, 1);
  assert.equal((tagged.match(/googletagmanager.com\/ns.html/g) || []).length, 1);
  assert.throws(() => renderTagManagerHtml(tagged, "GTM-ABC1234", "0123456789abcdefghijklmn"), /already installed/);
});

test("runtime HTML uses fresh nonces and is not cached; JS files and disabled HTML stay static", async () => {
  const directory = await mkdtemp(join(tmpdir(), "phulo-gtm-"));
  try {
    await writeFile(join(directory, "index.html"), html); await writeFile(join(directory, "app.js"), "window.phulo=true;");
    const app = express(); app.use(tagManagerNonce("GTM-ABC1234")); app.use(await webFrontend(directory, "GTM-ABC1234"));
    const first = await request(app).get("/").expect(200).expect("Cache-Control", "no-store");
    const second = await request(app).get("/index.html").expect(200);
    assert.notEqual(first.text.match(/nonce="([^"]+)"/)![1], second.text.match(/nonce="([^"]+)"/)![1]);
    await request(app).get("/app.js").expect(200, "window.phulo=true;");
    const disabled = express(); disabled.use(await webFrontend(directory));
    await request(disabled).get("/").expect(200, html);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("GTM CSP permits its nonce and Google hosts without weakening Razorpay or enabling eval", async () => {
  const enabled = await createApp(parseConfig({ ...config, GTM_CONTAINER_ID: "GTM-ABC1234" }));
  const response = await request(enabled).get("/api/health").expect(200);
  const csp = response.headers["content-security-policy"] as string;
  assert.match(csp, /script-src[^;]*'nonce-/); assert.match(csp, /script-src[^;]*www.googletagmanager.com/);
  assert.match(csp, /frame-src[^;]*www.googletagmanager.com/); assert.match(csp, /connect-src[^;]*google-analytics.com/);
  assert.match(csp, /connect-src[^;]* https:\/\/analytics\.google\.com(?: |;|$)/);
  assert.match(csp, /script-src[^;]*checkout.razorpay.com/); assert.doesNotMatch(csp.match(/script-src[^;]*/)![0], /unsafe-inline|unsafe-eval/);
  const disabled = await createApp(parseConfig(config));
  const baseline = await request(disabled).get("/api/health").expect(200);
  assert.doesNotMatch(baseline.headers["content-security-policy"] as string, /googletagmanager|google-analytics|nonce-/);
});

test("the installed bootstrap queues one start event and loads the configured async container with its nonce", async () => {
  const { runInNewContext } = await import("node:vm");
  const tagged = renderTagManagerHtml(html, "GTM-ABC1234", "0123456789abcdefghijklmn");
  const code = [...tagged.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)]
    .find(match => match[1]?.includes("gtm.start"))![1]!;
  const loaded: Record<string, unknown>[] = [];
  const nonce = "0123456789abcdefghijklmn";
  const window: { dataLayer?: { event: string; "gtm.start": number }[] } = {};
  const document = { getElementsByTagName: () => [{ parentNode: { insertBefore: (node: Record<string, unknown>) => loaded.push(node) } }], createElement: () => ({ setAttribute(name: string, value: string) { (this as Record<string, unknown>)[name] = value; } }), querySelector: () => ({ nonce }) };
  runInNewContext(code, { window, document });
  assert.equal(loaded.length, 1); assert.equal(loaded[0]!.async, true);
  assert.equal(loaded[0]!.src, "https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234");
  assert.equal(loaded[0]!.nonce, nonce); assert.equal(window.dataLayer?.length, 1);
  assert.equal(window.dataLayer?.[0]?.event, "gtm.js");
  assert.equal(typeof window.dataLayer?.[0]?.["gtm.start"], "number");
});

test("hash routes queue one page view per storefront transition and keep the previous page as referrer", async () => {
  const { runInNewContext } = await import("node:vm");
  assert.doesNotMatch(renderTagManagerHtml(html, "GTM-ABC1234", "0123456789abcdefghijklmn"), /hashchange/);
  const tagged = renderTagManagerHtml(html, "GTM-ABC1234", "0123456789abcdefghijklmn", "G-ABC1234");
  const script = [...tagged.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)]
    .find(match => match[1]?.includes("hashchange"))![1]!;
  const location = { origin: "https://design.phulo.in", hash: "#library" };
  const commands: unknown[][] = [];
  let onHashChange = () => {};
  const window = { location, dataLayer: { push(args: ArrayLike<unknown>) { commands.push(Array.from(args)); } }, addEventListener(_name: string, handler: () => void) { onHashChange = handler; } };
  runInNewContext(script, { window });
  assert.equal(commands[0]?.[0], "set");
  assert.equal(commands.length, 1);
  assert.equal((commands[0]?.[1] as { page_location: string }).page_location, "https://design.phulo.in/library");
  for (const hash of ["#catalog", "#catalog", "#example-anchor", "#home", ""]) {
    location.hash = hash;
    onHashChange();
  }
  const views = commands.filter(command => command[0] === "event" && command[1] === "page_view");
  assert.deepEqual(views.map(command => ({ ...(command[2] as object) })), [
    { send_to: "G-ABC1234", page_location: "https://design.phulo.in/catalog", page_title: "Catalog | PHULO Multi Graphics", page_referrer: "https://design.phulo.in/library" },
    { send_to: "G-ABC1234", page_location: "https://design.phulo.in/", page_title: "Home | PHULO Multi Graphics", page_referrer: "https://design.phulo.in/catalog" },
  ]);
});
