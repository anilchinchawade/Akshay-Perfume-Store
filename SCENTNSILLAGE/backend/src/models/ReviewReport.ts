import mongoose, { Schema } from "mongoose";
const reviewReportSchema = new Schema({
  reviewId: { type: Schema.Types.ObjectId, ref: "Review", required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  reporterId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  reason: { type: String, enum: ["spam", "offensive", "fake", "irrelevant", "conflict_of_interest", "other"], required: true },
  details: { type: String, trim: true, maxlength: 500, default: "" },
  status: { type: String, enum: ["pending", "under_review", "dismissed", "actioned"], default: "pending", index: true },
  adminNote: { type: String, trim: true, maxlength: 500, default: "" },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  action: { type: String, enum: ["none", "hidden", "rejected"], default: "none" },
}, { timestamps: true });
reviewReportSchema.index({ reviewId: 1, reporterId: 1 }, { unique: true });
reviewReportSchema.index({ status: 1, createdAt: -1 });
export const ReviewReport = mongoose.models.ReviewReport || mongoose.model("ReviewReport", reviewReportSchema);
