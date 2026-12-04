import { refundableAiErrors, restoreRejectedAiAllowance } from "./ai-allowance-recovery.js";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { Config } from "../config/env.js";
import { AppError } from "../lib.js";
import { assertOwner } from "../middleware/authenticate.js";
import { AiDesignJob, AiDesignLedger, aiJobDto } from "../models/ai-design.model.js";
import { DesignImage } from "../models/design-image.model.js";
import { ownedImage, uploadDesignImage } from "./design-image.service.js";
import { bucket, storageStatus } from "./blob.service.js";
import { generateAiImage } from "./ai-image-provider.js";
export interface AiRequest { accountId: string; chatId: string; requestId: string; prompt: string; sourceImageId?: string; transparentBackground?: boolean }
export function aiDesignStatus(config: Config) {
  return { enabled: config.AI_DESIGN_ENABLED && !!config.OPENAI_API_KEY?.trim(), dailyLimit: config.AI_DESIGN_DAILY_LIMIT, uploadLimitMB: 8 };
}
async function claimAllowance(id: string, limit: number) {
  try {
    await AiDesignLedger.updateOne({ _id: id }, { $setOnInsert: { count: 0, expiresAt: new Date(Date.now() + 3 * 86400000) } }, { upsert: true });
  } catch (error: any) { if (error?.code !== 11000) throw error; }
  const row = await AiDesignLedger.findOneAndUpdate({ _id: id, count: { $lt: limit } }, { $inc: { count: 1 } });
  if (!row) throw new AppError(429, "AI_ALLOWANCE", "The daily AI allowance has been reached. Try another day or contact PHULO.");
}
export function createAiDesignService(config: Config, transport: typeof fetch = fetch) {
  async function work(id: string) {
    const token = randomUUID(); let locked = false; let resultImageId: string | undefined; let failure = ""; let failureCode = ""; let allowanceReserved = false;
    const job = await AiDesignJob.findById(id); if (!job) return;
    try {
      try { await AiDesignLedger.updateOne({ _id: "provider-lock" }, { $setOnInsert: { until: new Date(0), count: 0 } }, { upsert: true }); }
      catch (error: any) { if (error?.code !== 11000) throw error; }
      const lease = await AiDesignLedger.findOneAndUpdate({ _id: "provider-lock", until: { $lte: new Date() } }, { $set: { until: new Date(Date.now() + 300000), token } });
      if (!lease) throw new AppError(409, "AI_BUSY", "AI is working on another design. Please try again shortly.");
      locked = true;
      if (await DesignImage.countDocuments({ owner: job.owner }) >= 30) throw new AppError(413, "UPLOAD_LIMIT", "Your account image limit is full. Contact PHULO before generating another image.");
      const usage = await storageStatus(config);
      if (usage.limitBytes - usage.usedBytes < 8 * 1024 * 1024) throw new AppError(413, "STORAGE_LIMIT", "Image storage is nearly full. Contact PHULO before generating another image.");
      let source: Buffer | undefined;
      if (job.sourceImageId) {
        const image = await ownedImage(String(job.sourceImageId), String(job.owner));
        const stream = bucket("previews").openDownloadStream(image.gridfsId); const parts: Buffer[] = []; let total = 0;
        for await (const part of stream) { const bytes = Buffer.from(part); total += bytes.length; if (total > 16 * 1024 * 1024) { stream.destroy(); throw new AppError(413, "IMAGE_LIMIT", "Choose a smaller source image."); } parts.push(bytes); }
        source = Buffer.concat(parts);
      }
      const date = new Date().toISOString().slice(0, 10); const globalId = `global:${date}`;
      await claimAllowance(globalId, config.AI_DESIGN_GLOBAL_DAILY_LIMIT);
      try { await claimAllowance(`user:${job.owner}:${date}`, config.AI_DESIGN_DAILY_LIMIT); }
      catch (error) { await AiDesignLedger.updateOne({ _id: globalId }, { $inc: { count: -1 } }); throw error; }
      allowanceReserved = true;
      await AiDesignJob.updateOne({ _id: id, status: "pending" }, { $set: { status: "running" } });
      const png = await generateAiImage(config, job.prompt, source, transport, { transparentBackground: job.transparentBackground });
      resultImageId = (await uploadDesignImage(String(job.owner), png, config)).id;
    } catch (error) { failureCode = error instanceof AppError ? error.code : "AI_REQUEST_FAILED"; failure = error instanceof AppError ? error.message : "The AI request could not finish. It has not been retried automatically. Check your chat before trying again."; if (failureCode.startsWith("AI_PROVIDER_")) console.warn("AI_IMAGE_PROVIDER_FAILURE", JSON.stringify({ code: failureCode })); }
    finally {
      try {
        if (allowanceReserved && refundableAiErrors.has(failureCode)) {
          await restoreRejectedAiAllowance(job);
          failure += " This rejection does not use your daily design allowance.";
        }
      } finally {
        if (locked) await AiDesignLedger.updateOne({ _id: "provider-lock", token }, { $set: { until: new Date(0) }, $unset: { token: 1 } }).catch(() => undefined);
      }
    }
    await AiDesignJob.updateOne({ _id: id, status: { $in: ["pending", "running"] } }, { $set: resultImageId ? { status: "succeeded", resultImageId, message: "Your AI design is ready. Check text and details before printing." } : { status: "failed", errorCode: failureCode || "AI_OUTPUT_INVALID", message: failure || "AI returned no image." } });
  }
  return {
    async start(owner: string, body: AiRequest) {
      assertOwner(body.accountId, owner);
      if (!aiDesignStatus(config).enabled) throw new AppError(503, "AI_NOT_CONFIGURED", "AI editing is awaiting the site's API connection. Preview and local resize are still available.");
      const existing = await AiDesignJob.findOne({ owner, requestId: body.requestId });
      if (existing) return aiJobDto(existing);
      if (body.sourceImageId) await ownedImage(body.sourceImageId, owner);
      if (await AiDesignJob.countDocuments({ owner, chatId: body.chatId }) >= 20) throw new AppError(409, "AI_CHAT_LIMIT", "This chat has reached 20 requests. Start a new chat.");
      if (await AiDesignJob.distinct("chatId", { owner }).then(ids => ids.length) >= 30 && !await AiDesignJob.exists({ owner, chatId: body.chatId })) throw new AppError(409, "AI_HISTORY_LIMIT", "Your chat history limit has been reached. Contact PHULO.");
      let job;
      try { job = await AiDesignJob.create({ owner, ...body }); }
      catch (error: any) { if (error?.code === 11000) return aiJobDto(await AiDesignJob.findOne({ owner, requestId: body.requestId })); throw error; }
      void work(String(job._id)).catch(() => undefined);
      return aiJobDto(job);
    },
    async get(owner: string, id: string) {
      const job = await AiDesignJob.findById(id);
      if (!job) throw new AppError(404, "NOT_FOUND", "AI design request not found.");
      assertOwner(job.owner, owner);
      if (["pending", "running"].includes(job.status) && job.createdAt.getTime() < Date.now() - 300000) {
        await AiDesignJob.updateOne({ _id: id, status: { $in: ["pending", "running"] } }, { $set: { status: "failed", message: "The server could not confirm this request's result. It will not be retried automatically. Check your allowance before trying again." } });
        return aiJobDto(await AiDesignJob.findById(id));
      }
      return aiJobDto(job);
    },
    async history(owner: string, chatId: string) { return (await AiDesignJob.find({ owner, chatId }).sort({ createdAt: 1 }).limit(20)).map(aiJobDto); },
    async chats(owner: string) {
      return AiDesignJob.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(owner) } },
        { $sort: { createdAt: 1 } }, { $group: { _id: "$chatId", title: { $first: "$prompt" }, updatedAt: { $last: "$updatedAt" } } },
        { $sort: { updatedAt: -1 } }, { $limit: 30 }, { $project: { _id: 0, chatId: "$_id", title: { $substrCP: ["$title", 0, 70] }, updatedAt: 1 } },
      ]);
    },
  };
}
