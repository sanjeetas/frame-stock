import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { SignJWT } from "jose";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/config/env.js";
import { connectDatabase } from "../src/config/database.js";
import { User } from "../src/models/user.model.js";
import { Session, RefreshToken } from "../src/models/session.model.js";
import { Product } from "../src/models/product.model.js";
const origin = "http://localhost:5173",
  password = "A secure test passphrase 123!";
let repl: MongoMemoryReplSet,
  app: Awaited<ReturnType<typeof createApp>>,
  directory: string;
const config = parseConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/test",
  FRONTEND_ORIGIN: origin,
  ACCESS_TOKEN_SECRET: "access-secret-test-only-".repeat(3),
  CSRF_SECRET: "csrf-secret-test-only-".repeat(3),
});
type Agent = ReturnType<typeof request.agent>;
let alice: Agent,
  bob: Agent,
  admin: Agent,
  aliceId: string,
  bobId: string,
  adminId: string,
  csrfAlice: string,
  csrfBob: string,
  csrfAdmin: string;
const csrf = async (agent: Agent) =>
  (await agent.get("/api/auth/csrf").expect(200)).body.data.csrfToken as string;
const mutation = (
  agent: Agent,
  method: "post" | "patch" | "delete",
  path: string,
  token: string,
) => agent[method](path).set("Origin", origin).set("X-CSRF-Token", token);
async function register(agent: Agent, name: string, email: string) {
  const token = await csrf(agent);
  const res = await mutation(agent, "post", "/api/auth/register", token)
    .send({ name, email, password })
    .expect(201);
  return { id: res.body.data.user.id, token };
}
async function login(agent: Agent, email: string, token: string) {
  return mutation(agent, "post", "/api/auth/login", token)
    .send({ email, password })
    .expect(200);
}
before(
  async () => {
    process.env.MONGOMS_DOWNLOAD_IGNORE_MISSING_HEADER = "true";
    directory = await mkdtemp(join(tmpdir(), "phulo-mern-"));
    repl = await MongoMemoryReplSet.create({
      binary: {
        version: "8.0.17",
        downloadDir:
          process.env.MONGOMS_DOWNLOAD_DIR || resolve("../../.cache/mongodb"),
      },
      replSet: { count: 1 },
    });
    config.MONGODB_URI = repl.getUri();
    await connectDatabase(config.MONGODB_URI);
    await Promise.all([
      User.init(),
      Session.init(),
      RefreshToken.init(),
      Product.init(),
    ]);
    app = await createApp(config);
    alice = request.agent(app);
    bob = request.agent(app);
    admin = request.agent(app);
    const a = await register(alice, "Alice", "alice@example.test");
    aliceId = a.id;
    csrfAlice = a.token;
    const b = await register(bob, "Bob", "bob@example.test");
    bobId = b.id;
    csrfBob = b.token;
    const c = await register(admin, "Admin", "admin@example.test");
    adminId = c.id;
    csrfAdmin = c.token;
    await User.updateOne({ _id: adminId }, { $set: { role: "admin" } });
    await login(alice, "alice@example.test", csrfAlice);
    await login(bob, "bob@example.test", csrfBob);
    await login(admin, "admin@example.test", csrfAdmin);
  },
  { timeout: 240000 },
);
after(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});
test("registration only creates user roles; passwords are Argon2id and hidden", async () => {
  const user = await User.findById(aliceId).select("+passwordHash");
  assert.equal(user?.role, "user");
  assert.match(user!.passwordHash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal((await User.findById(aliceId))?.passwordHash, undefined);
  const me = await alice.get("/api/auth/me").expect(200);
  assert.equal(me.body.data.user.id, aliceId);
  assert.deepEqual(Object.keys(me.body.data.user).sort(), [
    "email",
    "id",
    "name",
    "role",
  ]);
  assert.equal(JSON.stringify(me.body).includes("token"), false);
  const evil = request.agent(app),
    token = await csrf(evil);
  await mutation(evil, "post", "/api/auth/register", token)
    .send({
      name: "Attacker",
      email: "bad@example.test",
      password,
      role: "admin",
    })
    .expect(400);
  await mutation(evil, "post", "/api/auth/register", token)
    .send({
      name: "Attacker",
      email: "bad@example.test",
      password,
      userId: aliceId,
    })
    .expect(400);
});
test("missing, forged, expired access tokens return 401", async () => {
  await request(app).get("/api/auth/me").expect(401);
  await request(app).get("/api/orders").expect(401);
  await request(app)
    .get("/api/auth/me")
    .set("Cookie", "phulo_access=invalid")
    .expect(401);
  const expired = await new SignJWT({
    sid: new mongoose.Types.ObjectId().toString(),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(aliceId)
    .setIssuer("phulo-api")
    .setAudience("phulo-web")
    .setIssuedAt(Math.floor(Date.now() / 1000) - 100)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
    .sign(new TextEncoder().encode(config.ACCESS_TOKEN_SECRET));
  await request(app)
    .get("/api/auth/me")
    .set("Cookie", "phulo_access=" + expired)
    .expect(401);
});
test("CSRF and origin checks reject missing/forged tokens and foreign origins", async () => {
  await alice.post("/api/designs").set("Origin", origin).send({}).expect(403);
  await alice
    .post("/api/designs")
    .set("Origin", origin)
    .set("X-CSRF-Token", "0".repeat(64) + "." + "0".repeat(64))
    .send({})
    .expect(403);
  await mutation(alice, "post", "/api/auth/refresh", csrfAlice)
    .set("Origin", "https://evil.example")
    .send({})
    .expect(403);
  await request(app)
    .post("/api/auth/login")
    .set("Origin", origin)
    .send({ email: "alice@example.test", password })
    .expect(403);
});
test("wrong role is 403; admin authorization is explicit", async () => {
  await alice.get("/api/admin/products").expect(403);
  await mutation(alice, "post", "/api/admin/products", csrfAlice)
    .send({})
    .expect(403);
  await admin.get("/api/admin/products").expect(200);
  await request(app).get("/api/admin/products").expect(401);
});
const settings = {
  headline: "Hello",
  subtitle: "My design",
  bg: "#eeeeee",
  fg: "#123456",
  font: "Arial",
  size: 62,
  y: 580,
  square: false,
  hasUploadedImage: false,
};
let designId: string;
test("design ownership applies to read/update/delete, including admin", async () => {
  const d = await mutation(alice, "post", "/api/designs", csrfAlice)
    .send({ title: "Alice design", settings })
    .expect(201);
  designId = d.body.data.id;
  await alice.get("/api/designs/" + designId).expect(200);
  await bob.get("/api/designs/" + designId).expect(403);
  await admin.get("/api/designs/" + designId).expect(403);
  await mutation(bob, "patch", "/api/designs/" + designId, csrfBob)
    .send({ title: "Stolen", settings })
    .expect(403);
  await mutation(bob, "delete", "/api/designs/" + designId, csrfBob).expect(
    403,
  );
  await mutation(alice, "patch", "/api/designs/" + designId, csrfAlice)
    .send({ title: "Changed", settings, userId: bobId })
    .expect(400);
  const list = await bob.get("/api/designs").expect(200);
  assert.equal(list.body.meta.total, 0);
});
test("Zod validates IDs, queries, and JSON bodies; duplicate email is a safe 409", async () => {
  await alice.get("/api/designs/not-an-id").expect(400);
  await request(app).get("/api/products?page=-1").expect(400);
  await request(app).get("/api/products?limit=999").expect(400);
  const invalid = await mutation(alice, "post", "/api/designs", csrfAlice)
    .send({ title: "", settings })
    .expect(400);
  assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
  const duplicate = request.agent(app),
    token = await csrf(duplicate);
  const result = await mutation(duplicate, "post", "/api/auth/register", token)
    .send({ name: "Alice", email: "alice@example.test", password })
    .expect(409);
  assert.equal(JSON.stringify(result.body).includes("E11000"), false);
  assert.equal(JSON.stringify(result.body).includes("stack"), false);
});
let orderId: string, productId: string;
test("catalog pagination, server-calculated order price, ownership and private file gating", async () => {
  const p = await mutation(admin, "post", "/api/admin/products", csrfAdmin)
    .send({
      title: "Paid image",
      category: "Nature",
      group: "Image Library",
      price: 450,
      unit: "license",
      editable: true,
      published: true,
    })
    .expect(201);
  productId = p.body.data.id;
  assert.equal(p.body.data.originalFile, undefined);
  const page = await request(app)
    .get("/api/products?limit=1&search=Paid")
    .expect(200);
  assert.equal(page.body.meta.total, 1);
  await mutation(alice, "post", "/api/orders", csrfAlice)
    .send({
      name: "Alice",
      phone: "9876543210",
      owner: bobId,
      items: [{ productId, quantity: 2 }],
    })
    .expect(400);
  const order = await mutation(alice, "post", "/api/orders", csrfAlice)
    .send({
      name: "Alice",
      phone: "9876543210",
      items: [{ productId, quantity: 2, customization: { design: settings } }],
    })
    .expect(201);
  orderId = order.body.data.id;
  assert.equal(order.body.data.total, 900);
  await bob.get("/api/orders/" + orderId).expect(403);
  await mutation(bob, "patch", "/api/orders/" + orderId + "/cancel", csrfBob)
    .send({})
    .expect(403);
  await admin.get("/api/orders/" + orderId).expect(403);
  await alice.get("/api/orders/" + orderId + "/download/0").expect(403);
  await mutation(alice, "patch", "/api/admin/orders/" + orderId, csrfAlice)
    .send({ status: "completed" })
    .expect(403);
  const original = Buffer.from("private HD file");
  await admin
    .post("/api/admin/products/" + productId + "/file?filename=original.zip")
    .set("Origin", origin)
    .set("X-CSRF-Token", csrfAdmin)
    .set("Content-Type", "application/octet-stream")
    .send(original)
    .expect(200);
  await mutation(admin, "patch", "/api/admin/orders/" + orderId + "/approve", csrfAdmin)
    .send({ finalTotal: 900 }).expect(200);
  await mutation(admin, "patch", "/api/admin/orders/" + orderId, csrfAdmin)
    .send({ status: "completed" })
    .expect(200);
  const download = await alice
    .get("/api/orders/" + orderId + "/download/0")
    .expect(200);
  assert.match(
    download.get("Content-Disposition") ?? "",
    /^attachment; filename="?original\.zip"?$/,
  );
  await bob.get("/api/orders/" + orderId + "/download/0").expect(403);
  const publicProduct = await request(app)
    .get("/api/products/" + productId)
    .expect(200);
  assert.equal(publicProduct.body.data.originalFile, undefined);
  await request(app).get("/data/originals").expect(404);
});
test("refresh rotates cookie, stores hashes only and rejects replay by revoking session family", async () => {
  const agent = request.agent(app),
    token = await csrf(agent);
  const logged = await login(agent, "alice@example.test", token);
  const originalCookies = logged.headers["set-cookie"] as unknown as string[];
  const originalRefresh = originalCookies
    .find((v) => v.startsWith("phulo_refresh="))!
    .split(";")[0]!;
  const oldRaw = originalRefresh.split("=")[1]!;
  const stored = await RefreshToken.findOne({
    tokenHash: (await import("node:crypto"))
      .createHash("sha256")
      .update(oldRaw)
      .digest("hex"),
  }).select("+tokenHash");
  assert.ok(stored);
  assert.notEqual(stored.tokenHash, oldRaw);
  const rotated = await mutation(agent, "post", "/api/auth/refresh", token)
    .send({})
    .expect(200);
  assert.notEqual(
    (rotated.headers["set-cookie"] as unknown as string[])
      .find((v) => v.startsWith("phulo_refresh="))!
      .split(";")[0],
    originalRefresh,
  );
  assert.deepEqual(rotated.body.data, { refreshed: true });
  await agent.get("/api/auth/me").expect(200);
  await request(app)
    .post("/api/auth/refresh")
    .set("Origin", origin)
    .set("X-CSRF-Token", token)
    .set("Cookie", [originalRefresh, "phulo_csrf=" + token.split(".")[0]])
    .send({})
    .expect(401);
  await agent.get("/api/auth/me").expect(401);
  await mutation(agent, "post", "/api/auth/refresh", token)
    .send({})
    .expect(401);
});
test("register → login → protected API → refresh → logout revokes refresh and access", async () => {
  const agent = request.agent(app),
    r = await register(agent, "Flow User", "flow@example.test");
  const logged = await login(agent, "flow@example.test", r.token);
  const accessCookie = (logged.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_access="))!
    .split(";")[0]!;
  await agent.get("/api/auth/me").expect(200);
  await mutation(agent, "post", "/api/auth/refresh", r.token)
    .send({})
    .expect(200);
  await mutation(agent, "post", "/api/auth/logout", r.token)
    .send({})
    .expect(200);
  await agent.get("/api/auth/me").expect(401);
  await request(app)
    .get("/api/auth/me")
    .set("Cookie", accessCookie)
    .expect(401);
  await mutation(agent, "post", "/api/auth/refresh", r.token)
    .send({})
    .expect(401);
});
test("production cookies are HttpOnly, Secure, SameSite and refresh is path-scoped", async () => {
  const production = await createApp({ ...config, NODE_ENV: "production" }),
    agent = request.agent(production);
  const token = await csrf(agent);
  const r = await request(production)
    .post("/api/auth/login")
    .set("Origin", origin)
    .set("Cookie", "phulo_csrf=" + token.split(".")[0])
    .set("X-CSRF-Token", token)
    .send({ email: "alice@example.test", password })
    .expect(200);
  for (const c of r.headers["set-cookie"] as unknown as string[]) {
    assert.match(c, /HttpOnly/);
    assert.match(c, /Secure/);
    assert.match(c, /SameSite=Lax/);
  }
  assert.match(
    (r.headers["set-cookie"] as unknown as string[]).find((c) =>
      c.startsWith("phulo_refresh="),
    )!,
    /Path=\/api\/auth/,
  );
  assert.equal(JSON.stringify(r.body).includes("passwordHash"), false);
});
test("login rate limit returns consistent 429; wrong passwords use generic 401", async () => {
  const isolated = await createApp(config),
    agent = request.agent(isolated),
    token = await csrf(agent);
  for (let i = 0; i < 20; i++) {
    const r = await mutation(agent, "post", "/api/auth/login", token)
      .send({ email: "absent@example.test", password: "wrong" })
      .expect(401);
    assert.equal(r.body.error.message, "Email or password is incorrect.");
  }
  const limited = await mutation(agent, "post", "/api/auth/login", token)
    .send({ email: "absent@example.test", password: "wrong" })
    .expect(429);
  assert.equal(limited.body.success, false);
  assert.equal(limited.body.error.code, "RATE_LIMITED");
});

test("expired refresh session and server-side role changes take effect immediately", async () => {
  const agent = request.agent(app),
    token = await csrf(agent);
  const logged = await login(agent, "bob@example.test", token);
  const raw = (logged.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_refresh="))!
    .split(";")[0]!
    .split("=")[1]!;
  const digest = (await import("node:crypto"))
    .createHash("sha256")
    .update(raw)
    .digest("hex");
  const refresh = await RefreshToken.findOne({ tokenHash: digest });
  assert.ok(refresh);
  await Session.updateOne(
    { _id: refresh.session },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  await agent.get("/api/auth/me").expect(401);
  await mutation(agent, "post", "/api/auth/refresh", token)
    .send({})
    .expect(401);
  await User.updateOne({ _id: adminId }, { $set: { role: "user" } });
  await admin.get("/api/admin/products").expect(403);
  await User.updateOne({ _id: adminId }, { $set: { role: "admin" } });
});
test("concurrent refresh reuse fails closed and revokes the family", async () => {
  const agent = request.agent(app),
    token = await csrf(agent);
  const logged = await login(agent, "bob@example.test", token);
  const old = (logged.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_refresh="))!
    .split(";")[0]!;
  const send = () =>
    request(app)
      .post("/api/auth/refresh")
      .set("Origin", origin)
      .set("X-CSRF-Token", token)
      .set("Cookie", [old, "phulo_csrf=" + token.split(".")[0]])
      .send({});
  const results = await Promise.all([send(), send()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  const winner = results.find((r) => r.status === 200)!;
  const access = (winner.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_access="))!
    .split(";")[0]!;
  await request(app).get("/api/auth/me").set("Cookie", access).expect(401);
});
test("search input is literal; unknown user identifiers and oversized JSON are rejected", async () => {
  const r = await request(app)
    .get("/api/products?search=" + encodeURIComponent(".*"))
    .expect(200);
  assert.equal(r.body.meta.total, 0);
  await mutation(alice, "post", "/api/designs", csrfAlice)
    .send({ title: "Spoof", settings, owner: bobId })
    .expect(400);
  const large = await mutation(alice, "post", "/api/designs", csrfAlice)
    .send({ title: "x".repeat(300000), settings })
    .expect(413);
  assert.equal(large.body.error.code, "PAYLOAD_TOO_LARGE");
  await request(app).get("/api/admin/login").expect(401);
});
test("catalog seed uses MongoDB and is idempotent", async () => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const run = promisify(execFile);
  const env = {
    ...process.env,
    NODE_ENV: "test",
    MONGODB_URI: config.MONGODB_URI,
    FRONTEND_ORIGIN: origin,
    ACCESS_TOKEN_SECRET: config.ACCESS_TOKEN_SECRET,
    CSRF_SECRET: config.CSRF_SECRET,
  };
  await run(process.execPath, ["--import", "tsx", "src/scripts/seed.ts"], {
    env,
  });
  const count = await Product.countDocuments();
  await run(process.execPath, ["--import", "tsx", "src/scripts/seed.ts"], {
    env,
  });
  assert.equal(await Product.countDocuments(), count);
  assert.ok(count >= 110);
  assert.equal((await Product.findOne({ title: "Printed Mugs" }))?.price, 450);
});

test("GridFS keeps originals over 16 MB across app restarts and reclaims replaced/deleted files", async () => {
  const { bucket } = await import("../src/services/blob.service.js");
  await admin.get("/api/admin/storage").expect(200);
  const content = Buffer.alloc(17 * 1024 * 1024, 41);
  await admin
    .post("/api/admin/products/" + productId + "/file?filename=large.zip")
    .set("Origin", origin)
    .set("X-CSRF-Token", csrfAdmin)
    .set("Content-Type", "application/octet-stream")
    .send(content)
    .expect(200);
  assert.equal(
    await mongoose.connection
      .db!.collection("phulo_originals.files")
      .countDocuments(),
    1,
  );
  const logged = await login(alice, "alice@example.test", csrfAlice);
  const cookie = (logged.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_access="))!
    .split(";")[0]!;
  const restarted = await createApp(config);
  const response = await request(restarted)
    .get("/api/orders/" + orderId + "/download/0")
    .set("Cookie", cookie)
    .expect(200);
  assert.equal(Buffer.isBuffer(response.body), true);
  assert.equal(response.body.length, content.length);
  assert.deepEqual(response.body, content);
  const after = await admin.get("/api/admin/storage").expect(200);
  assert.equal(after.body.data.usedBytes, content.length);
  await mutation(
    alice,
    "delete",
    "/api/admin/products/" + productId + "/file",
    csrfAlice,
  ).expect(403);
  await mutation(
    admin,
    "delete",
    "/api/admin/products/" + productId + "/file",
    csrfAdmin,
  ).expect(200);
  assert.equal(
    await mongoose.connection
      .db!.collection("phulo_originals.files")
      .countDocuments(),
    0,
  );
  assert.equal(
    (await admin.get("/api/admin/storage").expect(200)).body.data.usedBytes,
    0,
  );
  await alice.get("/api/orders/" + orderId + "/download/0").expect(404);
});
test("public previews are resized PNGs and cannot expose original files", async () => {
  const sharp = (await import("sharp")).default;
  const image = await sharp({
    create: { width: 1000, height: 1000, channels: 3, background: "#ffffff" },
  })
    .png()
    .toBuffer();
  const response = await admin
    .post("/api/admin/products/" + productId + "/preview")
    .set("Origin", origin)
    .set("X-CSRF-Token", csrfAdmin)
    .set("Content-Type", "application/octet-stream")
    .send(image)
    .expect(200);
  const preview = await request(app).get(response.body.data.image).expect(200);
  assert.match(preview.get("Content-Type") ?? "", /^image\/png/);
  const metadata = await sharp(preview.body).metadata();
  assert.equal(metadata.width, 800);
  assert.equal(metadata.height, 800);
  const pixels = await sharp(preview.body).removeAlpha().raw().toBuffer();
  assert.ok(
    pixels.some((channel) => channel < 240),
    "Server-generated watermark must alter a plain white preview.",
  );
  await request(app).get("/api/previews/../../phulo_originals").expect(404);
  const bad = await admin
    .post("/api/admin/products/" + productId + "/preview")
    .set("Origin", origin)
    .set("X-CSRF-Token", csrfAdmin)
    .set("Content-Type", "application/octet-stream")
    .send(Buffer.from('<svg onload="alert(1)"/>'))
    .expect(400);
  assert.equal(bad.body.error.code, "INVALID_IMAGE");
});
test("upload quota fails closed without publishing a dangling file", async () => {
  const limited = await createApp({ ...config, UPLOAD_STORAGE_LIMIT_MB: 1 });
  const logged = await login(admin, "admin@example.test", csrfAdmin);
  const access = (logged.headers["set-cookie"] as unknown as string[])
    .find((v) => v.startsWith("phulo_access="))!
    .split(";")[0]!;
  const response = await request(limited)
    .post("/api/admin/products/" + productId + "/file?filename=large.zip")
    .set("Origin", origin)
    .set("X-CSRF-Token", csrfAdmin)
    .set("Cookie", [access, "phulo_csrf=" + csrfAdmin.split(".")[0]])
    .set("Content-Type", "application/octet-stream")
    .send(Buffer.alloc(2 * 1024 * 1024))
    .expect(413);
  assert.equal(response.body.error.code, "STORAGE_LIMIT");
  assert.equal(
    (
      await request(app)
        .get("/api/products/" + productId)
        .expect(200)
    ).body.data.hasFile,
    false,
  );
});
test("bootstrap seeds and creates an admin once without overwriting passwords or promoting customers", async () => {
  const { bootstrapApplication } =
    await import("../src/services/bootstrap.service.js");
  const env = {
    AUTO_SEED: "true",
    BOOTSTRAP_ADMIN: "true",
    ADMIN_NAME: "Bootstrap Admin",
    ADMIN_EMAIL: "bootstrap@example.test",
    ADMIN_PASSWORD: "A bootstrap-only test passphrase",
  };
  await bootstrapApplication(env);
  const before = await User.findOne({ email: env.ADMIN_EMAIL }).select(
    "+passwordHash",
  );
  assert.equal(before?.role, "admin");
  await bootstrapApplication({
    ...env,
    ADMIN_PASSWORD: "A different secure test passphrase",
  });
  const after = await User.findOne({ email: env.ADMIN_EMAIL }).select(
    "+passwordHash",
  );
  assert.equal(after?.passwordHash, before?.passwordHash);
  await assert.rejects(() =>
    bootstrapApplication({ ...env, ADMIN_EMAIL: "alice@example.test" }),
  );
  assert.equal((await User.findById(aliceId))?.role, "user");
  const derived = parseConfig({
    ...config,
    NODE_ENV: "production",
    FRONTEND_ORIGIN: "",
    RENDER_EXTERNAL_URL: "https://phulo-test.onrender.com",
  });
  assert.equal(derived.FRONTEND_ORIGIN, "https://phulo-test.onrender.com");
});

test("catalog image corrections replace only known placeholders and preserve admin edits", async () => {
  const { applyCatalogImageCorrections } =
    await import("../src/services/bootstrap.service.js");
  const { readFile } = await import("node:fs/promises");
  const catalog = JSON.parse(
    await readFile(
      new URL("../../../public/catalog.json", import.meta.url),
      "utf8",
    ),
  );
  await Product.updateOne(
    { slug: "p1" },
    { $set: { image: "assets/acrylic.webp", price: 777 } },
  );
  await Product.updateOne(
    { slug: "p42" },
    { $set: { image: "https://example.test/admin-uploaded-mug.jpg" } },
  );
  await applyCatalogImageCorrections();
  await applyCatalogImageCorrections();
  assert.equal(
    (await Product.findOne({ slug: "p1" }))?.image,
    catalog.find((p: { id: string }) => p.id === "p1").image,
  );
  assert.equal((await Product.findOne({ slug: "p1" }))?.price, 777);
  assert.equal(
    (await Product.findOne({ slug: "p42" }))?.image,
    "https://example.test/admin-uploaded-mug.jpg",
  );
});

test("source catalog preserves WooCommerce prices and parent/subcategory memberships", async () => {
  const { seedCatalog } = await import("../src/services/bootstrap.service.js");
  const { readFile } = await import("node:fs/promises");
  const rows = JSON.parse(
    await readFile(
      new URL("../../../public/catalog.json", import.meta.url),
      "utf8",
    ),
  );
  await seedCatalog();
  const categories = (await request(app).get("/api/categories").expect(200))
    .body.data;
  assert.equal(categories.length, 26);
  assert.equal(
    categories.find((category: any) => category.id === 231).parent,
    219,
  );
  for (const categoryId of [219, 231, 220, 206, 227]) {
    const included = new Set([categoryId]);
    for (let i = 0; i < categories.length; i++)
      for (const category of categories)
        if (included.has(category.parent)) included.add(category.id);
    const expected = rows.filter(
      (row: any) =>
        row.categoryIds?.some((id: number) => included.has(id)),
    );
    const response = await request(app)
      .get(`/api/products?categoryId=${categoryId}&limit=100`)
      .expect(200);
    assert.equal(response.body.meta.total, expected.length);
    assert.deepEqual(
      response.body.data.map((row: any) => row.slug),
      expected.map((row: any) => row.id),
    );
    for (const row of response.body.data) {
      const source = expected.find(
        (item: any) => item.id === row.slug,
      );
      // A previous test intentionally changed p1's price; this migration must preserve later admin edits.
      if (row.slug !== "p1") assert.equal(row.price, source.price);
      assert.equal(row.title, source.title);
      assert.deepEqual(row.categoryIds, source.categoryIds);
    }
  }
  await request(app).get("/api/products?categoryId=bad").expect(400);
  await request(app)
    .get("/api/products?categoryId=999999")
    .expect(200)
    .expect((response) => assert.equal(response.body.meta.total, 0));
  assert.equal(
    (await Product.findOne({ sourceProductId: 29306 }))?.price,
    null,
  );
  assert.equal(
    (await Product.findOne({ sourceProductId: 27310 }))?.priceDisplay,
    "₹ 1,800.00 – ₹ 4,200.00",
  );
  const product = await Product.findOne({ sourceProductId: 29311 });
  assert.ok(product);
  const response = await mutation(
    admin,
    "patch",
    "/api/admin/products/" + product._id,
    csrfAdmin,
  )
    .send({
      title: product.title,
      category: product.category,
      group: product.group,
      price: 499,
      unit: product.unit,
      image: product.image,
    })
    .expect(200);
  assert.equal(response.body.data.priceDisplay, "");
  await seedCatalog();
  assert.equal((await Product.findById(product._id))?.price, 499);
});

test("image library filters, priced HD licenses and original downloads are separate and owner protected", async () => {
  const { seedImageLibrary } =
    await import("../src/services/library-seed.service.js");
  await seedImageLibrary(config);
  await seedImageLibrary(config);
  const categories = (
    await request(app).get("/api/library/categories").expect(200)
  ).body.data;
  assert.equal(categories.length, 12);
  assert.ok(categories.includes("Nature"));
  const listing = (
    await request(app).get("/api/library?libraryCategory=Nature").expect(200)
  ).body;
  assert.equal(listing.meta.total, 1);
  const image = listing.data[0];
  assert.equal(image.price, 99);
  assert.equal(image.hasFile, true);
  assert.equal(image.originalFile, undefined);
  assert.equal(
    (
      await request(app).get("/api/products?limit=100").expect(200)
    ).body.data.some((p: any) => p.libraryCategory),
    false,
  );
  const token = await csrf(alice);
  await login(alice, "alice@example.test", token);
  const body = { name: "Alice", phone: "+918451010020" };
  await request(app)
    .post(`/api/library/${image.id}/license`)
    .send(body)
    .expect(401);
  await alice.post(`/api/library/${image.id}/license`).send(body).expect(403);
  await mutation(alice, "post", `/api/library/${image.id}/license`, token)
    .send({ ...body, price: 1 })
    .expect(400);
  const license = (
    await mutation(alice, "post", `/api/library/${image.id}/license`, token)
      .send(body)
      .expect(201)
  ).body.data;
  assert.equal(license.total, 99);
  assert.equal(license.items[0].kind, "image");
  await alice.get(`/api/orders/${license.id}/download/0`).expect(403);
  const { Order } = await import("../src/models/order.model.js");
  await Order.updateOne({ _id: license.id }, { $set: { status: "completed" } });
  const download = await alice
    .get(`/api/orders/${license.id}/download/0`)
    .expect(200);
  assert.match(download.get("Content-Disposition") ?? "", /2400x1600\.png/);
  assert.equal(download.body[0], 137);
  const bobToken = await csrf(bob);
  await login(bob, "bob@example.test", bobToken);
  await bob.get(`/api/orders/${license.id}/download/0`).expect(403);
  const digital = (await alice.get("/api/orders?kind=image").expect(200)).body
    .data;
  assert.ok(digital.some((order: any) => order.id === license.id));
  const physical = (await alice.get("/api/orders?kind=product").expect(200))
    .body.data;
  assert.ok(!physical.some((order: any) => order.id === license.id));
});

test("uploaded design photos persist and cannot be read or reused by another user", async () => {
  const sharp = (await import("sharp")).default;
  const png = await sharp({
    create: { width: 40, height: 40, channels: 3, background: "#ff00aa" },
  })
    .png()
    .toBuffer();
  const token = await csrf(alice);
  const response = await alice
    .post("/api/design-images")
    .set("Origin", origin)
    .set("X-CSRF-Token", token)
    .set("Content-Type", "application/octet-stream")
    .send(png)
    .expect(201);
  const id = response.body.data.id;
  await alice
    .get(`/api/design-images/${id}`)
    .expect(200)
    .expect("Content-Type", /image\/png/);
  await bob.get(`/api/design-images/${id}`).expect(403);
  await request(app).get(`/api/design-images/${id}`).expect(401);
  await request(app).get(`/api/previews/private-${id}.png`).expect(404);
  const settings = {
    headline: "My photo",
    subtitle: "",
    bg: "#ffffff",
    fg: "#000000",
    font: "Arial",
    size: 40,
    y: 580,
    square: false,
    hasUploadedImage: true,
    imageUploadId: id,
  };
  const design = (
    await mutation(alice, "post", "/api/designs", token)
      .send({ title: "Persisted photo", settings })
      .expect(201)
  ).body.data;
  assert.equal(design.settings.imageUploadId, id);
  assert.equal(
    (await alice.get(`/api/designs/${design.id}`).expect(200)).body.data
      .settings.imageUploadId,
    id,
  );
  const bobToken = await csrf(bob);
  await mutation(bob, "post", "/api/designs", bobToken)
    .send({ title: "Forged photo reference", settings })
    .expect(403);
});

test("independent text/image positions and image scale persist in saved designs and order proofs", async () => {
  const token = await csrf(alice);
  const settings = {
    headline: "My shirt",
    subtitle: "Made for me",
    bg: "#ffffff",
    fg: "#000000",
    font: "Arial",
    size: 44,
    y: 580,
    square: false,
    hasUploadedImage: false,
    textX: 32.5,
    textY: 36,
    subtitleX: 58,
    subtitleY: 48,
    subtitleSize: 18,
    imageX: 50,
    imageY: 42,
    imageScale: 135,
  };
  const saved = (
    await mutation(alice, "post", "/api/designs", token)
      .send({ title: "Drag placement", settings })
      .expect(201)
  ).body.data;
  const loaded = (await alice.get(`/api/designs/${saved.id}`).expect(200)).body
    .data;
  for (const key of [
    "textX",
    "textY",
    "subtitleX",
    "subtitleY",
    "subtitleSize",
    "imageX",
    "imageY",
    "imageScale",
  ] as const)
    assert.equal(loaded.settings[key], settings[key]);
  await mutation(alice, "post", "/api/designs", token)
    .send({ title: "Bad placement", settings: { ...settings, textX: 101 } })
    .expect(400);
  await mutation(alice, "post", "/api/designs", token)
    .send({
      title: "Bad image scale",
      settings: { ...settings, imageScale: 251 },
    })
    .expect(400);
  const product = await Product.findOne({ slug: "p1" });
  assert.ok(product);
  const order = (
    await mutation(alice, "post", "/api/orders", token)
      .send({
        name: "Alice",
        phone: "+918451010020",
        items: [
          {
            productId: String(product._id),
            quantity: 1,
            customization: {
              requirements: "Use this exact placement",
              design: settings,
            },
          },
        ],
      })
      .expect(201)
  ).body.data;
  assert.equal(order.items[0].customization.design.textX, 32.5);
  assert.equal(order.items[0].customization.design.imageScale, 135);
});

test("studio saves both sides, validates object limits and enforces image ownership on either side", async () => {
  const { createCardTemplate } =
    await import("../../web/src/features/editor/studioTemplates.ts");
  const { DesignImage } = await import("../src/models/design-image.model.js");
  const studio = createCardTemplate("classic");
  studio.pages.front.elements.find(
    (element) => element.id === "company",
  )!.text = "Customer company";
  studio.pages.back.elements[0]!.text = "Customer reverse side";
  const settings = {
    headline: "Customer company",
    subtitle: "",
    bg: "#ffffff",
    fg: "#103759",
    font: "Arial",
    size: 40,
    y: 580,
    square: false,
    hasUploadedImage: false,
    studio,
  };
  const token = await csrf(alice);
  const saved = (
    await mutation(alice, "post", "/api/designs", token)
      .send({ title: "Two sided card", settings })
      .expect(201)
  ).body.data;
  const loaded = (await alice.get(`/api/designs/${saved.id}`).expect(200)).body
    .data;
  assert.equal(
    loaded.settings.studio.pages.front.elements.find(
      (element: any) => element.id === "company",
    ).text,
    "Customer company",
  );
  assert.equal(
    loaded.settings.studio.pages.back.elements[0].text,
    "Customer reverse side",
  );
  const tooMany = structuredClone(studio);
  tooMany.pages.front.elements = Array.from({ length: 41 }, (_, index) => ({
    ...studio.pages.front.elements[0]!,
    id: "element-" + index,
  }));
  await mutation(alice, "post", "/api/designs", token)
    .send({
      title: "Too many elements",
      settings: { ...settings, studio: tooMany },
    })
    .expect(400);
  const unsafe = structuredClone(studio);
  (unsafe.pages.front.elements[0] as any).src =
    "https://example.test/secret.png";
  await mutation(alice, "post", "/api/designs", token)
    .send({
      title: "Unvalidated URL",
      settings: { ...settings, studio: unsafe },
    })
    .expect(400);
  const photo = await DesignImage.findOne({ owner: aliceId });
  assert.ok(photo);
  const withImage = structuredClone(studio);
  withImage.pages.back.elements.push({
    ...studio.pages.front.elements[0]!,
    id: "private-image",
    type: "image",
    uploadId: String(photo._id),
  });
  await mutation(alice, "post", "/api/designs", token)
    .send({
      title: "Owned back photo",
      settings: { ...settings, studio: withImage },
    })
    .expect(201);
  const bobToken = await csrf(bob);
  await mutation(bob, "post", "/api/designs", bobToken)
    .send({
      title: "Other user's back photo",
      settings: { ...settings, studio: withImage },
    })
    .expect(403);
  const card = await Product.findOne({ title: /Visiting Card/i });
  assert.ok(card);
  const options = Object.fromEntries(
    (card.customisation?.options || []).map((option) => [
      option.key,
      option.values[0]!,
    ]),
  );
  const order = (
    await mutation(alice, "post", "/api/orders", token)
      .send({
        name: "Alice",
        phone: "+918451010020",
        items: [
          {
            productId: String(card._id),
            quantity: 100,
            customization: {
              requirements: "Print both sides",
              options,
              design: {
                ...settings,
                productOptions: options,
                artworkApproved: true,
              },
            },
          },
        ],
      })
      .expect(201)
  ).body.data;
  assert.equal(order.items[0].customization.design.artworkApproved, true);
  assert.equal(
    order.items[0].customization.design.studio.pages.back.elements[0].text,
    "Customer reverse side",
  );
});

test("own upload listing and cropped/flipped studio images remain owner protected", async () => {
  const { DesignImage } = await import("../src/models/design-image.model.js");
  const { createCardTemplate } =
    await import("../../web/src/features/editor/studioTemplates.ts");
  // A fresh application isolates this flow from earlier tests' mutation rate-limit window.
  const isolated = await createApp(config);
  const a = request.agent(isolated),
    b = request.agent(isolated);
  await login(a, "alice@example.test", await csrf(a));
  await login(b, "bob@example.test", await csrf(b));
  const owned = await DesignImage.findOne({ owner: aliceId });
  assert.ok(owned);
  await request(isolated).get("/api/design-images").expect(401);
  const aliceImages = (await a.get("/api/design-images").expect(200)).body.data;
  assert.ok(aliceImages.some((image: any) => image.id === String(owned._id)));
  assert.ok(aliceImages.every((image: any) => !image.owner && !image.gridfsId));
  const bobImages = (await b.get("/api/design-images").expect(200)).body.data;
  assert.ok(!bobImages.some((image: any) => image.id === String(owned._id)));
  const studio = createCardTemplate();
  studio.pages.front.elements.push({
    id: "cropped-logo",
    type: "image",
    left: 130,
    top: 160,
    width: 120,
    height: 120,
    scaleX: 1,
    scaleY: 1,
    angle: 0,
    fill: "#ffffff",
    opacity: 1,
    locked: false,
    uploadId: String(owned._id),
    crop: { x: 0.25, y: 0.2, width: 0.5, height: 0.5 },
    flipX: true,
  });
  const settings = {
    headline: "Cropped logo",
    subtitle: "",
    bg: "#ffffff",
    fg: "#103759",
    font: "Arial",
    size: 40,
    y: 580,
    square: false,
    hasUploadedImage: true,
    studio,
  };
  const token = await csrf(a);
  const saved = (
    await mutation(a, "post", "/api/designs", token)
      .send({ title: "Cropped logo", settings })
      .expect(201)
  ).body.data;
  assert.equal(saved.settings.studio.pages.front.elements.at(-1).crop.x, 0.25);
  assert.equal(saved.settings.studio.pages.front.elements.at(-1).flipX, true);
  const invalid = structuredClone(settings);
  invalid.studio.pages.front.elements.at(-1)!.crop = {
    x: 0.8,
    y: 0,
    width: 0.5,
    height: 1,
  };
  await mutation(a, "post", "/api/designs", token)
    .send({ title: "Outside crop", settings: invalid })
    .expect(400);
});

test("custom collection seeds additively, preserves source/admin data and filters product families", async () => {
  const { seedCustomProducts } =
    await import("../src/services/bootstrap.service.js");
  const { readFile } = await import("node:fs/promises");
  const catalog = JSON.parse(
    await readFile(
      new URL("../../../public/custom-products.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(catalog.products.length, 316);
  assert.equal(new Set(catalog.products.map((p: any) => p.id)).size, 316);
  assert.equal(
    new Set(catalog.products.map((p: any) => p.customisation.family)).size,
    18,
  );
  for (const row of catalog.products) {
    assert.equal(
      row.price,
      null,
      "Do not invent PHULO prices from competitor pricing",
    );
    if (row.image.startsWith("assets/"))
      await readFile(new URL("../../../public/" + row.image, import.meta.url));
    else assert.equal(new URL(row.image).protocol, "https:");
    if (row.customisation.profile.mockup) {
      assert.match(row.customisation.profile.mockupImage, /^assets\/[\w.-]+$/);
      await readFile(
        new URL(
          "../../../public/" + row.customisation.profile.mockupImage,
          import.meta.url,
        ),
      );
    }
  }
  const source = await Product.findOne({ slug: "p42" });
  assert.ok(source);
  const before = {
    category: source.category,
    categoryIds: [...source.categoryIds],
    price: source.price,
    group: source.group,
  };
  await Product.updateOne(
    { slug: "custom-personalised-mugs" },
    {
      $set: {
        title: "Admin mug title",
        price: 777,
        published: false,
        "customisation.quoteRequired": false,
      },
    },
  );
  await seedCustomProducts();
  const again = await Product.findOne({ slug: "p42" });
  assert.deepEqual(
    {
      category: again!.category,
      categoryIds: [...again!.categoryIds],
      price: again!.price,
      group: again!.group,
    },
    before,
  );
  const adminMug = await Product.findOne({ slug: "custom-personalised-mugs" });
  assert.equal(adminMug!.title, "Admin mug title");
  assert.equal(adminMug!.published, false);
  assert.equal(adminMug!.price, 777);
  assert.equal(adminMug!.customisation!.quoteRequired, false);
  const cards = await request(app)
    .get("/api/products")
    .query({
      group: "Customised Products",
      customFamily: "Visiting Cards",
      limit: 100,
    })
    .expect(200);
  assert.equal(cards.body.meta.total, 23);
  assert.ok(
    cards.body.data.every(
      (p: any) => p.customisation.family === "Visiting Cards",
    ),
  );
  const search = await request(app)
    .get("/api/products")
    .query({
      group: "Customised Products",
      customFamily: "Visiting Cards",
      search: "Rounded Corner",
    })
    .expect(200);
  assert.equal(search.body.meta.total, 1);
  const families = await request(app)
    .get("/api/custom-products/categories")
    .expect(200);
  assert.equal(families.body.data.length, 18);
  for (const family of families.body.data) {
    assert.deepEqual(Object.keys(family).sort(), [
      "count",
      "image",
      "name",
      "sampleTitle",
    ]);
    assert.equal(typeof family.image, "string");
    assert.equal(typeof family.sampleTitle, "string");
  }
  const gifts = await request(app)
    .get("/api/products")
    .query({ group: "Gifting Items", search: "Printed Mugs" })
    .expect(200);
  assert.equal(gifts.body.data[0].slug, "p42");
});

test("configured products validate selections and approval server-side, then persist quote artwork and options", async () => {
  const { createCardTemplate } =
    await import("../../web/src/features/editor/studioTemplates.ts");
  const freshApp = await createApp(config),
    agent = request.agent(freshApp),
    token = await csrf(agent);
  await login(agent, "alice@example.test", token);
  const card = await Product.findOne({
    slug: "custom-rounded-corner-visiting-cards",
  });
  assert.ok(card?.customisation);
  // A stored base price must never bypass a product's quote-required policy.
  await Product.updateOne({ _id: card._id }, { $set: { price: 1 } });
  const options = Object.fromEntries(
    card.customisation.options.map((o) => [o.key, o.values[0]!]),
  );
  const artwork = {
    ...settings,
    studio: { ...createCardTemplate(), twoSided: true, shape: "rounded" },
    productOptions: options,
    artworkApproved: true,
  };
  const body = (customization: any) => ({
    name: "Alice",
    phone: "+918451010020",
    items: [{ productId: String(card._id), quantity: 100, customization }],
  });
  const send = (customization: any) =>
    mutation(agent, "post", "/api/orders", token).send(body(customization));
  await send({ options }).expect(400);
  await send({
    options,
    design: { ...artwork, artworkApproved: false },
  }).expect(400);
  await send({
    options: { ...options, stock: "Free premium upgrade" },
    design: artwork,
  }).expect(400);
  await send({
    options: { ...options, userId: bobId },
    design: artwork,
  }).expect(400);
  await send({
    options,
    design: { ...artwork, productOptions: { ...options, finish: "Glossy" } },
  }).expect(400);
  const placed = (
    await send({
      requirements: "Keep logo inside the safety area",
      options,
      design: artwork,
    }).expect(201)
  ).body.data;
  assert.equal(placed.needsQuote, true);
  assert.equal(placed.items[0].unitPrice, null);
  assert.equal(placed.total, 0);
  assert.deepEqual(placed.items[0].customization.options, options);
  assert.equal(
    placed.items[0].customization.design.studio.pages.back.elements.length,
    2,
  );
  await bob.get(`/api/orders/${placed.id}`).expect(403);
  await mutation(agent, "patch", `/api/admin/products/${card._id}`, token)
    .send({ price: 0 })
    .expect(403);
});

test("product photos match the catalogue and migration preserves editor bases, prices and admin uploads", async () => {
  const { readFile } = await import("node:fs/promises");
  const { applyCustomImageCorrections } =
    await import("../src/services/bootstrap.service.js");
  const rows = JSON.parse(
    await readFile(
      new URL("../../../public/custom-image-corrections.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(rows.length, 324);
  assert.equal(new Set(rows.map((r: any) => r.slug)).size, 324);
  const previewHosts = new Set([
    "cms.cloudinary.vpsvc.com",
    "rlv.zcache.com",
    "i.etsystatic.com",
    "utmprinting.com",
    "m.media-amazon.com",
  ]);
  for (const row of rows) {
    const url = new URL(row.image);
    assert.equal(url.protocol, "https:");
    assert.ok(previewHosts.has(url.hostname));
    assert.ok(row.image.length <= 2000);
    assert.equal(row.image.includes("/image/fetch/"), false);
    assert.ok(row.sourcePage.startsWith("https://"));
    assert.ok(row.title);
  }
  const row = rows.find((r: any) => r.slug === "custom-personalised-mugs");
  assert.ok(row);
  await Product.updateOne(
    { slug: row.slug },
    {
      $set: {
        image: row.previousImage,
        price: 1234,
        "customisation.profile.mockup": true,
      },
      $unset: { "customisation.profile.mockupImage": 1 },
    },
  );
  await applyCustomImageCorrections();
  const p = await Product.findOne({ slug: row.slug });
  assert.equal(p!.image, row.image);
  assert.equal(p!.price, 1234);
  assert.equal(p!.customisation!.profile.mockupImage, row.previousImage);
  const published = p!.published;
  await Product.updateOne(
    { slug: row.slug },
    { $set: { image: "https://example.test/my-own-photo.webp" } },
  );
  await applyCustomImageCorrections();
  const again = await Product.findOne({ slug: row.slug });
  assert.equal(again!.image, "https://example.test/my-own-photo.webp");
  assert.equal(again!.price, 1234);
  assert.equal(again!.published, published);
});

test("product editor previews use the published catalogue photo and reject private or unsafe sources", async () => {
  const sharp = (await import("sharp")).default;
  const { validatePreviewSource } =
    await import("../src/services/product-preview.service.js");
  for (const source of [
    "http://phulo.in/a.png",
    "https://127.0.0.1/a.png",
    "https://phulo.in.evil.test/a.png",
    "https://user:secret@phulo.in/a.png",
    "https://phulo.in:8080/a.png",
  ])
    assert.throws(() => validatePreviewSource(source));
  const image = await sharp({
    create: { width: 24, height: 16, channels: 3, background: "#d92180" },
  })
    .png()
    .toBuffer();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(image, { headers: { "Content-Type": "image/png" } });
  };
  try {
    const p = await Product.create({
      slug: "editor-preview-regression",
      title: "Photo Magnet",
      category: "Magnets",
      group: "Customised Products",
      kind: "product",
      image: "https://cms.cloudinary.vpsvc.com/magnet.png",
      editable: true,
    });
    const result = await request(app)
      .get(`/api/products/${p.id}/preview`)
      .expect(200)
      .expect("Content-Type", /image\/png/);
    const pixel = await sharp(result.body).raw().toBuffer();
    assert.deepEqual([...pixel.subarray(0, 3)], [217, 33, 128]);
    await request(app).get(`/api/products/${p.id}/preview`).expect(200);
    assert.equal(calls, 1);
    await request(app)
      .get(`/api/products/${p.id}/preview?url=https://evil.test`)
      .expect(400);
    await Product.updateOne({ _id: p.id }, { published: false });
    await request(app).get(`/api/products/${p.id}/preview`).expect(404);
    await Product.updateOne(
      { _id: p.id },
      { published: true, image: "/api/design-images/012345678901234567890123" },
    );
    await request(app).get(`/api/products/${p.id}/preview`).expect(400);
    await Product.updateOne(
      { _id: p.id },
      { image: "https://phulo.in/redirect.png" },
    );
    globalThis.fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/private" },
      });
    await request(app).get(`/api/products/${p.id}/preview`).expect(400);
    await p.deleteOne();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("single magnet correction replaces fridge scenes once and preserves admin images, price and visibility", async () => {
  const { readFile } = await import("node:fs/promises");
  const { applySingleMagnetCorrections } =
    await import("../src/services/bootstrap.service.js");
  const rows = JSON.parse(
    await readFile(
      new URL(
        "../../../public/single-magnet-corrections.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const row of rows) {
    await Product.updateOne(
      { slug: row.slug },
      { $set: { image: row.previousImage, price: 375, published: false } },
    );
  }
  await applySingleMagnetCorrections();
  for (const row of rows) {
    const product = await Product.findOne({ slug: row.slug });
    assert.equal(product!.image, "assets/single-photo-magnet.svg");
    assert.equal(product!.price, 375);
    assert.equal(product!.published, false);
    await Product.updateOne(
      { slug: row.slug },
      { $set: { image: "https://example.test/admin-magnet.png" } },
    );
  }
  await applySingleMagnetCorrections();
  assert.equal(
    (await Product.findOne({ slug: rows[0].slug }))!.image,
    "https://example.test/admin-magnet.png",
  );
  const { settings } = await import("../src/schemas/index.js");
  const { createProductSettings } =
    await import("../../web/src/features/editor/studioTemplates.ts");
  const catalog = JSON.parse(
    await readFile(
      new URL("../../../public/custom-products.json", import.meta.url),
      "utf8",
    ),
  );
  const product = catalog.products.find(
    (p: any) => p.id === "custom-photo-magnets",
  );
  const design = createProductSettings(
    { ...product, id: String(new mongoose.Types.ObjectId()) },
    {},
  );
  assert.equal(settings.parse(design).studio!.surface, "magnet");
  assert.equal(
    settings.safeParse({
      ...design,
      studio: { ...design.studio, surface: "arbitrary" },
    }).success,
    false,
  );
});

test("gifting orders require discussion even when the stored catalogue has a price", async () => {
  const { createOrder } = await import("../src/services/order.service.js");
  const { orderBody } = await import("../src/schemas/index.js");
  const gift = await Product.create({ slug: "discussion-price-gift", title: "Gift pricing check", category: "GIFTING ITEMS", group: "Gifting Items", kind: "product", price: 799, priceDisplay: "₹ 799.00", published: true });
  const placed = await createOrder(aliceId, orderBody.parse({ name: "Alice", phone: "9876543210", items: [{ productId: String(gift._id), quantity: 2 }] }));
  assert.equal(placed.needsQuote, true);
  assert.equal(placed.items[0]!.unitPrice, null);
  assert.equal(placed.total, 0);
  assert.equal((await Product.findById(gift._id))!.price, 799);
});


test("explicit fixed-price gifts keep the owner-set price in cart orders", async () => {
  const { createOrder } = await import("../src/services/order.service.js");
  const { orderBody } = await import("../src/schemas/index.js");
  const gift = await Product.create({ slug: "fixed-price-gift-check", title: "Fixed gift", category: "GIFTING ITEMS", group: "Gifting Items", kind: "product", pricingMode: "fixed", price: 4000, published: true });
  const placed = await createOrder(aliceId, orderBody.parse({ name: "Alice", phone: "9876543210", items: [{ productId: String(gift._id), quantity: 2 }] }));
  assert.equal(placed.needsQuote, false);
  assert.equal(placed.items[0]!.unitPrice, 4000);
  assert.equal(placed.total, 8000);
});


test("approved gift import is additive and preserves later administrator edits", async () => {
  const { seedRequestedGiftProducts } = await import("../src/services/bootstrap.service.js");
  await Product.deleteOne({ slug: "gift-owner-fdda-trophy" });
  const before = await Product.countDocuments();
  await seedRequestedGiftProducts();
  assert.equal(await Product.countDocuments(), before + 1);
  const trophy = await Product.findOne({ slug: "gift-owner-fdda-trophy" });
  assert.equal(trophy!.price, 4000);
  assert.equal(trophy!.pricingMode, "fixed");
  await Product.updateOne({ _id: trophy!._id }, { $set: { price: 4500, published: false, image: "/api/previews/admin-trophy.png" } });
  await seedRequestedGiftProducts();
  const edited = await Product.findById(trophy!._id);
  assert.equal(edited!.price, 4500);
  assert.equal(edited!.published, false);
  assert.equal(edited!.image, "/api/previews/admin-trophy.png");
  assert.equal(await Product.countDocuments(), before + 1);
});

test("AI jobs enforce authentication, ownership, idempotency and daily allowances", async () => {
  const { randomUUID } = await import("node:crypto");
  const sharp = (await import("sharp")).default;
  const { AiDesignJob, AiDesignLedger } = await import("../src/models/ai-design.model.js");
  await Promise.all([AiDesignJob.init(), AiDesignLedger.init()]);
  const aiConfig = { ...config, AI_DESIGN_ENABLED: true, OPENAI_API_KEY: "fake-ai-server-key", AI_DESIGN_DAILY_LIMIT: 2, AI_DESIGN_GLOBAL_DAILY_LIMIT: 5 };
  const originalFetch = globalThis.fetch;
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "green" } }).png().toBuffer();
  let calls = 0; let rejectProvider = false;
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /^https:\/\/api.openai.com\/v1\/images\/(edits|generations)$/);
    calls++;
    if (rejectProvider) return Response.json({ error: { message: "private-key-should-not-leak" } }, { status: 401 });
    assert.ok((options!.body as FormData).get("image[]"));
    assert.equal((options!.body as FormData).get("background"), "transparent");
    await new Promise(resolve => setTimeout(resolve, 80));
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  };
  try {
    const aiApp = await createApp(aiConfig);
    const agent = request.agent(aiApp); const other = request.agent(aiApp);
    const token = await csrf(agent); await login(agent, "alice@example.test", token);
    const otherToken = await csrf(other); await login(other, "bob@example.test", otherToken);
    const body = { accountId: aliceId, chatId: randomUUID(), requestId: randomUUID(), prompt: "Make the uploaded design green", transparentBackground: true };
    await request(aiApp).post("/api/ai-design/jobs").send(body).expect(401);
    await agent.post("/api/ai-design/jobs").send(body).expect(403);
    await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, accountId: bobId }).expect(403);
    await mutation(agent, "post", `/api/ai-design/images?accountId=${bobId}`, token).set("Content-Type", "application/octet-stream").send(png).expect(403);
    const image = (await mutation(agent, "post", `/api/ai-design/images?accountId=${aliceId}`, token).set("Content-Type", "application/octet-stream").send(png).expect(201)).body.data.id;
    await mutation(other, "post", "/api/ai-design/jobs", otherToken).send({ ...body, accountId: bobId, sourceImageId: image }).expect(403);
    const first = (await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, sourceImageId: image }).expect(202)).body.data;
    const duplicate = (await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, sourceImageId: image }).expect(202)).body.data;
    assert.equal(duplicate.id, first.id);
    async function complete(id: string) {
      for (let i = 0; i < 150; i++) { const row = (await agent.get(`/api/ai-design/jobs/${id}`).expect(200)).body.data; if (["succeeded", "failed"].includes(row.status)) return row; await new Promise(resolve => setTimeout(resolve, 20)); }
      assert.fail("AI job did not finish");
    }
    const done = await complete(first.id); assert.equal(done.status, "succeeded"); assert.equal(calls, 1);
    await other.get(`/api/ai-design/jobs/${first.id}`).expect(403);
    await other.get(`/api/design-images/${done.resultImageId}`).expect(403);
    await agent.get(`/api/design-images/${done.resultImageId}`).expect(200).expect("Content-Type", /image\/png/);
    assert.equal((await other.get(`/api/ai-design/chats/${body.chatId}`).expect(200)).body.data.length, 0);
    assert.ok((await agent.get("/api/ai-design/chats").expect(200)).body.data.some((row: any) => row.chatId === body.chatId));
    rejectProvider = true;
    const second = (await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, requestId: randomUUID(), sourceImageId: done.resultImageId }).expect(202)).body.data;
    const failed = await complete(second.id); assert.equal(failed.status, "failed"); assert.equal(failed.errorCode, "AI_PROVIDER_AUTH"); assert.doesNotMatch(failed.message, /private-key-should-not-leak/); assert.equal(calls, 2);
    rejectProvider = false;
    const third = (await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, requestId: randomUUID(), sourceImageId: image }).expect(202)).body.data;
    const recoveredSuccess = await complete(third.id); assert.equal(recoveredSuccess.status, "succeeded"); assert.equal(calls, 3);
    const fourth = (await mutation(agent, "post", "/api/ai-design/jobs", token).send({ ...body, requestId: randomUUID(), sourceImageId: image }).expect(202)).body.data;
    const limited = await complete(fourth.id); assert.equal(limited.status, "failed"); assert.match(limited.message, /allowance/); assert.equal(calls, 3);
    const stale = await AiDesignJob.create({ owner: aliceId, chatId: randomUUID(), requestId: randomUUID(), prompt: "Interrupted", createdAt: new Date(Date.now() - 360000) });
    const recovered = (await agent.get(`/api/ai-design/jobs/${stale._id}`).expect(200)).body.data; assert.equal(recovered.status, "failed"); assert.equal(calls, 3);
    const disabledApp = await createApp(config), disabledAgent = request.agent(disabledApp), disabledToken = await csrf(disabledAgent);
    await login(disabledAgent, "alice@example.test", disabledToken);
    await mutation(disabledAgent, "post", "/api/ai-design/jobs", disabledToken).send(body).expect(503);
    assert.equal((await request(app).get("/api/ai-design/status").expect(200)).body.data.enabled, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("approval gates payment; only the owner can select COD and terminal orders stay closed", async () => {
  const isolatedApp = await createApp(config);
  const shopper = request.agent(isolatedApp), other = request.agent(isolatedApp), manager = request.agent(isolatedApp);
  const token = await csrf(shopper), otherToken = await csrf(other), managerToken = await csrf(manager);
  await login(shopper, "alice@example.test", token); await login(other, "bob@example.test", otherToken); await login(manager, "admin@example.test", managerToken);
  const p = await Product.create({ slug: "cod-approval-test", title: "COD gift", category: "Gifts", group: "Gifting Items", kind: "product", pricingMode: "fixed", price: 4000 });
  const body = { name: "Alice", phone: "9876543210", address: "Example delivery address", items: [{ productId: p.id, quantity: 1 }] };
  const placed = (await mutation(shopper, "post", "/api/orders", token).send(body).expect(201)).body.data;
  assert.equal(placed.approvedAt, null); assert.equal(placed.codAvailable, false);
  await mutation(shopper, "patch", `/api/orders/${placed.id}/payment`, token).send({ method: "cod" }).expect(409);
  await mutation(shopper, "patch", `/api/admin/orders/${placed.id}/approve`, token).send({ finalTotal: 4100 }).expect(403);
  await manager.patch(`/api/admin/orders/${placed.id}/approve`).send({ finalTotal: 4100 }).expect(403);
  await mutation(manager, "patch", `/api/admin/orders/${placed.id}`, managerToken).send({ status: "completed" }).expect(409);
  for (const finalTotal of [-1, 1.001, 10000001]) await mutation(manager, "patch", `/api/admin/orders/${placed.id}/approve`, managerToken).send({ finalTotal }).expect(400);
  const approved = (await mutation(manager, "patch", `/api/admin/orders/${placed.id}/approve`, managerToken).send({ finalTotal: 4100.25 }).expect(200)).body.data;
  assert.equal(approved.status, "confirmed"); assert.equal(approved.approvedTotal, 4100.25); assert.equal(approved.codAvailable, true);
  await mutation(manager, "patch", `/api/admin/orders/${placed.id}/approve`, managerToken).send({ finalTotal: 1 }).expect(409);
  await mutation(other, "patch", `/api/orders/${placed.id}/payment`, otherToken).send({ method: "cod" }).expect(403);
  await mutation(shopper, "patch", `/api/orders/${placed.id}/payment`, token).send({ method: "online" }).expect(400);
  const cod = (await mutation(shopper, "patch", `/api/orders/${placed.id}/payment`, token).send({ method: "cod" }).expect(200)).body.data;
  assert.equal(cod.paymentMethod, "cod"); assert.equal(cod.paymentStatus, "unpaid");
  await mutation(manager, "patch", `/api/admin/orders/${placed.id}`, managerToken).send({ status: "dispatched" }).expect(200);
  await mutation(shopper, "patch", `/api/orders/${placed.id}/payment`, token).send({ method: "cod" }).expect(409);
  await mutation(manager, "patch", `/api/admin/orders/${placed.id}`, managerToken).send({ status: "completed" }).expect(409);
  const collected = (await mutation(manager, "patch", `/api/admin/orders/${placed.id}`, managerToken).send({ status: "completed", paymentReceived: true }).expect(200)).body.data;
  assert.equal(collected.paymentStatus, "paid");
  await mutation(manager, "patch", `/api/admin/orders/${placed.id}`, managerToken).send({ status: "pending" }).expect(409);
  await shopper.get("/api/admin/orders-overview").expect(403);
  assert.ok((await manager.get("/api/admin/orders-overview").expect(200)).body.data.completed > 0);
  const digital = await Product.create({ slug: "cod-digital-test", title: "Digital file", category: "Art", group: "Image Library", kind: "image", price: 100 });
  const digitalOrder = (await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ productId: digital.id, quantity: 1 }] }).expect(201)).body.data;
  await mutation(manager, "patch", `/api/admin/orders/${digitalOrder.id}/approve`, managerToken).send({ finalTotal: 100 }).expect(200);
  await mutation(shopper, "patch", `/api/orders/${digitalOrder.id}/payment`, token).send({ method: "cod" }).expect(409);
  const noAddress = (await mutation(shopper, "post", "/api/orders", token).send({ ...body, address: "" }).expect(201)).body.data;
  await mutation(manager, "patch", `/api/admin/orders/${noAddress.id}/approve`, managerToken).send({ finalTotal: 4000 }).expect(200);
  await mutation(shopper, "patch", `/api/orders/${noAddress.id}/payment`, token).send({ method: "cod" }).expect(409);
});

test("Razorpay checkout uses approved server amount, reuses provider orders and verifies capture and webhooks", async () => {
  const { createPaymentService, paymentReadiness } = await import("../src/services/payment.service.js");
  const { Order } = await import("../src/models/order.model.js");
  const { createHmac } = await import("node:crypto");
  const payConfig = { ...config, RAZORPAY_KEY_ID: "rzp_test_example", RAZORPAY_KEY_SECRET: "test-secret-only", RAZORPAY_WEBHOOK_SECRET: "test-webhook-only" };
  assert.equal(paymentReadiness(config).ready, false);
  assert.equal(paymentReadiness({ ...payConfig, NODE_ENV: "production" }).ready, false);
  let creates = 0, captured = false, refunded = 0;
  const fake: typeof fetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/api\.razorpay\.com\/v1\//);
    if (init?.method === "POST") { creates++; const data = JSON.parse(String(init.body)); assert.equal(data.amount, 425025); assert.equal(data.currency, "INR"); await new Promise(resolve => setTimeout(resolve, 20)); return Response.json({ id: "order_testorder", ...data }); }
    return Response.json({ id: "pay_testpayment", order_id: "order_testorder", amount: 425025, currency: "INR", status: captured ? "captured" : "authorized", captured, amount_refunded: refunded });
  };
  const payments = createPaymentService(payConfig, fake);
  const p = await Product.create({ slug: "razorpay-payment-test", title: "Payment test gift", category: "Gifts", group: "Gifting Items", kind: "product", pricingMode: "fixed", price: 4000 });
  const order = await Order.create({ owner: aliceId, name: "Alice", phone: "9876543210", address: "Delivery address", items: [{ product: p!._id, title: "Gift", kind: "product", unit: "item", unitPrice: 4000, quantity: 1 }], total: 4000, needsQuote: false });
  await assert.rejects(payments.checkout(String(order.id), aliceId), /approved/);
  await assert.rejects(payments.checkout(String(order.id), bobId), /own|access|belong|Forbidden/i);
  await Order.updateOne({ _id: order._id }, { $set: { status: "confirmed", approvedAt: new Date(), approvedTotal: 4250.25 } });
  const concurrent = await Promise.allSettled([payments.checkout(String(order.id), aliceId), payments.checkout(String(order.id), aliceId)]);
  assert.equal(concurrent.filter(row => row.status === "fulfilled").length, 1); assert.equal(creates, 1);
  assert.equal((await payments.checkout(String(order.id), aliceId)).orderId, "order_testorder"); assert.equal(creates, 1);
  const sign = (value: string | Buffer, secret: string) => createHmac("sha256", secret).update(value).digest("hex");
  await assert.rejects(payments.verify(String(order.id), aliceId, "pay_testpayment", "order_testorder", "0".repeat(64)), /verification/);
  await assert.rejects(payments.verify(String(order.id), aliceId, "pay_testpayment", "order_other", sign("order_other|pay_testpayment", payConfig.RAZORPAY_KEY_SECRET)), /verification/);
  const signature = sign("order_testorder|pay_testpayment", payConfig.RAZORPAY_KEY_SECRET);
  assert.equal((await payments.verify(String(order.id), aliceId, "pay_testpayment", "order_testorder", signature)).paymentStatus, "initiated");
  captured = true;
  const paid = await payments.verify(String(order.id), aliceId, "pay_testpayment", "order_testorder", signature);
  assert.equal(paid.paymentStatus, "paid"); assert.equal(paid.status, "confirmed");
  await assert.rejects(payments.checkout(String(order.id), aliceId), /unpaid/);
  const payload = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_testpayment", order_id: "order_testorder", amount: 425025, currency: "INR", status: "captured", captured: true } } } }));
  await assert.rejects(payments.webhook(payload, "f".repeat(64)), /signature/);
  await payments.webhook(payload, sign(payload, payConfig.RAZORPAY_WEBHOOK_SECRET));
  await payments.webhook(payload, sign(payload, payConfig.RAZORPAY_WEBHOOK_SECRET));
  assert.equal((await Order.findById(order.id))!.paymentStatus, "paid");
  const wrongAmount = Buffer.from(payload.toString().replace('"amount":425025', '"amount":1'));
  await assert.rejects(payments.webhook(wrongAmount, sign(wrongAmount, payConfig.RAZORPAY_WEBHOOK_SECRET)), /amount/);
  refunded = 425025;
  const refund = Buffer.from(JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { payment_id: "pay_testpayment" } } } }));
  await payments.webhook(refund, sign(refund, payConfig.RAZORPAY_WEBHOOK_SECRET));
  await payments.webhook(payload, sign(payload, payConfig.RAZORPAY_WEBHOOK_SECRET));
  assert.equal((await Order.findById(order.id))!.paymentStatus, "review");
  const originalFetch = globalThis.fetch; globalThis.fetch = fake;
  try {
    const wiredApp = await createApp(payConfig);
    await request(wiredApp).post("/api/payments/razorpay/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", sign(payload, payConfig.RAZORPAY_WEBHOOK_SECRET)).send(payload.toString()).expect(200);
    await request(wiredApp).post("/api/payments/razorpay/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", "0".repeat(64)).send(payload.toString()).expect(400);
    const owner = request.agent(wiredApp); const token = await csrf(owner); await login(owner, "alice@example.test", token);
    await owner.post(`/api/orders/${order.id}/checkout`).send({}).expect(403);
    await mutation(owner, "post", `/api/orders/${order.id}/checkout`, token).send({ amount: 1 }).expect(400);
    await request(wiredApp).post(`/api/orders/${order.id}/checkout`).send({}).expect(401);
  } finally { globalThis.fetch = originalFetch; }
});


test("rejected AI allowance recovery is atomic, repeatable and leaves uncertain outcomes reserved", async () => {
  const { randomUUID } = await import("node:crypto");
  const { AiDesignJob, AiDesignLedger } = await import("../src/models/ai-design.model.js");
  const { recoverRejectedAiAllowances } = await import("../src/services/ai-allowance-recovery.js");
  const owner = new mongoose.Types.ObjectId(), date = new Date().toISOString().slice(0, 10);
  const ledger = `user:${owner}:${date}`;
  await AiDesignLedger.create({ _id: ledger, count: 3 });
  for (const [errorCode, message] of [["AI_PROVIDER_CREDITS", "Credits unavailable"], ["", "The AI provider allowance is unavailable. Contact PHULO or try later."], ["AI_PROVIDER_UNAVAILABLE", "Timed out"]]) {
    await AiDesignJob.create({ owner, chatId: randomUUID(), requestId: randomUUID(), prompt: "Recovery test", status: "failed", errorCode, message });
  }
  await Promise.all([recoverRejectedAiAllowances(), recoverRejectedAiAllowances()]);
  assert.equal((await AiDesignLedger.findById(ledger))!.count, 1);
  await recoverRejectedAiAllowances();
  assert.equal((await AiDesignLedger.findById(ledger))!.count, 1);
});

test("print requests attach owned artwork, require physical products and remain quoted until approval", async () => {
  const sharp = (await import("sharp")).default;
  const printApp = await createApp(config);
  const shopper = request.agent(printApp), other = request.agent(printApp), manager = request.agent(printApp);
  const token = await csrf(shopper), otherToken = await csrf(other), managerToken = await csrf(manager);
  await login(shopper, "alice@example.test", token); await login(other, "bob@example.test", otherToken); await login(manager, "admin@example.test", managerToken);
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "purple" } }).png().toBuffer();
  const imageId = (await mutation(shopper, "post", "/api/design-images", token).set("Content-Type", "application/octet-stream").send(png).expect(201)).body.data.id;
  const physical = await Product.create({ title: "Artwork print product", slug: "artwork-print-product", category: "Printing", group: "Printing Products", kind: "product", published: true, price: 99, customisation: { family: "Print", quoteRequired: false, options: [{ key: "finish", label: "Finish", values: ["Matte", "Gloss"] }], profile: { width: 600, height: 400, label: "Print", twoSided: false, mockup: false } } });
  const digital = await Product.create({ title: "Digital only", slug: "artwork-digital-only", category: "Library", group: "Image Library", kind: "image", published: true, price: 99 });
  const design = { headline: "", subtitle: "", bg: "#ffffff", fg: "#123456", font: "Arial", size: 48, y: 300, square: false, hasUploadedImage: true, artworkApproved: true, baseProductId: physical.id, productOptions: { finish: "Matte" }, studio: { version: 1, format: "product", width: 600, height: 400, template: "full-photo", pages: { front: { background: "#ffffff", elements: [{ id: "print-photo", type: "image", uploadId: imageId, left: 300, top: 200, width: 300, height: 200, scaleX: 1, scaleY: 1, angle: 0, fill: "#ffffff", opacity: 1, locked: false }] }, back: { background: "#ffffff", elements: [] } } } };
  const body = { name: "Alice", phone: "9876543210", address: "Print delivery address", notes: "Confirm colour before printing", items: [{ productId: physical.id, quantity: 5, customization: { requirements: "Print attached artwork", options: { finish: "Matte" }, design, printArtwork: { imageId, material: "Ask PHULO", size: "12 x 18 inches", printing: "Digital printing", reviewed: true } } }] };
  await mutation(other, "post", "/api/orders", otherToken).send(body).expect(403);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, address: " " }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], productId: digital.id }] }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], customization: { ...body.items[0]!.customization, options: { finish: "Invalid" } } }] }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], customization: { ...body.items[0]!.customization, printArtwork: { ...body.items[0]!.customization.printArtwork, reviewed: false } } }] }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], customization: { ...body.items[0]!.customization, design: undefined } }] }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], customization: { ...body.items[0]!.customization, design: { ...design, artworkApproved: false } } }] }).expect(400);
  await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], customization: { ...body.items[0]!.customization, design: { ...design, baseProductId: digital.id } } }] }).expect(400);
  const order = (await mutation(shopper, "post", "/api/orders", token).send(body).expect(201)).body.data;
  assert.equal(order.status, "pending"); assert.equal(order.total, 0); assert.equal(order.needsQuote, true); assert.equal(order.approvedAt, null); assert.equal(order.codAvailable, false);
  assert.equal(order.items[0].customization.printArtwork.imageId, imageId);
  assert.equal(order.items[0].customization.printArtwork.size, "12 x 18 inches");
  assert.equal(order.items[0].customization.design.studio.pages.front.elements[0].uploadId, imageId);
  assert.equal(order.items[0].customization.design.artworkApproved, true);
  await mutation(shopper, "patch", `/api/orders/${order.id}/payment`, token).send({ method: "cod" }).expect(409);
  await request(app).get(`/api/admin/orders/${order.id}/artwork/0`).expect(401);
  await shopper.get(`/api/admin/orders/${order.id}/artwork/0`).expect(403);
  await other.get(`/api/design-images/${imageId}`).expect(403);
  await manager.get(`/api/admin/orders/${order.id}/artwork/0`).expect(200).expect("Content-Type", /image\/png/).expect("Cache-Control", "private, no-store");
  await manager.get(`/api/admin/orders/${order.id}/artwork/0?imageId=${imageId}`).expect(200);
  await manager.get(`/api/admin/orders/${order.id}/artwork/0?imageId=${new mongoose.Types.ObjectId()}`).expect(404);
  await manager.get(`/api/admin/orders/${order.id}/artwork/1`).expect(404);
  await manager.get(`/api/admin/orders/${order.id}/artwork/-1`).expect(400);
  const approved = (await mutation(manager, "patch", `/api/admin/orders/${order.id}/approve`, managerToken).send({ finalTotal: 750 }).expect(200)).body.data;
  assert.equal(approved.approvedTotal, 750); assert.equal(approved.codAvailable, true);
  const cod = (await mutation(shopper, "patch", `/api/orders/${order.id}/payment`, token).send({ method: "cod" }).expect(200)).body.data;
  assert.equal(cod.paymentMethod, "cod"); assert.equal(cod.paymentStatus, "unpaid");
  const plain = await Product.create({ title: "Direct poster", slug: "direct-poster-test", category: "Print", group: "Printing Products", kind: "product", published: true, price: 99 });
  const direct = (await mutation(shopper, "post", "/api/orders", token).send({ ...body, items: [{ ...body.items[0], productId: plain.id, customization: { requirements: "Direct print", printArtwork: body.items[0]!.customization.printArtwork } }] }).expect(201)).body.data;
  assert.equal(direct.needsQuote, true); assert.equal(direct.items[0].customization.design, undefined);
});
