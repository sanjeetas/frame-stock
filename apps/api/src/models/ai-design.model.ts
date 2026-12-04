import { Schema, model } from "mongoose";
const job = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  chatId: { type: String, required: true },
  requestId: { type: String, required: true },
  transparentBackground: { type: Boolean, default: false },
  prompt: { type: String, required: true, maxlength: 2000 },
  sourceImageId: { type: Schema.Types.ObjectId, ref: "DesignImage" },
  resultImageId: { type: Schema.Types.ObjectId, ref: "DesignImage" },
  status: { type: String, enum: ["pending", "running", "succeeded", "failed"], default: "pending" },
  message: { type: String, default: "" },
  errorCode: { type: String, default: "" },
}, { timestamps: true });
job.index({ owner: 1, requestId: 1 }, { unique: true });
job.index({ owner: 1, chatId: 1, createdAt: 1 });
export const AiDesignJob = model("AiDesignJob", job);
const ledger = new Schema({ _id: String, count: { type: Number, default: 0 }, refundedJobs: { type: [String], default: [] }, until: Date, token: String, expiresAt: Date });
ledger.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const AiDesignLedger = model("AiDesignLedger", ledger);
export function aiJobDto(row: any) {
  return { id: String(row._id), chatId: row.chatId, requestId: row.requestId, prompt: row.prompt, status: row.status,
    sourceImageId: row.sourceImageId ? String(row.sourceImageId) : undefined,
    resultImageId: row.resultImageId ? String(row.resultImageId) : undefined,
    message: row.message, errorCode: row.errorCode || "", createdAt: row.createdAt };
}
