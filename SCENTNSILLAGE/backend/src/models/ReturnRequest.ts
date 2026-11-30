import mongoose, { Schema } from "mongoose";

const returnRequestItemSchema = new Schema({
  orderItemIndex: { type: Number, required: true, min: 0 },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  variantId: { type: String, required: true },
  productName: { type: String, required: true },
  size: String,
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  image: String,
}, { _id: false });

const returnRequestSchema = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  orderNumber: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  requestType: { type: String, enum: ["return", "exchange"], required: true },
  reason: { type: String, enum: ["changed_mind", "damaged_defective", "wrong_item", "other"], required: true },
  condition: { type: String, enum: ["sealed_unopened", "opened_used", "damaged_package"], required: true },
  description: { type: String, trim: true, maxlength: 1000, default: "" },
  items: { type: [returnRequestItemSchema], required: true, validate: [(items: unknown[]) => items.length > 0, "Select at least one order item."] },
  evidenceImages: { type: [String], default: [], validate: [(images: string[]) => images.length <= 4, "A maximum of four evidence images is allowed."] },
  status: { type: String, enum: ["submitted", "under_review", "approved", "rejected", "return_shipped", "received", "exchange_shipped", "completed"], default: "submitted", index: true },
  deliveredAt: { type: Date, required: true },
  requestedAt: { type: Date, default: Date.now },
  reviewHistory: [{
    status: { type: String, enum: ["under_review", "approved", "rejected"], required: true },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    changedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    changedAt: { type: Date, default: Date.now, required: true },
  }],
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  adminNote: { type: String, trim: true, maxlength: 1000, default: "" },
  processingHistory: [{
    action: { type: String, enum: ["received", "refund_processed", "exchange_dispatched", "exchange_delivered"], required: true },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    changedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    changedAt: { type: Date, default: Date.now, required: true },
  }],
  settlement: {
    outcome: { type: String, enum: ["refund", "exchange"] },
    state: { type: String, enum: ["processing", "completed", "failed"] },
    attemptId: String,
    processedAt: Date,
    processedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 1000 },
    acceptedItems: [{ orderItemIndex: Number, acceptedQuantity: Number, restockQuantity: Number }],
    refundReference: { type: String, trim: true, maxlength: 120 },
    refundAmount: { type: Number, min: 0 },
    shippingRefund: { type: Number, min: 0, default: 0 },
    replacementItems: [{ productId: { type: Schema.Types.ObjectId, ref: "Product" }, variantId: String, productName: String, size: String, quantity: Number, unitPrice: Number }],
    courierName: { type: String, trim: true, maxlength: 100 },
    trackingNumber: { type: String, trim: true, maxlength: 120 },
    trackingUrl: { type: String, trim: true, maxlength: 1000 },
    shippedAt: Date,
    deliveredAt: Date,
  },
}, { timestamps: true });

// One consolidated request per order prevents duplicate submissions. Customers
// can include multiple products/quantities in that request.
returnRequestSchema.index({ orderId: 1, userId: 1 }, { unique: true });
returnRequestSchema.index({ userId: 1, createdAt: -1 });

export const ReturnRequest = mongoose.models.ReturnRequest || mongoose.model("ReturnRequest", returnRequestSchema);
