import { Router } from "express";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { z } from "zod";
import { User } from "../models/User.js";
import { Product } from "../models/Product.js";
import { Collection } from "../models/Collection.js";
import { Review } from "../models/Review.js";
import { Order } from "../models/Order.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { createCustomerOrderNotification } from "../utils/customerNotifications.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { releaseOrderInventory } from "../utils/inventory.js";
import { InventoryMovement } from "../models/InventoryMovement.js";
import { PaymentSettings } from "../models/PaymentSettings.js";
import { ManualPaymentSubmission } from "../models/ManualPaymentSubmission.js";
import { cancelUnpaidOrder, refundAndCancelOrder } from "../utils/orderCancellation.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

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

adminRouter.get("/reviews", asyncHandler(async (req, res) => {
  const status = z.enum(["pending", "approved", "rejected"]).optional().parse(req.query.status);
  const filter = status ? { status } : {};
  const reviews = await Review.find(filter).populate("userId", "fullName email").populate("productId", "name brand slug").sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, data: { reviews } });
}));

adminRouter.patch("/reviews/:id", asyncHandler(async (req, res) => {
  const status = z.enum(["approved", "rejected"]).parse(req.body.status);
  const review = await Review.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!review) return res.status(404).json({ success: false, message: "Review not found." });
  const stats = await Review.aggregate([{ $match: { productId: new mongoose.Types.ObjectId(String(review.productId)), status: "approved" } }, { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } }]);
  await Product.updateOne({ _id: review.productId }, { $set: { rating: stats[0]?.avg ?? 0, reviewCount: stats[0]?.count ?? 0 } });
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
