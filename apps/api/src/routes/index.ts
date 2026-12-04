import { createPaymentService, paymentReadiness } from "../services/payment.service.js";
import { createAiDesignService, aiDesignStatus } from "../services/ai-design.service.js";
import { productImage } from "../product-images.js";
import { pipeline } from "node:stream/promises";
import { bucket, storageStatus } from "../services/blob.service.js";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Config } from "../config/env.js";
import type { AuthService } from "../services/auth.service.js";
import { authenticate, authorizeRoles } from "../middleware/authenticate.js";
import { validate } from "../middleware/validate.js";
import { csrf } from "../middleware/csrf.js";
import * as s from "../schemas/index.js";
import * as catalog from "../controllers/catalog.controller.js";
import * as orders from "../controllers/order.controller.js";
import * as designs from "../controllers/design.controller.js";
import {
  ownedImage,
  uploadDesignImage,
} from "../services/design-image.service.js";
import { DesignImage } from "../models/design-image.model.js";
import { Order } from "../models/order.model.js";
import { Product } from "../models/product.model.js";
import { AppError } from "../lib.js";
import { createOrder } from "../services/order.service.js";
import * as files from "../services/file.service.js";
import { ok } from "../lib.js";
export function resourceRoutes(auth: AuthService, config: Config) {
  const r = Router(),
    identity = authenticate(auth),
    roles = authorizeRoles("admin"),
    protect = csrf(config).protect;
  const writeLimit = rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many changes. Please wait a minute.",
      },
    },
  });
  const payments = createPaymentService(config);
  r.get("/payments/status", (_req, res) => ok(res, paymentReadiness(config)));
  r.post("/orders/:id/checkout", identity, protect, writeLimit, validate({ params: s.idParams, body: z.object({}).strict() }), async (req, res) => ok(res, await payments.checkout(req.validated.params.id, req.identity!.userId)));
  r.post("/orders/:id/payment-verify", identity, protect, writeLimit, validate({ params: s.idParams, body: z.object({ paymentId: z.string().regex(/^pay_[a-zA-Z0-9]+$/), orderId: z.string().regex(/^order_[a-zA-Z0-9]+$/), signature: z.string().regex(/^[a-f0-9]{64}$/i) }).strict() }), async (req, res) => ok(res, await payments.verify(req.validated.params.id, req.identity!.userId, req.validated.body.paymentId, req.validated.body.orderId, req.validated.body.signature)));
  const aiDesign = createAiDesignService(config);
  r.get("/ai-design/status", (_req, res) => ok(res, aiDesignStatus(config)));
  r.get("/ai-design/chats", identity, async (req, res) => ok(res, await aiDesign.chats(req.identity!.userId)));
  r.get("/ai-design/chats/:chatId", identity, validate({ params: z.object({ chatId: z.uuid() }).strict() }), async (req, res) => ok(res, await aiDesign.history(req.identity!.userId, req.validated.params.chatId)));
  r.get("/ai-design/jobs/:id", identity, validate({ params: s.idParams }), async (req, res) => ok(res, await aiDesign.get(req.identity!.userId, req.validated.params.id)));
  r.post("/ai-design/images", identity, protect, writeLimit, validate({ query: z.object({ accountId: z.string().regex(/^[a-f\d]{24}$/i) }).strict() }), express.raw({ type: "application/octet-stream", limit: "8mb" }), async (req, res) => {
    if (!aiDesignStatus(config).enabled) throw new AppError(503, "AI_NOT_CONFIGURED", "AI editing is awaiting the site's API connection.");
    if (req.validated.query.accountId !== req.identity!.userId) throw new AppError(403, "FORBIDDEN", "Your account changed. Sign in again before sending this design.");
    ok(res, await uploadDesignImage(req.identity!.userId, req.body, config), 201);
  });
  r.post("/ai-design/jobs", identity, protect, writeLimit, validate({ body: z.object({ chatId: z.uuid(), requestId: z.uuid(), prompt: z.string().trim().min(3).max(2000), transparentBackground: z.boolean().optional(), accountId: z.string().regex(/^[a-f\d]{24}$/i), sourceImageId: z.string().regex(/^[a-f\d]{24}$/i).optional() }).strict() }), async (req, res) => ok(res, await aiDesign.start(req.identity!.userId, req.validated.body), 202));
  r.get("/library", validate({ query: s.productQuery }), async (req, res) => {
    req.validated.query.group = "Image Library";
    await catalog.list(req, res, () => {});
  });
  r.get("/library/categories", async (_req, res) =>
    ok(
      res,
      await Product.distinct("libraryCategory", {
        published: true,
        libraryCategory: { $exists: true },
      }),
    ),
  );
  r.post(
    "/library/:id/license",
    identity,
    protect,
    writeLimit,
    validate({
      params: s.idParams,
      body: z
        .object({
          name: z.string().trim().min(2).max(100),
          phone: z.string().regex(/^\+?[\d ()-]{8,20}$/),
        })
        .strict(),
    }),
    async (req, res) => {
      const product = await Product.findOne({
        _id: req.validated.params.id,
        published: true,
        libraryCategory: { $exists: true },
      });
      if (!product || !product.hasFile)
        throw new AppError(
          409,
          "UNAVAILABLE",
          "This original is not available for licensing yet.",
        );
      ok(
        res,
        await createOrder(req.identity!.userId, {
          ...req.validated.body,
          address: "",
          notes: "Image Library HD license request",
          items: [
            {
              productId: String(product._id),
              quantity: 1,
              customization: {
                requirements: "HD digital illustration license",
              },
            },
          ],
        }),
        201,
      );
    },
  );
  r.get(
    "/design-images",
    identity,
    validate({ query: z.object({}).strict() }),
    async (req, res) => {
      const images = await DesignImage.find({ owner: req.identity!.userId })
        .sort({ createdAt: -1 })
        .limit(30)
        .select("_id createdAt");
      ok(
        res,
        images.map((image) => ({
          id: String(image._id),
          createdAt: image.createdAt,
        })),
      );
    },
  );
  r.post(
    "/design-images",
    identity,
    protect,
    writeLimit,
    express.raw({ type: "application/octet-stream", limit: "8mb" }),
    async (req, res) =>
      ok(
        res,
        await uploadDesignImage(req.identity!.userId, req.body, config),
        201,
      ),
  );
  r.get(
    "/design-images/:id",
    identity,
    validate({ params: s.idParams }),
    async (req, res) => {
      const image = await ownedImage(
        req.validated.params.id,
        req.identity!.userId,
      );
      res.type("image/png");
      res.set("Cache-Control", "private, no-store");
      await pipeline(
        bucket("previews").openDownloadStream(image.gridfsId),
        res,
      );
    },
  );
  r.get("/custom-products/categories", async (_req, res) =>
    ok(
      res,
      (await Product.aggregate([
        {
          $match: {
            published: true,
            libraryCategory: { $exists: false },
            "customisation.family": { $exists: true },
          },
        },
        { $sort: { sourceOrder: 1, _id: 1 } },
        {
          $group: {
            _id: "$customisation.family",
            count: { $sum: 1 },
            image: { $first: "$image" },
            sampleTitle: { $first: "$title" },
          },
        },
        { $sort: { _id: 1 } },
        {
          $project: {
            _id: 0,
            name: "$_id",
            count: 1,
            image: 1,
            sampleTitle: 1,
          },
        },
      ])).map((row) => ({ ...row, image: productImage({ image: row.image, title: row.sampleTitle, customisation: { family: row.name } }) })),
    ),
  );
  r.get("/categories", catalog.categories);
  r.get("/products", validate({ query: s.productQuery }), catalog.list);
  r.get(
    "/products/:id/preview",
    rateLimit({
      windowMs: 60000,
      limit: 60,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: "RATE_LIMITED",
          message: "Too many preview requests. Please wait a minute.",
        },
      },
    }),
    validate({ params: s.idParams, query: z.object({}).strict() }),
    catalog.preview,
  );
  r.get("/products/:id", validate({ params: s.idParams }), catalog.get);
  r.use("/orders", identity);
  r.get("/orders", validate({ query: s.orderQuery }), orders.list);
  r.post(
    "/orders",
    protect,
    writeLimit,
    validate({ body: s.orderBody }),
    orders.create,
  );
  r.patch("/orders/:id/payment", protect, writeLimit, validate({ params: s.idParams, body: s.orderPayment }), orders.payment);
  r.get("/orders/:id", validate({ params: s.idParams }), orders.get);
  r.patch(
    "/orders/:id/cancel",
    protect,
    validate({ params: s.idParams, body: z.object({}).strict() }),
    orders.cancel,
  );
  r.get(
    "/orders/:id/download/:itemIndex",
    validate({ params: s.downloadParams }),
    async (req, res, next) => {
      const f = await files.downloadFile(
        req.validated.params.id,
        req.validated.params.itemIndex,
        req.identity!.userId,
      );
      res.set("Cache-Control", "no-store");
      res.attachment(f.name);
      res.type("application/octet-stream");
      await pipeline(
        bucket("originals").openDownloadStream(f.gridfsId),
        res,
      ).catch((error) => {
        if (res.headersSent) res.destroy();
        else next(error);
      });
    },
  );
  r.use("/designs", identity);
  r.get("/designs", validate({ query: s.pagination.strict() }), designs.list);
  r.post(
    "/designs",
    protect,
    writeLimit,
    validate({ body: s.designBody }),
    designs.create,
  );
  r.get("/designs/:id", validate({ params: s.idParams }), designs.get);
  r.patch(
    "/designs/:id",
    protect,
    writeLimit,
    validate({ params: s.idParams, body: s.designBody }),
    designs.update,
  );
  r.delete(
    "/designs/:id",
    protect,
    validate({ params: s.idParams }),
    designs.remove,
  );
  r.use("/admin", identity, roles);
  r.get("/admin/storage", async (_req, res) =>
    ok(res, await storageStatus(config)),
  );
  r.get(
    "/admin/products",
    validate({ query: s.productQuery }),
    catalog.adminList,
  );
  r.post(
    "/admin/products",
    protect,
    writeLimit,
    validate({ body: s.productBody }),
    catalog.create,
  );
  r.patch(
    "/admin/products/:id",
    protect,
    writeLimit,
    validate({ params: s.idParams, body: s.productBody }),
    catalog.update,
  );
  r.delete(
    "/admin/products/:id",
    protect,
    validate({ params: s.idParams }),
    catalog.hide,
  );
  r.post(
    "/admin/products/:id/file",
    protect,
    writeLimit,
    validate({ params: s.idParams, query: s.filenameQuery }),
    express.raw({ type: "application/octet-stream", limit: "20mb" }),
    async (req, res) =>
      ok(
        res,
        await files.saveOriginal(
          req.validated.params.id,
          req.body,
          req.validated.query.filename,
          config,
        ),
      ),
  );
  r.delete(
    "/admin/products/:id/file",
    protect,
    validate({ params: s.idParams }),
    async (req, res) =>
      ok(res, await files.deleteOriginal(req.validated.params.id)),
  );
  r.post(
    "/admin/products/:id/preview",
    protect,
    writeLimit,
    validate({ params: s.idParams }),
    express.raw({ type: "application/octet-stream", limit: "8mb" }),
    async (req, res) =>
      ok(
        res,
        await files.savePreview(req.validated.params.id, req.body, config),
      ),
  );
  r.patch("/admin/orders/:id/approve", protect, writeLimit, validate({ params: s.idParams, body: s.orderApproval }), orders.approve);
  r.get("/admin/orders-overview", orders.overview);
  r.get("/admin/orders", validate({ query: s.orderQuery }), orders.adminList);
  r.get("/admin/orders/:id/artwork/:itemIndex", validate({ params: z.object({ id: s.id, itemIndex: z.coerce.number().int().min(0).max(29) }).strict(), query: z.object({ imageId: s.id.optional() }).strict() }), async (req, res) => {
    const order = await Order.findById(req.validated.params.id);
    const artwork = order?.items[req.validated.params.itemIndex]?.customization?.printArtwork;
    if (!order || !artwork) throw new AppError(404, "NOT_FOUND", "Order artwork not found.");
    const imageId = req.validated.query.imageId || artwork.imageId;
    const studio = order.items[req.validated.params.itemIndex]?.customization?.design?.studio;
    const allowed = new Set([artwork.imageId, ...[...(studio?.pages?.front?.elements || []), ...(studio?.pages?.back?.elements || [])].map((item: { uploadId?: string }) => item.uploadId).filter(Boolean)]);
    if (!allowed.has(imageId)) throw new AppError(404, "NOT_FOUND", "This image is not attached to this order item.");
    const image = await ownedImage(imageId, String(order.owner));
    res.type("image/png").set("Cache-Control", "private, no-store");
    await pipeline(bucket("previews").openDownloadStream(image.gridfsId), res);
  });
  r.patch(
    "/admin/orders/:id",
    protect,
    writeLimit,
    validate({ params: s.idParams, body: s.orderStatus }),
    orders.adminUpdate,
  );
  return r;
}
