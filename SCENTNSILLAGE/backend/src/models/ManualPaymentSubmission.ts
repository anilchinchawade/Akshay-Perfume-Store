import mongoose, { Schema } from "mongoose";

const manualPaymentSubmissionSchema = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  orderNumber: { type: String, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  utr: { type: String, required: true, unique: true, trim: true, uppercase: true },
  screenshotUrl: { type: String, default: "" },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  rejectionReason: String,
}, { timestamps: true });

export const ManualPaymentSubmission = mongoose.models.ManualPaymentSubmission || mongoose.model("ManualPaymentSubmission", manualPaymentSubmissionSchema);
