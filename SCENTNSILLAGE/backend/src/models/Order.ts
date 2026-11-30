import mongoose, { Schema } from "mongoose";

const orderItemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  productName: { type: String, required: true },
  productSlug: String,
  variantId: { type: String, required: true },
  size: String,
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true },
  image: String,
}, { _id: false });

const orderSchema = new Schema({
  orderNumber: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  items: { type: [orderItemSchema], required: true },
  shippingAddress: { fullName: String, email: String, phone: String, address: String, city: String, state: String, pincode: String },
  subtotal: { type: Number, required: true },
  shippingFee: { type: Number, required: true },
  total: { type: Number, required: true },
  currency: { type: String, default: "INR" },
  status: { type: String, enum: ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"], default: "pending" },
  paymentMethod: { type: String, enum: ["upi_manual", "cod", "razorpay"], default: "razorpay", index: true },
  paymentStatus: { type: String, enum: ["pending", "paid", "failed", "refunded"], default: "pending", index: true },
  paymentDetails: {
    utr: { type: String, trim: true },
    screenshotUrl: { type: String, trim: true },
    verificationStatus: { type: String, enum: ["not_submitted", "pending", "approved", "rejected"], default: "not_submitted" },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    rejectionReason: String,
  },
  reservationExpiresAt: { type: Date, index: true },
  paymentReconciliationStatus: { type: String, enum: ["not_required", "required", "resolved"], default: "not_required", index: true },
  paymentReconciliationReason: String,
  paymentReconciledAt: Date,
  paymentReconciledBy: { type: Schema.Types.ObjectId, ref: "User" },
  // Version marker distinguishes new idempotent releases from legacy in-progress releases.
  inventoryReleaseVersion: Number,
  // Standalone MongoDB compensation state. 'releasing' is deliberately visible for recovery checks.
  inventoryStatus: { type: String, enum: ["not_reserved", "reserving", "reserved", "committed", "releasing", "released"], default: "not_reserved", index: true },
  razorpayOrderId: String,
  razorpayPaymentId: String,
  trackingNumber: String,
  shipment: {
    courierName: { type: String, trim: true, maxlength: 100 },
    trackingUrl: { type: String, trim: true, maxlength: 1000 },
    shippedAt: Date,
    deliveredAt: Date,
    updatedAt: Date,
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  statusHistory: [{
    status: { type: String, enum: ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"], required: true },
    note: { type: String, trim: true, maxlength: 300 },
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: Schema.Types.ObjectId, ref: "User" },
  }],
  paidAt: Date,
  // Cash collection is recorded separately from order fulfilment. Only admins
  // can populate this through the delivered-only COD collection endpoint.
  codCollection: {
    collectedAt: Date,
    collectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    amount: { type: Number, min: 0 },
  },
  // A refund is recorded only after the administrator has actually processed it
  // outside this application (bank/UPI/Razorpay dashboard).
  // Partial return refunds are ledgered separately from the legacy full-order cancellation refund.
  returnRefunds: [{
    returnRequestId: { type: Schema.Types.ObjectId, ref: "ReturnRequest", required: true },
    reference: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0 },
    shippingRefund: { type: Number, default: 0, min: 0 },
    processedAt: { type: Date, required: true },
    processedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  }],
  totalRefunded: { type: Number, default: 0, min: 0 },
  refund: {
    reference: { type: String, trim: true, maxlength: 120 },
    amount: { type: Number, min: 0 },
    processedAt: Date,
    processedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: { type: String, trim: true, maxlength: 300 },
  },
  cancellationReason: { type: String, trim: true, maxlength: 300 },
  cancelledAt: Date,
  cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
  // Versioned saga marker for idempotent stock restoration after cancellation/refund.
  cancellationInventoryReleaseVersion: Number,
}, { timestamps: true });

export const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
