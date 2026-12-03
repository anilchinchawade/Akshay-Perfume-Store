import { Router } from "express";
import mongoose from "mongoose";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { User } from "../models/User.js";
import { Product } from "../models/Product.js";
import { Collection } from "../models/Collection.js";
import { Review } from "../models/Review.js";
import { ReviewReport } from "../models/ReviewReport.js";
import { Notification } from "../models/Notification.js";
import { Order } from "../models/Order.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { createCustomerOrderNotification, createCustomerReturnNotification, createCustomerReturnSettlementNotification } from "../utils/customerNotifications.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { releaseOrderInventory } from "../utils/inventory.js";
import { InventoryMovement } from "../models/InventoryMovement.js";
import { PaymentSettings } from "../models/PaymentSettings.js";
import { ManualPaymentSubmission } from "../models/ManualPaymentSubmission.js";
import { ReturnRequest } from "../models/ReturnRequest.js";
import { cancelUnpaidOrder, refundAndCancelOrder } from "../utils/orderCancellation.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

/** Delete a review image from Cloudinary using its signed destroy API. */
async function deleteReviewPhotoFromCloudinary(photoUrl: string): Promise<boolean> {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new Error("Cloudinary is not configured on the server.");
  }
  const parsed = new URL(photoUrl);
  if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") {
    throw new Error("The review photo URL is not a valid Cloudinary URL.");
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  const uploadIndex = segments.indexOf("upload");
  if (uploadIndex < 0 || segments[0] !== CLOUDINARY_CLOUD_NAME) {
    throw new Error("The review photo does not belong to the configured Cloudinary account.");
  }
  let assetSegments = segments.slice(uploadIndex + 1);
  if (assetSegments[0]?.match(/^v\d+$/)) assetSegments = assetSegments.slice(1);
  const publicId = decodeURIComponent(assetSegments.join("/")).replace(/\.[a-z0-9]+$/i, "");
  if (!publicId.startsWith("scentnsillage/review-photos/") || publicId.includes("..")) {
    throw new Error("The photo is outside the permitted review-photo folder.");
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHash("sha1")
    .update(`public_id=${publicId}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`)
    .digest("hex");
  const body = new URLSearchParams({
    public_id: publicId, timestamp: String(timestamp), api_key: CLOUDINARY_API_KEY, signature,
  });
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/destroy`,
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
  );
  if (!response.ok) throw new Error(`Cloudinary deletion request failed (${response.status}).`);
  const result = await response.json() as { result?: string };
  if (result.result === "ok" || result.result === "not found") return true;
  throw new Error("Cloudinary did not confirm deletion of the review photo.");
}

const stringArray = z.array(z.string().trim().min(1)).default([]);
const productInput = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(160),
  brand: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().min(10).max(5000),
  shortDescription: z.string().trim().min(5).max(240),
  gender: z.enum(["men", "women", "unisex"]),
  concentration: z.enum(["EDT", "EDP", "Parfum", "Cologne"]),
  scentFamily: stringArray,
  notes: z.object({ top: stringArray, middle: stringArray, base: stringArray }),
  season: stringArray,
  occasion: stringArray,
  longevity: z.string().trim().default("Moderate"),
  sillage: z.string().trim().default("Moderate"),
  variants: z.array(z.object({
    id: z.string().trim().min(1),
    size: z.number().positive(),
    unit: z.literal("ml").default("ml"),
    price: z.number().nonnegative(),
    compareAtPrice: z.number().nonnegative().optional(),
    salePrice: z.number().nonnegative().optional(),
    saleStartsAt: z.coerce.date().optional(),
    saleEndsAt: z.coerce.date().optional(),
    stock: z.number().int().nonnegative(),
    sku: z.string().trim().min(1)
  })).min(1),
  images: z.array(z.object({ url: z.string().url(), alt: z.string().trim().default("") })).default([]),
  isNew: z.boolean().default(false),
  isBestseller: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  isDiscoverySet: z.boolean().default(false),
  authenticityGuaranteed: z.boolean().default(true),
  batchInformation: z.string().default(""),
  isActive: z.boolean().default(true)
});

const slugify = (value: string) =>
  value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

adminRouter.get("/dashboard", asyncHandler(async (_req, res) => {
  const [products, orders, customers, revenue, pendingReviews, recentOrders] = await Promise.all([
    Product.countDocuments({ isActive: true }), Order.countDocuments(),
    User.countDocuments({ role: "customer", isActive: true }),
    Order.aggregate([{ $match: { paymentStatus: "paid" } }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Review.countDocuments({ status: "pending" }),
    Order.find().sort({ createdAt: -1 }).limit(5).select("orderNumber total status paymentStatus createdAt").lean()
  ]);
  res.json({ success: true, data: { products, orders, customers, revenue: revenue[0]?.total ?? 0, pendingReviews, recentOrders } });
}));

adminRouter.get("/products", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const search = String(req.query.search || "").trim();
  const filter: Record<string, unknown> = {};
  if (req.query.status === "active") filter.isActive = true;
  if (req.query.status === "inactive") filter.isActive = false;
  if (search) filter.$or = [{ name: { $regex: search, $options: "i" } }, { brand: { $regex: search, $options: "i" } }, { id: { $regex: search, $options: "i" } }];
  const [products, total] = await Promise.all([Product.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Product.countDocuments(filter)]);
  res.json({ success: true, data: { products, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}));

adminRouter.post("/products", asyncHandler(async (req, res) => {
  const input = productInput.parse(req.body);
  const slug = slugify(input.slug || input.name);
  const id = input.id?.trim() || `sns-${slug}`;
  const product = await Product.create({ ...input, id, slug });
  res.status(201).json({ success: true, data: { product } });
}));

adminRouter.patch("/products/:id", asyncHandler(async (req, res) => {
  const input = productInput.partial().parse(req.body);
  const update = { ...input, ...(input.slug ? { slug: slugify(input.slug) } : {}) };
  const product = await Product.findOneAndUpdate({ id: req.params.id }, { $set: update }, { new: true, runValidators: true });
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });
  res.json({ success: true, data: { product } });
}));

// Return short-lived Cloudinary upload signature. The browser uploads directly to Cloudinary;
// the API secret is never sent to the frontend.
adminRouter.post("/uploads/signature", asyncHandler(async (req, res) => {
  const purpose = z.enum(["product", "payment-qr", "payment-proof"]).default("product").parse(req.body?.purpose);
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    return res.status(503).json({ success: false, message: "Cloudinary is not configured on the server." });
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = purpose === "payment-qr" ? "scentnsillage/payment-qr" : purpose === "payment-proof" ? "scentnsillage/payment-proofs" : "scentnsillage/products";
  const signature = createHash("sha1")
    .update(`folder=${folder}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`)
    .digest("hex");
  res.json({ success: true, data: { cloudName: CLOUDINARY_CLOUD_NAME, apiKey: CLOUDINARY_API_KEY, timestamp, folder, signature } });
}));


// Payment settings are persisted in MongoDB and editable only by administrators.
adminRouter.get("/payment-settings", asyncHandler(async (_req, res) => {
  const settings = await PaymentSettings.findOneAndUpdate({ key: "primary" }, { $setOnInsert: { key: "primary" } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
  res.json({ success: true, data: { settings } });
}));

adminRouter.patch("/payment-settings", asyncHandler(async (req, res) => {
  const input = z.object({
    upiEnabled: z.boolean().optional(),
    upiQrImageUrl: z.string().url().or(z.literal("")).optional(),
    upiId: z.string().trim().max(120).optional(),
    businessName: z.string().trim().min(2).max(120).optional(),
    upiInstructions: z.string().trim().max(1000).optional(),
    codEnabled: z.boolean().optional(),
    codMaxOrderAmount: z.number().min(1).max(100000).optional(),
    reservationMinutes: z.number().int().min(5).max(180).optional(),
  }).refine(value => Object.keys(value).length > 0, "Provide at least one setting to update.").parse(req.body);
  const current = await PaymentSettings.findOneAndUpdate({ key: "primary" }, { $setOnInsert: { key: "primary" } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  Object.assign(current, input);
  if (current.upiEnabled && !current.upiQrImageUrl) return res.status(400).json({ success: false, message: "Upload a UPI QR image before enabling UPI payments." });
  await current.save();
  res.json({ success: true, data: { settings: current } });
}));

adminRouter.get("/upi-submissions", asyncHandler(async (req, res) => {
  const status = z.enum(["pending", "approved", "rejected"]).optional().parse(req.query.status);
  const filter = status ? { status } : {};
  const submissions = await ManualPaymentSubmission.find(filter)
    .populate("userId", "fullName email phone")
    .populate("orderId", "total paymentStatus status reservationExpiresAt inventoryStatus paymentReconciliationStatus paymentReconciliationReason items")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ success: true, data: { submissions } });
}));

adminRouter.patch("/upi-submissions/:id/review", asyncHandler(async (req, res) => {
  const input = z.object({
    decision: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const submission = await ManualPaymentSubmission.findById(req.params.id);
  if (!submission) return res.status(404).json({ success: false, message: "UPI submission not found." });
  const order = await Order.findById(submission.orderId);
  if (!order) return res.status(404).json({ success: false, message: "Related order not found." });

  // Idempotent recovery: the order update may have succeeded immediately before a
  // process restart prevented the separate submission document from being saved.
  if (input.decision === "approve" && order.paymentStatus === "paid") {
    if (submission.status === "pending") {
      submission.status = "approved";
      submission.reviewedBy = req.auth!.userId as any;
      submission.reviewedAt = new Date();
      await submission.save();
    }
    return res.json({ success: true, data: { submission, recovered: true } });
  }
  if (submission.status !== "pending") return res.status(409).json({ success: false, message: "This UPI submission has already been reviewed." });

  if (input.decision === "approve") {
    if (order.paymentStatus !== "pending") return res.status(409).json({ success: false, message: "Only pending payments can be approved." });
    if (order.paymentMethod !== "upi_manual") return res.status(409).json({ success: false, message: "This is not a manual UPI order." });
    if (order.inventoryStatus !== "reserved" || order.status === "cancelled") {
      return res.status(409).json({ success: false, message: "Stock is no longer reserved. This payment requires a separate stock/refund reconciliation." });
    }
    const now = new Date();
    // This action is an explicit admin attestation that actual funds were received.
    // Expired UPI stock is intentionally held until this review, so approval can
    // commit the already-reserved stock without risking overselling.
    const updatedOrder = await Order.findOneAndUpdate(
      { _id: order._id, paymentMethod: "upi_manual", paymentStatus: "pending", inventoryStatus: "reserved", status: { $ne: "cancelled" } },
      { $set: {
        paymentStatus: "paid", status: "confirmed", inventoryStatus: "committed", paidAt: now,
        paymentReconciliationStatus: "resolved", paymentReconciledAt: now, paymentReconciledBy: req.auth!.userId,
        "paymentDetails.verificationStatus": "approved", "paymentDetails.reviewedBy": req.auth!.userId,
        "paymentDetails.reviewedAt": now,
      }, $push: { statusHistory: { status: "confirmed", note: "UPI payment verified by the store", changedAt: now, changedBy: req.auth!.userId } } },
      { new: true },
    );
    if (!updatedOrder) return res.status(409).json({ success: false, message: "Order payment or inventory state changed. Refresh and review again." });
    await createCustomerOrderNotification({ userId: updatedOrder.userId, orderId: updatedOrder._id, orderNumber: updatedOrder.orderNumber, type: "order_confirmed" });
    submission.status = "approved";
  } else {
    if (order.paymentStatus === "paid") return res.status(409).json({ success: false, message: "This order is already paid. Do not reject it; use the refund workflow if required." });
    // A rejection is also the admin's decision that no matching credit was received.
    // Release the held reservation idempotently so stock becomes available again.
    if (["reserved", "releasing"].includes(order.inventoryStatus)) {
      await releaseOrderInventory(order._id);
    } else if (!["released", "not_reserved"].includes(order.inventoryStatus)) {
      return res.status(409).json({ success: false, message: "Inventory is committed or in an unsupported state. Do not reject automatically; reconcile stock and payment manually." });
    }
    const rejectionReason = input.rejectionReason || "Payment could not be verified; no matching credit was found.";
    await Order.updateOne(
      { _id: order._id, paymentStatus: "pending", inventoryStatus: { $in: ["released", "not_reserved"] } },
      { $set: {
        status: "cancelled", paymentReconciliationStatus: "resolved", paymentReconciliationReason: rejectionReason,
        paymentReconciledAt: new Date(), paymentReconciledBy: req.auth!.userId,
        "paymentDetails.verificationStatus": "rejected", "paymentDetails.rejectionReason": rejectionReason,
        "paymentDetails.reviewedBy": req.auth!.userId, "paymentDetails.reviewedAt": new Date(),
      }, $push: { statusHistory: { status: "cancelled", note: "UPI payment was not verified; order cancelled", changedAt: new Date(), changedBy: req.auth!.userId } } },
    );
    submission.status = "rejected";
    submission.rejectionReason = rejectionReason;
  }
  submission.reviewedBy = req.auth!.userId as any;
  submission.reviewedAt = new Date();
  await submission.save();
  res.json({ success: true, data: { submission } });
}));

// Soft-delete keeps historical order references intact.
adminRouter.delete("/products/:id", asyncHandler(async (req, res) => {
  const product = await Product.findOneAndUpdate({ id: req.params.id }, { isActive: false }, { new: true });
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });
  res.json({ success: true, data: { product } });
}));

// Customer return/exchange requests. All routes are protected by the
// adminRouter-level requireAuth + requireAdmin middleware above.
adminRouter.get("/returns", asyncHandler(async (req, res) => {
  const status = z.enum(["submitted", "under_review", "approved", "rejected", "return_shipped", "received", "exchange_shipped", "completed"]).optional().parse(req.query.status);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filter = status ? { status } : { status: { $in: ["submitted", "under_review"] } };
  const [requests, total] = await Promise.all([
    ReturnRequest.find(filter)
      .populate("userId", "fullName email phone")
      .populate("orderId", "orderNumber status paymentMethod paymentStatus total shippingAddress shipment")
      .sort({ requestedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ReturnRequest.countDocuments(filter),
  ]);
  res.json({ success: true, data: { requests, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}));

adminRouter.get("/returns/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const returnRequest = await ReturnRequest.findById(req.params.id)
    .populate("userId", "fullName email phone")
    .populate("orderId", "orderNumber status paymentMethod paymentStatus total shippingAddress shipment items")
    .populate("reviewHistory.changedBy", "fullName email")
    .lean();
  if (!returnRequest) return res.status(404).json({ success: false, message: "Return request not found." });
  res.json({ success: true, data: { returnRequest } });
}));

adminRouter.patch("/returns/:id/review", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const input = z.object({
    decision: z.enum(["under_review", "approve", "reject"]),
    adminNote: z.string().trim().max(1000).optional().default(""),
  }).superRefine((value, ctx) => {
    if (value.decision !== "under_review" && value.adminNote.length < 5) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["adminNote"], message: "Enter at least 5 characters describing the product-condition inspection and decision." });
    }
  }).parse(req.body);

  const current = await ReturnRequest.findById(req.params.id);
  if (!current) return res.status(404).json({ success: false, message: "Return request not found." });
  const nextStatus = input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "under_review";
  if (current.status === nextStatus) {
    return res.json({ success: true, data: { returnRequest: current, recovered: true } });
  }
  const allowed = input.decision === "under_review"
    ? ["submitted"]
    : ["submitted", "under_review"];
  if (!allowed.includes(current.status)) {
    return res.status(409).json({ success: false, message: `This request is already ${current.status} and cannot be reviewed again.` });
  }

  const now = new Date();
  const setFields: Record<string, unknown> = { status: nextStatus, adminNote: input.adminNote };
  if (nextStatus === "approved" || nextStatus === "rejected") {
    setFields.reviewedBy = req.auth!.userId;
    setFields.reviewedAt = now;
  }
  const updated = await ReturnRequest.findOneAndUpdate(
    { _id: current._id, status: { $in: allowed } },
    {
      $set: setFields,
      $push: { reviewHistory: { status: nextStatus, note: input.adminNote, changedBy: req.auth!.userId, changedAt: now } },
    },
    { new: true, runValidators: true },
  );
  if (!updated) return res.status(409).json({ success: false, message: "Another administrator updated this request. Refresh and review its latest status." });

  const event = nextStatus === "under_review" ? "under_review" : nextStatus === "approved" ? "approved" : "rejected";
  await createCustomerReturnNotification({
    userId: updated.userId,
    orderId: updated.orderId,
    orderNumber: updated.orderNumber,
    returnRequestId: updated._id,
    event,
    note: input.adminNote,
  });
  res.json({ success: true, data: { returnRequest: updated } });
}));


// Record physical receipt after the return parcel has arrived. Settlement is only
// allowed after this explicit checkpoint and an administrator's inspection.
adminRouter.patch("/returns/:id/receive", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const note = z.string().trim().min(5).max(1000).parse(req.body?.inspectionNote);
  const now = new Date();
  const updated = await ReturnRequest.findOneAndUpdate(
    { _id: req.params.id, requestType: { $in: ["return", "exchange"] }, status: { $in: ["approved", "return_shipped"] }, "settlement.state": { $exists: false } },
    { $set: { status: "received", adminNote: note }, $push: { processingHistory: { action: "received", note, changedBy: req.auth!.userId, changedAt: now } } },
    { new: true, runValidators: true },
  );
  if (!updated) return res.status(409).json({ success: false, message: "Only an approved request awaiting physical receipt can be marked received. Refresh the request." });
  await createCustomerOrderNotification({
    userId: updated.userId, orderId: updated.orderId, orderNumber: updated.orderNumber,
    type: "return_request_received",
  });
  res.json({ success: true, data: { returnRequest: updated } });
}));

const acceptedItemsSchema = z.array(z.object({
  orderItemIndex: z.number().int().min(0),
  acceptedQuantity: z.number().int().min(0),
  restockQuantity: z.number().int().min(0),
})).min(1);

async function restoreAcceptedReturnStock(returnRequest: any, acceptedItems: Array<{ orderItemIndex: number; acceptedQuantity: number; restockQuantity: number }>, attemptId: string) {
  for (const [index, accepted] of acceptedItems.entries()) {
    if (accepted.restockQuantity <= 0) continue;
    const source = returnRequest.items.find((item: any) => item.orderItemIndex === accepted.orderItemIndex);
    if (!source) throw new Error("Return item does not match the original order.");
    const operationKey = `return-restock:${String(returnRequest._id)}:${attemptId}:${index}`;
    const result = await Product.updateOne(
      { _id: source.productId, inventoryOperationKeys: { $ne: operationKey }, variants: { $elemMatch: { id: source.variantId } } },
      { $inc: { "variants.$.stock": accepted.restockQuantity }, $addToSet: { inventoryOperationKeys: operationKey } },
    );
    if (result.modifiedCount !== 1) {
      const product: any = await Product.findById(source.productId).select("inventoryOperationKeys variants.id").lean();
      if (!product?.inventoryOperationKeys?.includes(operationKey) || !product?.variants?.some((variant: any) => variant.id === source.variantId)) {
        throw new Error(`Could not safely restore returned stock for ${source.productName}. Settlement remains recoverable; retry after checking inventory.`);
      }
    }
  }
}

// Record a refund that has already been sent through the bank/UPI/payment provider.
// Partial returns are supported; order paymentStatus becomes 'refunded' only when
// cumulative refunds reach the originally paid order total.
adminRouter.patch("/returns/:id/refund", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const input = z.object({
    confirmRefundProcessed: z.literal(true),
    refundReference: z.string().trim().min(3).max(120),
    acceptedItems: acceptedItemsSchema,
    adminNote: z.string().trim().min(5).max(1000),
  }).parse(req.body);
  const current: any = await ReturnRequest.findById(req.params.id);
  if (!current) return res.status(404).json({ success: false, message: "Return request not found." });
  if (current.requestType !== "return") return res.status(409).json({ success: false, message: "This request is an exchange. Use exchange dispatch processing." });
  if (current.status === "completed" && current.settlement?.outcome === "refund") return res.json({ success: true, data: { returnRequest: current, recovered: true } });
  if (current.status !== "received") return res.status(409).json({ success: false, message: "Mark the returned parcel received and inspected before recording a refund." });
  const order: any = await Order.findById(current.orderId);
  if (!order) return res.status(404).json({ success: false, message: "Original order not found." });
  const resumingRefund = current.settlement?.state === "processing" && current.settlement?.outcome === "refund" && current.settlement?.refundReference === input.refundReference;
  if ((!resumingRefund && order.paymentStatus !== "paid") || (order.paymentMethod === "cod" && !order.codCollection?.collectedAt)) {
    return res.status(409).json({ success: false, message: "A refund can be recorded only after payment has actually been collected. For COD, first record COD collection." });
  }

  const acceptedByIndex = new Map<number, { acceptedQuantity: number; restockQuantity: number }>();
  for (const item of input.acceptedItems) {
    if (acceptedByIndex.has(item.orderItemIndex)) return res.status(400).json({ success: false, message: "Duplicate order item index in acceptedItems." });
    const requested = current.items.find((line: any) => line.orderItemIndex === item.orderItemIndex);
    if (!requested || item.acceptedQuantity > requested.quantity || item.restockQuantity > item.acceptedQuantity) {
      return res.status(400).json({ success: false, message: "Accepted/restock quantities must not exceed the quantities requested and accepted." });
    }
    acceptedByIndex.set(item.orderItemIndex, item);
  }
  const accepted = current.items.reduce((sum: number, line: any) => sum + Number(acceptedByIndex.get(line.orderItemIndex)?.acceptedQuantity || 0) * Number(line.unitPrice), 0);
  if (accepted <= 0) return res.status(400).json({ success: false, message: "At least one returned unit must be accepted for refund." });
  // Shipping is refunded for damaged/defective or wrong-item cases. Change-of-mind
  // and other discretionary returns refund accepted product value only.
  const shippingRefund = ["damaged_defective", "wrong_item"].includes(current.reason) ? Number(order.shippingFee || 0) : 0;
  let refundAmount = Number((accepted + shippingRefund).toFixed(2));
  let effectiveShippingRefund = shippingRefund;
  const alreadyRefunded = Number(order.totalRefunded || 0);
  const ledgerAlreadyExists = (order.returnRefunds || []).some((entry: any) => String(entry.returnRequestId) === String(current._id));
  if (!resumingRefund && !ledgerAlreadyExists && alreadyRefunded + refundAmount > Number(order.total) + 0.01) return res.status(409).json({ success: false, message: "Calculated refund exceeds the remaining amount paid for this order." });

  let attemptId = current.settlement?.attemptId as string | undefined;
  if (current.settlement?.state === "processing" && current.settlement?.outcome === "refund") {
    if (current.settlement.refundReference !== input.refundReference) return res.status(409).json({ success: false, message: "A refund settlement is already processing with another reference. Resume it using the original reference." });
    attemptId = current.settlement.attemptId;
    refundAmount = Number(current.settlement.refundAmount);
    effectiveShippingRefund = Number(current.settlement.shippingRefund || 0);
  } else if (current.settlement?.state) {
    return res.status(409).json({ success: false, message: "A different settlement has already been started for this request." });
  } else {
    attemptId = randomUUID();
    const claimed = await ReturnRequest.updateOne(
      { _id: current._id, status: "received", "settlement.state": { $exists: false } },
      { $set: { settlement: { outcome: "refund", state: "processing", attemptId, processedBy: req.auth!.userId, refundReference: input.refundReference, refundAmount, shippingRefund, acceptedItems: input.acceptedItems, note: input.adminNote } } },
    );
    if (claimed.modifiedCount !== 1) return res.status(409).json({ success: false, message: "Another administrator started settlement. Refresh the request." });
  }
  const saved: any = await ReturnRequest.findById(current._id);
  await restoreAcceptedReturnStock(saved, saved.settlement.acceptedItems, attemptId!);
  const now = new Date();
  if (!ledgerAlreadyExists) {
    const newTotal = alreadyRefunded + refundAmount;
    const updatedOrder = await Order.updateOne(
      { _id: order._id, "returnRefunds.returnRequestId": { $ne: current._id } },
      { $push: { returnRefunds: { returnRequestId: current._id, reference: input.refundReference, amount: refundAmount, shippingRefund: effectiveShippingRefund, processedAt: now, processedBy: req.auth!.userId } }, $inc: { totalRefunded: refundAmount }, ...(newTotal >= Number(order.total) - 0.01 ? { $set: { paymentStatus: "refunded" } } : {}) },
    );
    if (updatedOrder.modifiedCount !== 1) {
      const latest: any = await Order.findById(order._id).select("returnRefunds").lean();
      if (!latest?.returnRefunds?.some((entry: any) => String(entry.returnRequestId) === String(current._id))) throw new Error("Refund ledger could not be committed. Verify the external refund before retrying.");
    }
  }
  const completed = await ReturnRequest.findOneAndUpdate(
    { _id: current._id, "settlement.attemptId": attemptId, "settlement.state": "processing" },
    { $set: { status: "completed", "settlement.state": "completed", "settlement.processedAt": now, "settlement.processedBy": req.auth!.userId, adminNote: input.adminNote }, $push: { processingHistory: { action: "refund_processed", note: input.adminNote, changedBy: req.auth!.userId, changedAt: now } } },
    { new: true },
  );
  if (!completed) throw new Error("Refund was recorded but return-request finalization needs reconciliation. Refresh and retry with the same refund reference.");
  await createCustomerReturnSettlementNotification({ userId: current.userId, orderId: current.orderId, orderNumber: current.orderNumber, returnRequestId: current._id, event: "refunded", amount: refundAmount, reference: input.refundReference });
  res.json({ success: true, data: { returnRequest: completed, refundAmount, shippingRefund: effectiveShippingRefund } });
}));

// Exchange replacement is an equal-value, like-for-like financial settlement:
// replacement stock is deducted, accepted returned stock is restocked only in
// the quantity explicitly marked sellable, and no second payment is collected.
adminRouter.patch("/returns/:id/exchange-dispatch", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const input = z.object({
    acceptedItems: acceptedItemsSchema,
    replacementItems: z.array(z.object({ productId: z.string().trim().min(1).max(120), variantId: z.string().trim().min(1), quantity: z.number().int().min(1) })).min(1),
    courierName: z.string().trim().min(2).max(100),
    trackingNumber: z.string().trim().min(3).max(120),
    trackingUrl: z.string().url().optional().or(z.literal("")),
    adminNote: z.string().trim().min(5).max(1000),
  }).parse(req.body);
  const current: any = await ReturnRequest.findById(req.params.id);
  if (!current) return res.status(404).json({ success: false, message: "Return request not found." });
  if (current.requestType !== "exchange") return res.status(409).json({ success: false, message: "This request is not an exchange." });
  if (current.status === "exchange_shipped" || current.status === "completed") return res.json({ success: true, data: { returnRequest: current, recovered: true } });
  if (current.status !== "received") return res.status(409).json({ success: false, message: "Mark the returned parcel received and inspected before dispatching an exchange." });
  const originalOrder: any = await Order.findById(current.orderId).select("paymentStatus paymentMethod codCollection").lean();
  if (!originalOrder || originalOrder.paymentStatus !== "paid" || (originalOrder.paymentMethod === "cod" && !originalOrder.codCollection?.collectedAt)) return res.status(409).json({ success: false, message: "An exchange can be dispatched only after the original order payment has been collected. Record COD collection first when applicable." });
  const exchangeIndices = new Set<number>();
  for (const accepted of input.acceptedItems) {
    if (exchangeIndices.has(accepted.orderItemIndex)) return res.status(400).json({ success: false, message: "Duplicate order item index in acceptedItems." });
    exchangeIndices.add(accepted.orderItemIndex);
    const requested = current.items.find((line: any) => line.orderItemIndex === accepted.orderItemIndex);
    if (!requested || accepted.acceptedQuantity > requested.quantity || accepted.restockQuantity > accepted.acceptedQuantity) return res.status(400).json({ success: false, message: "Accepted/restock quantities are invalid." });
  }
  const acceptedValue = current.items.reduce((sum: number, line: any) => {
    const accepted = input.acceptedItems.find(item => item.orderItemIndex === line.orderItemIndex);
    return sum + Number(accepted?.acceptedQuantity || 0) * Number(line.unitPrice);
  }, 0);
  if (acceptedValue <= 0) return res.status(400).json({ success: false, message: "At least one returned unit must be accepted for exchange." });
  const replacementLines: any[] = [];
  let replacementValue = 0;
  for (const line of input.replacementItems) {
    const product: any = await Product.findOne({ id: line.productId }).select("id name variants").lean();
    const variant = product?.variants?.find((entry: any) => entry.id === line.variantId);
    if (!product || !variant) return res.status(400).json({ success: false, message: "A replacement product or variant could not be found." });
    const now = new Date();
    const starts = variant.saleStartsAt ? new Date(variant.saleStartsAt) : null;
    const ends = variant.saleEndsAt ? new Date(variant.saleEndsAt) : null;
    const onSale = variant.salePrice != null && (!starts || starts <= now) && (!ends || ends >= now) && Number(variant.salePrice) < Number(variant.price);
    const unitPrice = onSale ? Number(variant.salePrice) : Number(variant.price);
    replacementValue += unitPrice * line.quantity;
    replacementLines.push({ productId: product._id, variantId: variant.id, productName: product.name, size: `${variant.size} ${variant.unit || "ml"}`, quantity: line.quantity, unitPrice });
  }
  if (Math.abs(replacementValue - acceptedValue) > 0.01) return res.status(409).json({ success: false, message: `Replacement value ₹${replacementValue.toFixed(2)} must equal accepted exchange value ₹${acceptedValue.toFixed(2)}. Price differences require separate customer settlement and are not supported in this phase.` });

  let attemptId = current.settlement?.attemptId as string | undefined;
  if (current.settlement?.state === "processing" && current.settlement?.outcome === "exchange") {
    attemptId = current.settlement.attemptId;
  } else if (current.settlement?.state) {
    return res.status(409).json({ success: false, message: "A different settlement has already been started for this request." });
  } else {
    attemptId = randomUUID();
    const claimed = await ReturnRequest.updateOne(
      { _id: current._id, status: "received", "settlement.state": { $exists: false } },
      { $set: { settlement: { outcome: "exchange", state: "processing", attemptId, processedBy: req.auth!.userId, acceptedItems: input.acceptedItems, replacementItems: replacementLines, courierName: input.courierName, trackingNumber: input.trackingNumber, trackingUrl: input.trackingUrl, note: input.adminNote } } },
    );
    if (claimed.modifiedCount !== 1) return res.status(409).json({ success: false, message: "Another administrator started settlement. Refresh the request." });
  }
  const saved: any = await ReturnRequest.findById(current._id);
  // Reserve outgoing replacement stock with per-product idempotency keys. A failed
  // line leaves the settlement in processing so it can be safely resumed after stock reconciliation.
  for (const [index, line] of saved.settlement.replacementItems.entries()) {
    const operationKey = `exchange-out:${String(current._id)}:${attemptId}:${index}`;
    const result = await Product.updateOne(
      { _id: line.productId, inventoryOperationKeys: { $ne: operationKey }, variants: { $elemMatch: { id: line.variantId, stock: { $gte: line.quantity } } } },
      { $inc: { "variants.$.stock": -line.quantity }, $addToSet: { inventoryOperationKeys: operationKey } },
    );
    if (result.modifiedCount !== 1) {
      const product: any = await Product.findById(line.productId).select("inventoryOperationKeys variants.id variants.stock").lean();
      const alreadyApplied = product?.inventoryOperationKeys?.includes(operationKey);
      if (!alreadyApplied) throw new Error(`Insufficient replacement stock for ${line.productName} (${line.variantId}). The exchange remains processing; replenish or reconcile stock before retrying.`);
    }
  }
  await restoreAcceptedReturnStock(saved, saved.settlement.acceptedItems, attemptId!);
  const now = new Date();
  const updated = await ReturnRequest.findOneAndUpdate(
    { _id: current._id, "settlement.attemptId": attemptId, "settlement.state": "processing" },
    { $set: { status: "exchange_shipped", "settlement.state": "completed", "settlement.processedAt": now, "settlement.processedBy": req.auth!.userId, "settlement.shippedAt": now, adminNote: input.adminNote }, $push: { processingHistory: { action: "exchange_dispatched", note: input.adminNote, changedBy: req.auth!.userId, changedAt: now } } },
    { new: true },
  );
  if (!updated) throw new Error("Replacement stock was reserved but exchange finalization needs reconciliation.");
  await createCustomerReturnSettlementNotification({ userId: current.userId, orderId: current.orderId, orderNumber: current.orderNumber, returnRequestId: current._id, event: "exchange_shipped", trackingNumber: input.trackingNumber });
  res.json({ success: true, data: { returnRequest: updated } });
}));

adminRouter.patch("/returns/:id/exchange-delivered", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Return request not found." });
  const note = z.string().trim().min(5).max(1000).parse(req.body?.deliveryNote);
  const now = new Date();
  const updated = await ReturnRequest.findOneAndUpdate(
    { _id: req.params.id, requestType: "exchange", status: "exchange_shipped", "settlement.outcome": "exchange", "settlement.state": "completed", "settlement.deliveredAt": { $exists: false } },
    { $set: { status: "completed", "settlement.deliveredAt": now, adminNote: note }, $push: { processingHistory: { action: "exchange_delivered", note, changedBy: req.auth!.userId, changedAt: now } } },
    { new: true },
  );
  if (!updated) return res.status(409).json({ success: false, message: "Only a dispatched exchange awaiting delivery can be marked delivered." });
  await createCustomerReturnSettlementNotification({ userId: updated.userId, orderId: updated.orderId, orderNumber: updated.orderNumber, returnRequestId: updated._id, event: "exchange_delivered" });
  res.json({ success: true, data: { returnRequest: updated } });
}));

adminRouter.get("/orders", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const [orders, total] = await Promise.all([
    Order.find().populate("userId", "fullName email").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments()
  ]);
  res.json({ success: true, data: { orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}));

adminRouter.patch("/orders/:id/status", asyncHandler(async (req, res) => {
  const input = z.object({
    status: z.enum(["confirmed", "processing", "shipped", "delivered", "cancelled"]),
    cancellationReason: z.string().trim().max(300).optional(),
    trackingNumber: z.string().trim().max(100).optional(),
    courierName: z.string().trim().max(100).optional(),
    trackingUrl: z.string().trim().max(1000).url().refine(value => /^https?:\/\//i.test(value), "Tracking URL must use HTTP or HTTPS.").optional().or(z.literal("")),
  }).parse(req.body);
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });

  if (input.status === "shipped") {
    if (!["confirmed", "processing", "shipped"].includes(order.status)) {
      return res.status(409).json({ success: false, message: "Only confirmed, processing, or already shipped orders can have shipment details saved." });
    }
    if (order.paymentMethod === "upi_manual" && order.paymentStatus !== "paid") {
      return res.status(409).json({ success: false, message: "UPI payment must be verified before dispatch." });
    }
    if (!input.courierName || !input.trackingNumber) {
      return res.status(400).json({ success: false, message: "Courier name and tracking/AWB number are required before dispatch." });
    }
    if (!["reserved", "committed"].includes(order.inventoryStatus)) {
      return res.status(409).json({ success: false, message: "Inventory is not in a dispatchable state. Reconcile inventory before dispatch." });
    }
  }
  if (input.status === "delivered" && order.status !== "shipped") {
    return res.status(409).json({ success: false, message: "Only shipped orders can be marked Delivered." });
  }
  if (input.status === "cancelled") {
    if (order.paymentStatus === "paid") return res.status(409).json({ success: false, message: "This order is paid. Process the full refund externally, then use the Refund & Cancel action with its refund reference." });
    const result = await cancelUnpaidOrder(String(order._id), { userId: req.auth!.userId, isAdmin: true }, input.cancellationReason || "Cancelled by store administrator");
    if (result.kind === "not_found") return res.status(404).json({ success: false, message: "Order not found." });
    if (result.kind === "conflict") return res.status(409).json({ success: false, message: result.message });
    return res.json({ success: true, data: { order: result.order, recovered: result.recovered } });
  }
  // COD stock is deducted at order placement. Commit it atomically with the
  // shipped transition so cancellation and dispatch cannot win concurrently.
  const previousStatus = order.status;
  const expectedInventoryStatus = order.inventoryStatus;
  const now = new Date();
  const note = input.status === "shipped"
    ? `${order.status === "shipped" ? "Shipment details updated" : "Dispatched"} via ${input.courierName}; tracking ${input.trackingNumber}`
    : input.status === "delivered" ? "Order marked as delivered" : `Order status updated to ${input.status}`;
  const setFields: Record<string, unknown> = { status: input.status };
  if (input.status === "shipped" && order.paymentMethod === "cod" && order.inventoryStatus === "reserved") {
    setFields.inventoryStatus = "committed";
  }
  if (input.trackingNumber !== undefined) setFields.trackingNumber = input.trackingNumber;
  if (input.status === "shipped") {
    setFields.shipment = {
      ...((order.shipment as any) || {}),
      courierName: input.courierName,
      trackingUrl: input.trackingUrl || undefined,
      shippedAt: order.shipment?.shippedAt ?? now,
      updatedAt: now,
      updatedBy: req.auth!.userId,
    };
  }
  if (input.status === "delivered") {
    setFields.shipment = {
      ...((order.shipment as any) || {}),
      deliveredAt: now,
      updatedAt: now,
      updatedBy: req.auth!.userId,
    };
  }
  const shouldAppendHistory = input.status !== previousStatus || input.status === "shipped";
  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, status: previousStatus, inventoryStatus: expectedInventoryStatus },
    { $set: setFields, ...(shouldAppendHistory ? { $push: { statusHistory: { status: input.status, note, changedAt: now, changedBy: req.auth!.userId } } } : {}) },
    { new: true, runValidators: true },
  );
  if (!updatedOrder) return res.status(409).json({ success: false, message: "The order or inventory state changed while this update was being saved. Refresh before retrying." });
  if (input.status !== previousStatus) {
    if (input.status === "confirmed") await createCustomerOrderNotification({ userId: updatedOrder.userId, orderId: updatedOrder._id, orderNumber: updatedOrder.orderNumber, type: "order_confirmed" });
    if (input.status === "shipped") await createCustomerOrderNotification({ userId: updatedOrder.userId, orderId: updatedOrder._id, orderNumber: updatedOrder.orderNumber, type: "order_shipped", courierName: updatedOrder.shipment?.courierName, trackingNumber: updatedOrder.trackingNumber });
    if (input.status === "delivered") await createCustomerOrderNotification({ userId: updatedOrder.userId, orderId: updatedOrder._id, orderNumber: updatedOrder.orderNumber, type: "order_delivered" });
  }
  res.json({ success: true, data: { order: updatedOrder } });
}));

// This endpoint records a refund only after the administrator has processed
// the money transfer in the bank/UPI/Razorpay dashboard. It then restores stock
// through an idempotent standalone-MongoDB compensation saga.
adminRouter.patch("/orders/:id/refund-and-cancel", asyncHandler(async (req, res) => {
  const input = z.object({
    confirmRefundProcessed: z.literal(true),
    refundReference: z.string().trim().min(6).max(120),
    refundAmount: z.number().positive(),
    reason: z.string().trim().max(300).optional(),
  }).parse(req.body);
  const orderId = String(req.params.id);
  if (!mongoose.isValidObjectId(orderId)) return res.status(404).json({ success: false, message: "Order not found." });
  const result = await refundAndCancelOrder(
    orderId,
    req.auth!.userId,
    input.refundReference,
    input.refundAmount,
    input.reason || "Full refund processed by store administrator",
  );
  if (result.kind === "not_found") return res.status(404).json({ success: false, message: "Order not found." });
  if (result.kind === "conflict") return res.status(409).json({ success: false, message: result.message });
  res.json({ success: true, data: { order: result.order, recovered: result.recovered } });
}));

// Record COD collection only after delivery has been completed. The conditional
// single-document update prevents duplicate collection records under concurrent
// clicks/requests and keeps payment status independent from fulfilment status.
adminRouter.patch("/orders/:id/cod-collection", asyncHandler(async (req, res) => {
  z.object({ confirmCollection: z.literal(true) }).parse(req.body);

  const order = await Order.findById(req.params.id).select("paymentMethod paymentStatus status total");
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });
  if (order.paymentMethod !== "cod") {
    return res.status(409).json({ success: false, message: "COD collection can only be recorded for Cash on Delivery orders." });
  }
  if (order.status !== "delivered") {
    return res.status(409).json({ success: false, message: "COD payment can be recorded only after the order is marked Delivered." });
  }
  if (order.paymentStatus !== "pending") {
    return res.status(409).json({ success: false, message: "This order is not awaiting COD collection. Check its current payment status." });
  }

  const now = new Date();
  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, paymentMethod: "cod", status: "delivered", paymentStatus: "pending" },
    { $set: {
      paymentStatus: "paid",
      paidAt: now,
      codCollection: { collectedAt: now, collectedBy: req.auth!.userId, amount: order.total },
    } },
    { new: true, runValidators: true },
  );

  if (!updatedOrder) {
    return res.status(409).json({ success: false, message: "The order changed while recording COD collection. Refresh and verify its payment status." });
  }

  res.json({ success: true, data: { order: updatedOrder } });
}));

// Recent manual inventory adjustment history.
adminRouter.get("/inventory/movements", asyncHandler(async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const movements = await InventoryMovement.find().populate("performedBy", "fullName email").sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ success: true, data: { movements } });
}));

// Inventory overview: all variants at or below the configurable threshold (default 5).
adminRouter.get("/inventory/low-stock", asyncHandler(async (req, res) => {
  const threshold = Math.min(100, Math.max(0, Number(req.query.threshold ?? 5)));
  const products = await Product.find({ isActive: true, "variants.stock": { $lte: threshold } }).select("id name brand variants").lean();
  const items = products.flatMap(product => (product.variants ?? []).filter((variant: any) => variant.stock <= threshold).map((variant: any) => ({ productId: product.id, productName: product.name, brand: product.brand, variantId: variant.id, size: variant.size, sku: variant.sku, stock: variant.stock })));
  res.json({ success: true, data: { threshold, count: items.length, items } });
}));

// Explicit stock adjustment; never use this endpoint for checkout reservations.
adminRouter.post("/inventory/adjust", asyncHandler(async (req, res) => {
  const input = z.object({ productId: z.string().min(1), variantId: z.string().min(1), quantityChange: z.number().int().min(-100000).max(100000).refine(value => value !== 0), reason: z.string().trim().min(3).max(240) }).parse(req.body);
  const productBefore = await Product.findOne({ id: input.productId }).select("_id id variants");
  if (!productBefore || !productBefore.variants.some((item: any) => item.id === input.variantId)) {
    return res.status(404).json({ success: false, message: "Product or variant not found." });
  }
  const movement = await InventoryMovement.create({ productId: productBefore._id, productPublicId: input.productId, variantId: input.variantId, quantityChange: input.quantityChange, reason: input.reason, performedBy: req.auth!.userId, status: "pending" });
  const query = { _id: productBefore._id, variants: { $elemMatch: { id: input.variantId, ...(input.quantityChange < 0 ? { stock: { $gte: Math.abs(input.quantityChange) } } : {}) } } };
  const product = await Product.findOneAndUpdate(query, { $inc: { "variants.$.stock": input.quantityChange } }, { new: true, runValidators: true });
  if (!product) {
    await InventoryMovement.updateOne({ _id: movement._id }, { $set: { status: "failed" } });
    return res.status(409).json({ success: false, message: "Stock adjustment could not be applied; it may make stock negative." });
  }
  const variant = product.variants.find((item: any) => item.id === input.variantId);
  await InventoryMovement.updateOne({ _id: movement._id }, { $set: { status: "completed", stockAfter: variant?.stock } });
  res.json({ success: true, data: { productId: product.id, variantId: input.variantId, stock: variant?.stock, quantityChange: input.quantityChange, reason: input.reason, movementId: String(movement._id) } });
}));

// Phase 12.14: remove one review photo while preserving the review itself.
adminRouter.patch("/reviews/:id/photos/remove", asyncHandler(async (req, res) => {
  const reviewId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
    return res.status(404).json({ success: false, message: "Review not found." });
  }
  const input = z.object({
    photoUrl: z.string().trim().url().max(1000),
    reason: z.string().trim().min(3).max(500),
  }).parse(req.body);
  const photo = new URL(input.photoUrl);
  if (photo.protocol !== "https:" || photo.hostname !== "res.cloudinary.com") {
    return res.status(400).json({ success: false, message: "Only secure Cloudinary review photos can be moderated." });
  }

  const changedAt = new Date();
  const updated = await Review.findOneAndUpdate(
    { _id: reviewId, photos: input.photoUrl },
    {
      $pull: { photos: input.photoUrl },
      $push: { photoModerationHistory: {
        photoUrl: input.photoUrl, reason: input.reason, changedAt,
        changedBy: req.auth!.userId, cloudinaryDeletionStatus: "pending",
      } },
    },
    { new: true, runValidators: true },
  );
  if (!updated) {
    const exists = await Review.exists({ _id: reviewId });
    if (!exists) return res.status(404).json({ success: false, message: "Review not found." });
    return res.status(409).json({ success: false, message: "This photo is no longer attached to the review. Refresh the page." });
  }

  let cloudinaryDeleted = false;
  let deletionStatus: "deleted" | "failed" | "retained_in_use" = "failed";
  let warning = "";
  const referencedElsewhere = await Review.exists({ _id: { $ne: updated._id }, photos: input.photoUrl });
  if (referencedElsewhere) {
    deletionStatus = "retained_in_use";
    warning = "The same Cloudinary asset is attached to another review, so the shared file was retained.";
  } else {
    try {
      cloudinaryDeleted = await deleteReviewPhotoFromCloudinary(input.photoUrl);
      deletionStatus = "deleted";
    } catch (error) {
      warning = error instanceof Error ? error.message : "Cloudinary deletion failed.";
    }
  }
  await Review.updateOne(
    { _id: updated._id, "photoModerationHistory.changedAt": changedAt, "photoModerationHistory.photoUrl": input.photoUrl },
    { $set: { "photoModerationHistory.$.cloudinaryDeletionStatus": deletionStatus } },
  );

  const review = await Review.findById(updated._id)
    .populate("userId", "fullName email")
    .populate("productId", "name brand slug")
    .populate("photoModerationHistory.changedBy", "fullName email")
    .lean();
  res.json({ success: true, data: { review, photoRemoved: true, cloudinaryDeleted, warning: warning || undefined } });
}));

adminRouter.get("/reviews", asyncHandler(async (req, res) => {
  const status = z.enum(["pending", "approved", "rejected", "hidden"]).optional().parse(req.query.status);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const rating = req.query.rating ? z.coerce.number().int().min(1).max(5).parse(req.query.rating) : undefined;
  const search = String(req.query.search || "").trim().slice(0, 100);
  const sort = z.enum(["newest", "oldest", "highest", "lowest"]).default("newest").parse(req.query.sort || "newest");
  const filter: Record<string, any> = {};
  if (status) filter.status = status;
  if (rating) filter.rating = rating;
  if (search) {
    const [users, products] = await Promise.all([
      User.find({ $or: [{ fullName: { $regex: search, $options: "i" } }, { email: { $regex: search, $options: "i" } }] }).select("_id").limit(100).lean(),
      Product.find({ $or: [{ name: { $regex: search, $options: "i" } }, { brand: { $regex: search, $options: "i" } }] }).select("_id").limit(100).lean(),
    ]);
    filter.$or = [
      { title: { $regex: search, $options: "i" } },
      { comment: { $regex: search, $options: "i" } },
      { userId: { $in: users.map((u: any) => u._id) } },
      { productId: { $in: products.map((p: any) => p._id) } },
    ];
  }
  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1 }, oldest: { createdAt: 1 }, highest: { rating: -1, createdAt: -1 }, lowest: { rating: 1, createdAt: -1 },
  };
  const [reviews, total, grouped] = await Promise.all([
    Review.find(filter).populate("userId", "fullName email").populate("productId", "name brand slug").populate("moderationHistory.changedBy", "fullName email")
      .populate("storeReply.repliedBy", "fullName email")
      .populate("replyHistory.changedBy", "fullName email")
      .populate("photoModerationHistory.changedBy", "fullName email")
      .sort(sortMap[sort]).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
    Review.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
  ]);
  const counts = Object.fromEntries(grouped.map((item: any) => [item._id, item.count]));
  const ratingStats = await Review.aggregate([{ $match: { status: "approved" } }, { $group: { _id: "$rating", count: { $sum: 1 } } }]);
  const approvedStats = await Review.aggregate([{ $match: { status: "approved" } }, { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }]);
  res.json({ success: true, data: {
    reviews, pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    stats: { total: Object.values(counts).reduce((sum: number, n: any) => sum + n, 0), pending: counts.pending ?? 0, approved: counts.approved ?? 0, rejected: counts.rejected ?? 0, hidden: counts.hidden ?? 0, averageRating: approvedStats[0]?.average ?? 0, approvedCount: approvedStats[0]?.count ?? 0, ratingBreakdown: Object.fromEntries(ratingStats.map((r: any) => [r._id, r.count])) },
  } });
}));

adminRouter.patch("/reviews/:id", asyncHandler(async (req, res) => {
  const input = z.object({
    status: z.enum(["approved", "rejected", "hidden"]),
    note: z.string().trim().max(500).optional().default(""),
  }).parse(req.body);
  const review = await Review.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ["pending", "approved", "rejected", "hidden"] } },
    { $set: { status: input.status }, $push: { moderationHistory: { status: input.status, note: input.note, changedAt: new Date(), changedBy: req.auth!.userId } } },
    { new: true, runValidators: true },
  );
  if (!review) return res.status(404).json({ success: false, message: "Review not found." });
  const stats = await Review.aggregate([{ $match: { productId: new mongoose.Types.ObjectId(String(review.productId)), status: "approved" } }, { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } }]);
  await Product.updateOne({ _id: review.productId }, { $set: { rating: stats[0]?.avg ?? 0, reviewCount: stats[0]?.count ?? 0 } });
  res.json({ success: true, data: { review } });
}));

// Phase 12.9: public store-team responses to approved customer reviews.
adminRouter.patch("/reviews/:id/reply", asyncHandler(async (req, res) => {
  const input = z.discriminatedUnion("action", [
    z.object({ action: z.literal("save"), message: z.string().trim().min(3).max(1000) }),
    z.object({ action: z.literal("remove") }),
  ]).parse(req.body);

  // Express route params may be typed as string | string[] depending on
  // the installed Express type definitions. Normalize once before validation
  // and use the normalized value in every database query below.
  const reviewId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
    return res.status(404).json({ success: false, message: "Review not found." });
  }

  type ReviewReplyNotificationSnapshot = {
    userId: mongoose.Types.ObjectId;
    productId: { name?: string; slug?: string } | mongoose.Types.ObjectId | null;
    storeReply?: unknown;
  };

  const now = new Date();
  const filter: Record<string, any> = { _id: reviewId, status: "approved" };
  // Capture the owner and product before changing the reply so the customer can
  // receive a notification that links directly to the product review section.
  const reviewBeforeReply = input.action === "save"
    ? (await Review.findOne(filter)
        .select("userId productId storeReply")
        .populate("productId", "name slug")
        .lean()
        .exec()) as unknown as ReviewReplyNotificationSnapshot | null
    : null;
  let review;
  if (input.action === "save") {
    review = await Review.findOneAndUpdate(filter, {
      $set: { storeReply: { message: input.message, repliedAt: now, repliedBy: req.auth!.userId } },
      $push: { replyHistory: { action: "saved", message: input.message, changedAt: now, changedBy: req.auth!.userId } },
    }, { new: true, runValidators: true })
      .populate("storeReply.repliedBy", "fullName email")
      .populate("replyHistory.changedBy", "fullName email");
  } else {
    filter.storeReply = { $exists: true };
    review = await Review.findOneAndUpdate(filter, {
      $unset: { storeReply: 1 },
      $push: { replyHistory: { action: "removed", message: "", changedAt: now, changedBy: req.auth!.userId } },
    }, { new: true, runValidators: true })
      .populate("replyHistory.changedBy", "fullName email");
  }

  if (!review) {
    const existing = await Review.findById(reviewId).select("status storeReply");
    if (!existing) return res.status(404).json({ success: false, message: "Review not found." });
    if (existing.status !== "approved") {
      return res.status(409).json({ success: false, message: "Only approved reviews can have a public store response." });
    }
    return res.status(409).json({ success: false, message: "This review does not currently have a store response to remove." });
  }

  if (input.action === "save" && reviewBeforeReply && !reviewBeforeReply.storeReply) {
    const product = reviewBeforeReply.productId as unknown as { name?: string; slug?: string };
    if (product?.slug) {
      const dedupeKey = `review:${String(reviewId)}:store_response`;
      try {
        await Notification.updateOne(
          { dedupeKey },
          { $setOnInsert: {
            userId: reviewBeforeReply.userId,
            type: "review_response",
            title: "The Scent N Sillage Team replied to your review",
            message: `Our team has responded to your review of ${product.name || "this fragrance"}. View the product page to read the response.`,
            link: `/product/${product.slug}#reviews`,
            dedupeKey,
          } },
          { upsert: true },
        );
      } catch (error) {
        // A notification failure must not undo a successfully published response.
        console.error("Review response notification could not be persisted:", error);
      }
    }
  }

  res.json({ success: true, data: { review } });
}));

adminRouter.get("/customers", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const search = String(req.query.search || "").trim();
  const filter: Record<string, unknown> = { role: "customer" };
  if (search) filter.$or = [{ fullName: { $regex: search, $options: "i" } }, { email: { $regex: search, $options: "i" } }];
  const [customers, total] = await Promise.all([
    User.find(filter).select("fullName email phone isActive createdAt").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter)
  ]);
  res.json({ success: true, data: { customers, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}));


// --------------------------------------------------
// Custom collection management (admin only)
// --------------------------------------------------

const collectionInput = z.object({
  title: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(""),
  bannerImage: z.string().trim().default(""),
  mode: z.enum(["manual", "automatic", "hybrid"]),
  rule: z.object({
    flag: z.enum(["isNew", "isBestseller", "isFeatured", "isDiscoverySet"]).optional(),
    category: z.string().trim().max(80).optional(),
    brand: z.string().trim().max(80).optional(),
    gender: z.enum(["men", "women", "unisex"]).optional(),
  }).default({}),
  productIds: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).max(100).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10000).default(0),
}).superRefine((value, context) => {
  const hasRule = Boolean(value.rule.flag || value.rule.category || value.rule.brand || value.rule.gender);
  if (value.mode === "manual" && value.productIds.length === 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["productIds"], message: "Select at least one product for a manual collection." });
  }
  if (value.mode === "automatic" && !hasRule) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["rule"], message: "Choose at least one automatic rule." });
  }
  if (value.mode === "hybrid" && (!hasRule || value.productIds.length === 0)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["rule"], message: "Hybrid collections need at least one automatic rule and one manually selected product." });
  }
});

const collectionSlugify = (value: string) =>
  value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

adminRouter.get("/collections", asyncHandler(async (_req, res) => {
  const collections = await Collection.find().sort({ sortOrder: 1, createdAt: -1 }).lean();
  res.json({ success: true, data: { collections } });
}));

adminRouter.post("/collections", asyncHandler(async (req, res) => {
  const input = collectionInput.parse(req.body);
  const slug = collectionSlugify(input.slug || input.title);
  const exists = await Collection.exists({ slug });
  if (exists) return res.status(409).json({ success: false, message: "A collection with this slug already exists." });
  const collection = await Collection.create({ ...input, slug });
  res.status(201).json({ success: true, data: { collection } });
}));

adminRouter.patch("/collections/:id", asyncHandler(async (req, res) => {
  const input = collectionInput.parse(req.body);
  const slug = collectionSlugify(input.slug || input.title);
  const exists = await Collection.exists({ slug, _id: { $ne: req.params.id } });
  if (exists) return res.status(409).json({ success: false, message: "A collection with this slug already exists." });
  const collection = await Collection.findByIdAndUpdate(
    req.params.id,
    { $set: { ...input, slug } },
    { new: true, runValidators: true }
  );
  if (!collection) return res.status(404).json({ success: false, message: "Collection not found." });
  res.json({ success: true, data: { collection } });
}));

adminRouter.delete("/collections/:id", asyncHandler(async (req, res) => {
  const collection = await Collection.findByIdAndDelete(req.params.id);
  if (!collection) return res.status(404).json({ success: false, message: "Collection not found." });
  res.json({ success: true, data: { collection } });
}));


// Phase 12.5: review abuse reports.
adminRouter.get("/review-reports", asyncHandler(async (req, res) => {
  const status = z.enum(["pending", "under_review", "dismissed", "actioned"]).optional().parse(req.query.status);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filter: Record<string, any> = {}; if (status) filter.status = status;
  const [reports, total, grouped] = await Promise.all([
    ReviewReport.find(filter).populate("reviewId", "rating title comment status userId").populate("reviewId.userId", "fullName email").populate("productId", "name brand slug").populate("reporterId", "fullName email").populate("reviewedBy", "fullName email").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ReviewReport.countDocuments(filter), ReviewReport.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
  ]);
  const counts = Object.fromEntries(grouped.map((x: any) => [x._id, x.count]));
  res.json({ success: true, data: { reports, pagination: { page, limit, total, pages: Math.ceil(total / limit) }, stats: { pending: counts.pending ?? 0, under_review: counts.under_review ?? 0, dismissed: counts.dismissed ?? 0, actioned: counts.actioned ?? 0 } } });
}));

adminRouter.patch("/review-reports/:id", asyncHandler(async (req, res) => {
  const input = z.object({ decision: z.enum(["under_review", "dismiss", "hide", "reject"]), adminNote: z.string().trim().max(500).default("") }).parse(req.body);
  if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) return res.status(404).json({ success: false, message: "Report not found." });
  const report = await ReviewReport.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: "Report not found." });
  if (["dismissed", "actioned"].includes(report.status)) return res.status(409).json({ success: false, message: "This report has already been resolved." });
  if (input.decision === "under_review") {
    const reviewedAt = new Date();
    report.status = "under_review"; report.adminNote = input.adminNote; report.reviewedBy = req.auth!.userId as any; report.reviewedAt = reviewedAt;
    report.reviewHistory.push({ status: "under_review", decision: "under_review", note: input.adminNote, changedAt: reviewedAt, changedBy: req.auth!.userId as any } as any);
    await report.save();
    return res.json({ success: true, data: { report } });
  }
  if (input.decision === "dismiss") {
    report.status = "dismissed"; report.action = "none";
  } else {
    const nextStatus = input.decision === "hide" ? "hidden" : "rejected";
    const review = await Review.findOneAndUpdate({ _id: report.reviewId, status: "approved" }, { $set: { status: nextStatus }, $push: { moderationHistory: { status: nextStatus, note: input.adminNote || `Action taken after review report ${report.id}`, changedAt: new Date(), changedBy: req.auth!.userId } } }, { new: true });
    if (!review) return res.status(409).json({ success: false, message: "The review is no longer approved. Refresh the report before taking action." });
    const stats = await Review.aggregate([{ $match: { productId: review.productId, status: "approved" } }, { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }]);
    await Product.updateOne({ _id: review.productId }, { $set: { rating: stats[0]?.average ?? 0, reviewCount: stats[0]?.count ?? 0 } });
    report.status = "actioned"; report.action = input.decision === "hide" ? "hidden" : "rejected";
  }
  const reviewedAt = new Date();
  report.adminNote = input.adminNote; report.reviewedBy = req.auth!.userId as any; report.reviewedAt = reviewedAt;
  report.reviewHistory.push({ status: report.status as "dismissed" | "actioned", decision: input.decision, note: input.adminNote, changedAt: reviewedAt, changedBy: req.auth!.userId as any } as any);
  await report.save();
  res.json({ success: true, data: { report } });
}));


// Phase 12.6: review analytics and insights.
adminRouter.get("/review-analytics", asyncHandler(async (req, res) => {
  const range = z.enum(["30", "90", "365", "all"]).default("30").parse(String(req.query.range ?? "30"));
  const now = new Date();
  const start = range === "all" ? null : new Date(now.getTime() - Number(range) * 24 * 60 * 60 * 1000);
  const dateMatch = start ? { createdAt: { $gte: start, $lte: now } } : { createdAt: { $lte: now } };
  const [statusRows, ratingRows, monthlyRows, topProducts, helpfulReviews, reportRows, totals, helpfulVoteTotal,
    qualityRows, monthlyRatingRows, photoSummaryRows, photoRemovalRows, photoTrendRows, photoProducts, feedbackRows] = await Promise.all([
    Review.aggregate([{ $match: dateMatch }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Review.aggregate([{ $match: { ...dateMatch, status: "approved" } }, { $group: { _id: "$rating", count: { $sum: 1 } } }]),
    Review.aggregate([
      { $match: dateMatch },
      { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, submitted: { $sum: 1 }, averageRating: { $avg: "$rating" } } },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      ...(range === "all" ? [{ $limit: 36 }] : [])
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved" } },
      { $group: { _id: "$productId", reviewCount: { $sum: 1 }, averageRating: { $avg: "$rating" } } },
      { $sort: { reviewCount: -1, averageRating: -1 } }, { $limit: 5 },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      { $project: { productId: "$_id", name: "$product.name", brand: "$product.brand", reviewCount: 1, averageRating: { $round: ["$averageRating", 2] } } }
    ]),
    Review.find({ ...dateMatch, status: "approved", helpfulCount: { $gt: 0 } }).select("rating title comment helpfulCount productId createdAt").populate("productId", "name brand").sort({ helpfulCount: -1, createdAt: -1 }).limit(5).lean(),
    ReviewReport.aggregate([{ $match: dateMatch }, { $group: { _id: { reason: "$reason", status: "$status" }, count: { $sum: 1 } } }]),
    Review.aggregate([{ $match: dateMatch }, { $group: { _id: null, total: { $sum: 1 }, averageRating: { $avg: { $cond: [{ $eq: ["$status", "approved"] }, "$rating", null] } } } }]),
    Review.aggregate([{ $match: { ...dateMatch, status: "approved" } }, { $group: { _id: null, total: { $sum: { $ifNull: ["$helpfulCount", 0] } } } }]),
    // Quality and sentiment are based only on approved customer-visible reviews.
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved" } },
      { $project: { rating: 1, wordCount: { $size: { $filter: { input: { $split: [{ $trim: { input: { $ifNull: ["$comment", ""] } } }, " "] }, as: "word", cond: { $ne: ["$$word", ""] } } } } } },
      { $group: { _id: null, approved: { $sum: 1 }, totalWords: { $sum: "$wordCount" }, detailed: { $sum: { $cond: [{ $gte: ["$wordCount", 30] }, 1, 0] } }, positive: { $sum: { $cond: [{ $gte: ["$rating", 4] }, 1, 0] } }, neutral: { $sum: { $cond: [{ $eq: ["$rating", 3] }, 1, 0] } }, negative: { $sum: { $cond: [{ $lte: ["$rating", 2] }, 1, 0] } } } }
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved" } },
      { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, averageRating: { $avg: "$rating" }, reviews: { $sum: 1 } } },
      { $sort: { "_id.year": 1, "_id.month": 1 } }, ...(range === "all" ? [{ $limit: 36 }] : [])
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved" } },
      { $project: { hasPhotos: { $gt: [{ $size: { $ifNull: ["$photos", []] } }, 0] }, photoCount: { $size: { $ifNull: ["$photos", []] } } } },
      { $group: { _id: null, photoReviews: { $sum: { $cond: ["$hasPhotos", 1, 0] } }, approvedPhotos: { $sum: "$photoCount" } } }
    ]),
    Review.aggregate([
      { $unwind: "$photoModerationHistory" },
      ...(start ? [{ $match: { "photoModerationHistory.changedAt": { $gte: start, $lte: now } } }]
        : [{ $match: { "photoModerationHistory.changedAt": { $lte: now } } }]),
      { $group: { _id: "$photoModerationHistory.cloudinaryDeletionStatus", count: { $sum: 1 } } }
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved", photos: { $exists: true, $ne: [] } } },
      { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, photoReviews: { $sum: 1 }, photos: { $sum: { $size: "$photos" } } } },
      { $sort: { "_id.year": 1, "_id.month": 1 } }, ...(range === "all" ? [{ $limit: 36 }] : [])
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved" } },
      { $group: { _id: "$productId", reviewCount: { $sum: 1 }, photoReviewCount: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ["$photos", []] } }, 0] }, 1, 0] } }, averageRating: { $avg: "$rating" } } },
      { $sort: { photoReviewCount: -1, reviewCount: -1 } }, { $limit: 5 },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      { $project: { productId: "$_id", name: "$product.name", brand: "$product.brand", reviewCount: 1, photoReviewCount: 1, photoParticipationRate: { $cond: [{ $gt: ["$reviewCount", 0] }, { $round: [{ $multiply: [{ $divide: ["$photoReviewCount", "$reviewCount"] }, 100] }, 1] }, 0] } } }
    ]),
    Review.aggregate([
      { $match: { ...dateMatch, status: "approved", rating: { $lte: 2 } } },
      { $group: { _id: "$productId", negativeReviews: { $sum: 1 }, averageRating: { $avg: "$rating" } } },
      { $sort: { negativeReviews: -1 } }, { $limit: 5 },
      { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      { $project: { productId: "$_id", name: "$product.name", brand: "$product.brand", negativeReviews: 1, averageRating: { $round: ["$averageRating", 2] } } }
    ])
  ]);
  const statusCounts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, hidden: 0 };
  statusRows.forEach((row: any) => { statusCounts[row._id] = row.count; });
  const ratingBreakdown: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  ratingRows.forEach((row: any) => { ratingBreakdown[row._id] = row.count; });
  const reportBreakdown: Record<string, Record<string, number>> = {};
  reportRows.forEach((row: any) => { reportBreakdown[row._id.reason] ??= {}; reportBreakdown[row._id.reason][row._id.status] = row.count; });
  const total = totals[0]?.total ?? 0;
  const moderated = statusCounts.approved + statusCounts.rejected + statusCounts.hidden;
  res.json({ success: true, data: {
    range, generatedAt: now.toISOString(),
    summary: { totalReviews: total, approvedReviews: statusCounts.approved, pendingReviews: statusCounts.pending, averageRating: Number((totals[0]?.averageRating ?? 0).toFixed(2)), approvalRate: moderated ? Number((statusCounts.approved / moderated * 100).toFixed(1)) : 0, helpfulVotes: helpfulVoteTotal[0]?.total ?? 0 },
    statusCounts, ratingBreakdown, monthlyTrend: monthlyRows.map((row: any) => ({ year: row._id.year, month: row._id.month, submitted: row.submitted, averageRating: Number((row.averageRating ?? 0).toFixed(2)) })),
    topProducts, helpfulReviews, reportBreakdown,
    quality: {
      approvedReviews: qualityRows[0]?.approved ?? 0,
      averageCommentWords: qualityRows[0]?.approved ? Number((qualityRows[0].totalWords / qualityRows[0].approved).toFixed(1)) : 0,
      detailedReviews: qualityRows[0]?.detailed ?? 0,
      detailedReviewRate: qualityRows[0]?.approved ? Number((qualityRows[0].detailed / qualityRows[0].approved * 100).toFixed(1)) : 0,
      sentiment: { positive: qualityRows[0]?.positive ?? 0, neutral: qualityRows[0]?.neutral ?? 0, negative: qualityRows[0]?.negative ?? 0 }
    },
    monthlyRatingTrend: monthlyRatingRows.map((row: any) => ({ year: row._id.year, month: row._id.month, reviews: row.reviews, averageRating: Number((row.averageRating ?? 0).toFixed(2)) })),
    photoInsights: {
      approvedPhotos: photoSummaryRows[0]?.approvedPhotos ?? 0,
      reviewsWithPhotos: photoSummaryRows[0]?.photoReviews ?? 0,
      removalOutcomes: photoRemovalRows.reduce((acc: Record<string, number>, row: any) => { acc[row._id || "unknown"] = row.count; return acc; }, {} as Record<string, number>),
      monthlyTrend: photoTrendRows.map((row: any) => ({ year: row._id.year, month: row._id.month, photoReviews: row.photoReviews, photos: row.photos })),
      topProducts: photoProducts
    },
    negativeFeedbackProducts: feedbackRows
  } });
}));


// Phase 12.17: centralized, read-only audit feed for review administration.
adminRouter.get("/review-activity", asyncHandler(async (req, res) => {
  const range = z.enum(["30", "90", "365", "all"]).default("30").parse(String(req.query.range ?? "30"));
  const type = z.enum(["all", "moderation", "response", "photo", "report"]).default("all").parse(String(req.query.type ?? "all"));
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const search = String(req.query.search ?? "").trim().slice(0, 100);
  const now = new Date();
  const start = range === "all" ? null : new Date(now.getTime() - Number(range) * 24 * 60 * 60 * 1000);
  const dateFilter: Record<string, Date> = start ? { $gte: start, $lte: now } : { $lte: now };
  const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const searchRegex = search ? new RegExp(safeSearch, "i") : null;

  const historyPaths: Record<string, string> = {
    moderation: "moderationHistory.changedAt",
    response: "replyHistory.changedAt",
    photo: "photoModerationHistory.changedAt",
  };
  const historyTypes = type === "all" ? ["moderation", "response", "photo"] : type === "report" ? [] : [type];
  const historyConditions = historyTypes.map((key) => ({ [historyPaths[key]]: dateFilter }));
  const reviewFilter: Record<string, any> = { $or: historyConditions.length ? historyConditions : [{ _id: null }] };

  if (searchRegex) {
    const matchingProducts = await Product.find({ $or: [{ name: searchRegex }, { brand: searchRegex }] }).select("_id").limit(100).lean();
    const searchConditions: Record<string, any>[] = [{ title: searchRegex }];
    if (matchingProducts.length) searchConditions.push({ productId: { $in: matchingProducts.map((product: any) => product._id) } });
    if (mongoose.Types.ObjectId.isValid(search)) searchConditions.push({ _id: new mongoose.Types.ObjectId(search) });
    reviewFilter.$and = [{ $or: searchConditions }];
  }

  const [reviewDocs, reportDocs] = await Promise.all([
    historyTypes.length ? Review.find(reviewFilter)
      .select("title rating productId moderationHistory replyHistory photoModerationHistory")
      .populate("productId", "name brand")
      .populate("moderationHistory.changedBy", "fullName")
      .populate("replyHistory.changedBy", "fullName")
      .populate("photoModerationHistory.changedBy", "fullName")
      .sort({ updatedAt: -1 }).limit(3000).lean() : Promise.resolve([]),
    type === "all" || type === "report"
      ? ReviewReport.find({ $or: [{ "reviewHistory.changedAt": dateFilter }, { reviewedAt: dateFilter }] })
        .populate({ path: "reviewId", select: "title rating productId", populate: { path: "productId", select: "name brand" } })
        .populate("reviewedBy", "fullName")
        .populate("reviewHistory.changedBy", "fullName")
        .sort({ reviewedAt: -1 }).limit(3000).lean()
      : Promise.resolve([]),
  ]);

  const events: Array<Record<string, any>> = [];
  const withinRange = (value: unknown) => {
    const date = value instanceof Date ? value : new Date(String(value));
    return !Number.isNaN(date.getTime()) && date <= now && (!start || date >= start);
  };
  const matchesSearch = (title: string, productName: string) => !searchRegex || searchRegex.test(title) || searchRegex.test(productName);
  const adminName = (value: any) => value && typeof value === "object" ? String(value.fullName || "Admin") : "Admin";

  for (const review of reviewDocs as any[]) {
    const productName = String(review.productId?.name || "Product");
    if (!matchesSearch(String(review.title || ""), productName)) continue;
    const reviewId = String(review._id);
    if (historyTypes.includes("moderation")) {
      for (const [index, entry] of (review.moderationHistory || []).entries()) {
        if (!withinRange(entry.changedAt)) continue;
        events.push({ id: `${reviewId}:moderation:${index}`, type: "moderation", action: `Review ${entry.status}`, reviewId, reviewTitle: review.title, rating: review.rating, productName, adminName: adminName(entry.changedBy), occurredAt: entry.changedAt, detail: entry.note || `Review status changed to ${entry.status}.` });
      }
    }
    if (historyTypes.includes("response")) {
      for (const [index, entry] of (review.replyHistory || []).entries()) {
        if (!withinRange(entry.changedAt)) continue;
        events.push({ id: `${reviewId}:response:${index}`, type: "response", action: entry.action === "saved" ? "Store response added" : "Store response removed", reviewId, reviewTitle: review.title, rating: review.rating, productName, adminName: adminName(entry.changedBy), occurredAt: entry.changedAt, detail: entry.action === "saved" ? "A public store response was saved." : "The public store response was removed." });
      }
    }
    if (historyTypes.includes("photo")) {
      for (const [index, entry] of (review.photoModerationHistory || []).entries()) {
        if (!withinRange(entry.changedAt)) continue;
        events.push({ id: `${reviewId}:photo:${index}`, type: "photo", action: "Customer photo removed", reviewId, reviewTitle: review.title, rating: review.rating, productName, adminName: adminName(entry.changedBy), occurredAt: entry.changedAt, detail: `${entry.reason} · Cloudinary: ${entry.cloudinaryDeletionStatus || "unknown"}` });
      }
    }
  }

  if (type === "all" || type === "report") {
    for (const report of reportDocs as any[]) {
      const review = report.reviewId;
      const productName = String(review?.productId?.name || "Product");
      const reviewTitle = String(review?.title || "Review no longer available");
      if (!matchesSearch(reviewTitle, productName)) continue;
      const history = Array.isArray(report.reviewHistory) && report.reviewHistory.length
        ? report.reviewHistory
        : report.reviewedAt ? [{ status: report.status, decision: report.action === "hidden" ? "hide" : report.action === "rejected" ? "reject" : report.status === "dismissed" ? "dismiss" : "under_review", note: report.adminNote, changedAt: report.reviewedAt, changedBy: report.reviewedBy }] : [];
      for (const [index, entry] of history.entries()) {
        if (!withinRange(entry.changedAt)) continue;
        const action = entry.decision === "under_review" ? "Report marked under review" : entry.decision === "dismiss" ? "Review report dismissed" : entry.decision === "hide" ? "Review report upheld · review hidden" : entry.decision === "reject" ? "Review report upheld · review rejected" : "Review report updated";
        events.push({ id: `${String(report._id)}:report:${index}`, type: "report", action, reviewId: review?._id ? String(review._id) : "", reviewTitle, rating: review?.rating, productName, adminName: adminName(entry.changedBy), occurredAt: entry.changedAt, detail: `${String(report.reason || "other").replaceAll("_", " ")} · ${entry.note || "No moderation note recorded."}` });
      }
    }
  }

  events.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  const sourceLimitReached = reviewDocs.length >= 3000 || reportDocs.length >= 3000;

  // Phase 12.18: export the same filtered audit events as a spreadsheet-safe CSV.
  if (String(req.query.format ?? "").toLowerCase() === "csv") {
    const columns = ["Activity Type", "Action", "Review ID", "Review Title", "Rating", "Product", "Administrator", "Occurred At", "Details"];
    const csvCell = (value: unknown) => {
      let text = value === null || value === undefined ? "" : String(value);
      // Prevent spreadsheet formula execution for values originating in user/admin text.
      if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = events.map((event) => [
      event.type, event.action, event.reviewId, event.reviewTitle, event.rating ?? "",
      event.productName, event.adminName, event.occurredAt ? new Date(event.occurredAt).toISOString() : "", event.detail,
    ]);
    const csv = [columns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const filenameDate = now.toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="scentnsillage-review-activity-${filenameDate}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Source-Limit-Reached", sourceLimitReached ? "true" : "false");
    return res.status(200).send(`\uFEFF${csv}`);
  }

  const total = events.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const startIndex = (page - 1) * limit;
  res.json({ success: true, data: {
    events: events.slice(startIndex, startIndex + limit),
    pagination: { page, limit, total, pages },
    range, type, generatedAt: now.toISOString(), sourceLimitReached,
  } });
}));
