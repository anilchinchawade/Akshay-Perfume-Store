import mongoose, { Schema } from "mongoose";

const notificationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  orderNumber: { type: String, required: true },
  type: { type: String, enum: ["order_received", "order_confirmed", "order_shipped", "order_delivered", "order_cancelled", "return_request_submitted", "return_request_under_review", "return_request_approved", "return_request_rejected", "return_request_received", "return_request_refunded", "return_exchange_shipped", "return_exchange_delivered"], required: true },
  title: { type: String, required: true, maxlength: 140 },
  message: { type: String, required: true, maxlength: 500 },
  link: { type: String, required: true },
  readAt: Date,
  dedupeKey: { type: String, required: true, unique: true },
}, { timestamps: true });

notificationSchema.index({ userId: 1, createdAt: -1 });
export const Notification = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);
