import { AiDesignJob, AiDesignLedger } from "../models/ai-design.model.js";

// Only explicit provider rejections are refundable. Timeouts and unusable output
// can already have incurred provider cost, so their reservations remain intact.
export const refundableAiErrors = new Set(["AI_PROVIDER_CREDITS", "AI_PROVIDER_RATE_LIMIT", "AI_PROVIDER_QUOTA_UNKNOWN", "AI_PROVIDER_AUTH", "AI_PROVIDER_ACCESS", "AI_PROVIDER_MODEL"]);
export async function restoreRejectedAiAllowance(job: { _id: unknown; owner: unknown; createdAt: Date }) {
  const date = job.createdAt.toISOString().slice(0, 10), marker = String(job._id);
  for (const id of [`user:${job.owner}:${date}`, `global:${date}`]) {
    // Marker and decrement are one atomic operation, including at count zero.
    // Retrying recovery or restarting the server cannot refund a job twice.
    await AiDesignLedger.updateOne({ _id: id, refundedJobs: { $ne: marker } }, [{ $set: {
      count: { $max: [0, { $subtract: [{ $ifNull: ["$count", 0] }, 1] }] },
      refundedJobs: { $setUnion: [{ $ifNull: ["$refundedJobs", []] }, [marker]] },
    } }], { updatePipeline: true });
  }
}
export async function recoverRejectedAiAllowances() {
  const cursor = AiDesignJob.find({ status: "failed", createdAt: { $gte: new Date(Date.now() - 3 * 86400000) }, $or: [
    { errorCode: { $in: [...refundableAiErrors] } },
    // Before structured diagnostics, this exact message was only returned on 429.
    { message: "The AI provider allowance is unavailable. Contact PHULO or try later." },
  ] }).select("_id owner createdAt").cursor();
  for await (const job of cursor) await restoreRejectedAiAllowance(job);
}
