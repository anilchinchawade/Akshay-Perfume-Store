import { Router } from "express";
import Razorpay from "razorpay";
import crypto from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/auth.js";
import { Product } from "../models/Product.js";
import { Order } from "../models/Order.js";
import { PaymentSettings } from "../models/PaymentSettings.js";
import { ManualPaymentSubmission } from "../models/ManualPaymentSubmission.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { reserveOrderInventory, releaseOrderInventory } from "../utils/inventory.js";
import { createCustomerOrderNotification } from "../utils/customerNotifications.js";

export const paymentsRouter = Router();
const checkoutSchema = z.object({
  items: z.array(z.object({ productId: z.string().min(1), variantId: z.string().min(1), quantity: z.number().int().min(1).max(10) })).min(1).max(30),
  shippingAddress: z.object({ fullName: z.string().min(2), email: z.string().email(), phone: z.string().regex(/^[6-9]\d{9}$/), address: z.string().min(8), city: z.string().min(2), state: z.string().min(2), pincode: z.string().regex(/^\d{6}$/) }),
});
function client() {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new Error("Razorpay credentials are not configured.");
  return new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
}
function effectivePrice(variant: any, now = new Date()): number {
  const starts = variant.saleStartsAt ? new Date(variant.saleStartsAt) : null;
  const ends = variant.saleEndsAt ? new Date(variant.saleEndsAt) : null;
  const saleWindowActive = variant.salePrice != null && Number(variant.salePrice) >= 0 &&
    (!starts || starts <= now) && (!ends || ends >= now) && Number(variant.salePrice) < Number(variant.price);
  return saleWindowActive ? Number(variant.salePrice) : Number(variant.price);
}


// Public checkout methods. Secrets and admin-only configuration are never exposed here.
paymentsRouter.get("/methods", asyncHandler(async (_req, res) => {
  const settings: any = await PaymentSettings.findOne({ key: "primary" }).lean().exec();
  res.json({ success: true, data: {
    upi: { enabled: Boolean(settings?.upiEnabled && settings?.upiQrImageUrl), qrImageUrl: settings?.upiQrImageUrl ?? "", upiId: settings?.upiId ?? "", businessName: settings?.businessName ?? "Scent N Sillage", instructions: settings?.upiInstructions ?? "" },
    cod: { enabled: settings?.codEnabled ?? true, maxOrderAmount: settings?.codMaxOrderAmount ?? 5000 },
    razorpay: { enabled: false },
  } });
}));

async function buildManualOrder(input: z.infer<typeof checkoutSchema>, userId: string, paymentMethod: "upi_manual" | "cod") {
  const merged = new Map<string, { productId: string; variantId: string; quantity: number }>();
  for (const line of input.items) {
    const key = `${line.productId}::${line.variantId}`;
    const current = merged.get(key);
    if (current) current.quantity += line.quantity;
    else merged.set(key, { ...line });
  }
  const lines = [...merged.values()];
  if (lines.some(line => line.quantity > 10)) throw Object.assign(new Error("Maximum quantity per fragrance size is 10."), { status: 400 });
  const products = await Product.find({ id: { $in: [...new Set(lines.map(line => line.productId))] }, isActive: true });
  const byId = new Map(products.map(product => [product.id, product]));
  let subtotal = 0;
  const orderItems: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    const product = byId.get(line.productId);
    const variant = product?.variants.find((item: any) => item.id === line.variantId);
    if (!product || !variant) throw Object.assign(new Error("A selected fragrance or size is no longer available."), { status: 400 });
    if (variant.stock < line.quantity) throw Object.assign(new Error(`Insufficient stock for ${product.name}.`), { status: 409 });
    const unitPrice = effectivePrice(variant);
    subtotal += unitPrice * line.quantity;
    orderItems.push({ productId: product._id, productName: product.name, productSlug: product.slug, variantId: variant.id, size: `${variant.size} ml`, quantity: line.quantity, unitPrice, image: product.images[0]?.url ?? "" });
  }
  const shippingFee = subtotal >= 2500 ? 0 : 99;
  const total = subtotal + shippingFee;
  const settings: any = await PaymentSettings.findOne({ key: "primary" }).lean().exec();
  if (paymentMethod === "upi_manual" && !(settings?.upiEnabled && settings?.upiQrImageUrl)) throw Object.assign(new Error("UPI payments are currently unavailable."), { status: 409 });
  if (paymentMethod === "cod") {
    const codEnabled = settings?.codEnabled ?? true;
    const max = settings?.codMaxOrderAmount ?? 5000;
    if (!codEnabled) throw Object.assign(new Error("Cash on Delivery is currently unavailable."), { status: 409 });
    if (total > max) throw Object.assign(new Error(`COD is available only for orders up to ₹${max}. Please choose UPI.`), { status: 400 });
  }
  const orderNumber = `SNS-${Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const minutes = settings?.reservationMinutes ?? 30;
  const order = await Order.create({ orderNumber, userId, items: orderItems, shippingAddress: input.shippingAddress, subtotal, shippingFee, total, paymentMethod, paymentStatus: "pending", status: "pending", statusHistory: [{ status: "pending", note: "Order placed", changedAt: new Date() }], inventoryStatus: "not_reserved", reservationExpiresAt: new Date(Date.now() + minutes * 60_000), paymentDetails: { verificationStatus: "not_submitted" } });
  try {
    await reserveOrderInventory(order);
    await createCustomerOrderNotification({ userId, orderId: order._id, orderNumber: order.orderNumber, type: "order_received" });
    return order;
  } catch (error) {
    const latest = await Order.findById(order._id);
    if (latest?.inventoryStatus === "released") await Order.updateOne({ _id: order._id }, { $set: { status: "cancelled", paymentStatus: "failed" }, $push: { statusHistory: { status: "cancelled", note: "Inventory reservation could not be completed", changedAt: new Date() } } });
    throw error;
  }
}

paymentsRouter.post("/upi/order", requireAuth, asyncHandler(async (req, res) => {
  const input = checkoutSchema.parse(req.body);
  const order = await buildManualOrder(input, req.auth!.userId, "upi_manual");
  res.status(201).json({ success: true, data: { orderId: String(order._id), orderNumber: order.orderNumber, amount: order.total, currency: order.currency, paymentMethod: order.paymentMethod, reservationExpiresAt: order.reservationExpiresAt } });
}));

paymentsRouter.post("/upi/:orderId/submit", requireAuth, asyncHandler(async (req, res) => {
  const input = z.object({ utr: z.string().trim().min(8).max(40).regex(/^[a-zA-Z0-9]+$/), screenshotUrl: z.string().url().optional().or(z.literal("")) }).parse(req.body);
  const order = await Order.findOne({ _id: req.params.orderId, userId: req.auth!.userId, paymentMethod: "upi_manual" });
  if (!order) return res.status(404).json({ success: false, message: "UPI order not found." });
  if (order.paymentStatus === "paid") return res.status(409).json({ success: false, message: "This order is already marked as paid." });
  if (order.inventoryStatus !== "reserved" || order.status === "cancelled") return res.status(409).json({ success: false, message: "Stock is no longer held for this order. Contact support before making or retrying a payment." });
  if (order.paymentDetails?.verificationStatus === "pending") return res.status(409).json({ success: false, message: "Payment details have already been submitted and are awaiting verification." });
  const utr = input.utr.toUpperCase();
  const now = new Date();
  const isExpired = Boolean(order.reservationExpiresAt && order.reservationExpiresAt.getTime() <= now.getTime());
  const submission = await ManualPaymentSubmission.create({ orderId: order._id, orderNumber: order.orderNumber, userId: req.auth!.userId, utr, screenshotUrl: input.screenshotUrl ?? "" });
  try {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, userId: req.auth!.userId, status: { $ne: "cancelled" }, paymentStatus: "pending", inventoryStatus: "reserved", "paymentDetails.verificationStatus": { $ne: "pending" } },
      { $set: {
        paymentDetails: { utr, screenshotUrl: input.screenshotUrl ?? "", verificationStatus: "pending" },
        ...(isExpired ? { paymentReconciliationStatus: "required", paymentReconciliationReason: "Customer submitted UTR after the reservation window. Verify actual bank/UPI credit before approving or releasing stock." } : {}),
      } },
      { new: true },
    );
    if (!updated) {
      await ManualPaymentSubmission.deleteOne({ _id: submission._id });
      return res.status(409).json({ success: false, message: "Order payment state changed. Refresh the order and contact support if payment was already transferred." });
    }
  } catch (error) {
    await ManualPaymentSubmission.deleteOne({ _id: submission._id });
    throw error;
  }
  res.status(201).json({ success: true, data: { submissionId: String(submission._id), orderNumber: order.orderNumber, verificationStatus: "pending", reconciliationRequired: isExpired } });
}));

paymentsRouter.post("/cod/order", requireAuth, asyncHandler(async (req, res) => {
  const input = checkoutSchema.parse(req.body);
  const order = await buildManualOrder(input, req.auth!.userId, "cod");
  res.status(201).json({ success: true, data: { orderId: String(order._id), orderNumber: order.orderNumber, amount: order.total, currency: order.currency, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, reservationExpiresAt: order.reservationExpiresAt } });
}));

paymentsRouter.post("/razorpay/order", requireAuth, asyncHandler(async (req, res) => {
  if (!env.ENABLE_RAZORPAY) return res.status(503).json({ success: false, message: "Razorpay payments are not enabled yet." });
  const input = checkoutSchema.parse(req.body);
  // Merge duplicate product/variant lines so a cart cannot bypass per-line quantity checks.
  const merged = new Map<string, { productId: string; variantId: string; quantity: number }>();
  for (const line of input.items) {
    const key = `${line.productId}::${line.variantId}`;
    const current = merged.get(key);
    if (current) current.quantity += line.quantity;
    else merged.set(key, { ...line });
  }
  const lines = [...merged.values()];
  if (lines.some(line => line.quantity > 10)) return res.status(400).json({ success: false, message: "Maximum quantity per fragrance size is 10." });

  const productIds = [...new Set(lines.map(line => line.productId))];
  const products = await Product.find({ id: { $in: productIds }, isActive: true });
  const byId = new Map(products.map(product => [product.id, product]));
  let subtotal = 0;
  const orderItems: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    const product = byId.get(line.productId);
    const variant = product?.variants.find((item: any) => item.id === line.variantId);
    if (!product || !variant) return res.status(400).json({ success: false, message: "A selected fragrance or size is no longer available." });
    if (variant.stock < line.quantity) return res.status(409).json({ success: false, message: `Insufficient stock for ${product.name}.` });
    const unitPrice = effectivePrice(variant);
    subtotal += unitPrice * line.quantity;
    orderItems.push({ productId: product._id, productName: product.name, productSlug: product.slug, variantId: variant.id, size: `${variant.size} ml`, quantity: line.quantity, unitPrice, image: product.images[0]?.url ?? "" });
  }

  const shippingFee = subtotal >= 2500 ? 0 : 99;
  const total = subtotal + shippingFee;
  const orderNumber = `SNS-${Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const localOrder = await Order.create({ orderNumber, userId: req.auth!.userId, items: orderItems, shippingAddress: input.shippingAddress, subtotal, shippingFee, total, paymentStatus: "pending", status: "pending", statusHistory: [{ status: "pending", note: "Order placed", changedAt: new Date() }], inventoryStatus: "not_reserved" });

  try {
    await reserveOrderInventory(localOrder);
    const rp = client();
    const rpOrder = await rp.orders.create({ amount: Math.round(total * 100), currency: "INR", receipt: orderNumber, notes: { localOrderId: String(localOrder._id), customerId: req.auth!.userId } });
    localOrder.razorpayOrderId = rpOrder.id;
    localOrder.inventoryStatus = "reserved";
    await localOrder.save();
    await createCustomerOrderNotification({ userId: req.auth!.userId, orderId: localOrder._id, orderNumber: localOrder.orderNumber, type: "order_received" });
    return res.status(201).json({ success: true, data: { orderId: rpOrder.id, amount: rpOrder.amount, currency: rpOrder.currency, keyId: env.RAZORPAY_KEY_ID, localOrderId: String(localOrder._id), orderNumber } });
  } catch (error) {
    // If stock was fully reserved but Razorpay order creation failed, compensate it.
    const current = await Order.findById(localOrder._id);
    if (current?.inventoryStatus === "reserved") await releaseOrderInventory(current._id);
    const afterCompensation = await Order.findById(localOrder._id);
    if (afterCompensation?.inventoryStatus === "released") {
      await Order.updateOne({ _id: afterCompensation._id }, { $set: { status: "cancelled", paymentStatus: "failed" }, $push: { statusHistory: { status: "cancelled", note: "Payment order could not be created", changedAt: new Date() } } });
    }
    throw error;
  }
}));

paymentsRouter.post("/razorpay/verify", requireAuth, asyncHandler(async (req, res) => {
  if (!env.ENABLE_RAZORPAY) return res.status(503).json({ success: false, message: "Razorpay payments are not enabled yet." });
  const input = z.object({ razorpay_order_id: z.string().min(1), razorpay_payment_id: z.string().min(1), razorpay_signature: z.string().min(1) }).parse(req.body);
  if (!env.RAZORPAY_KEY_SECRET) return res.status(503).json({ success: false, message: "Payment verification is not configured." });
  const order = await Order.findOne({ razorpayOrderId: input.razorpay_order_id, userId: req.auth!.userId });
  if (!order) return res.status(404).json({ success: false, message: "Pending order not found." });
  const expected = crypto.createHmac("sha256", env.RAZORPAY_KEY_SECRET).update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(input.razorpay_signature, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(400).json({ success: false, message: "Payment signature verification failed." });

  if (order.paymentStatus !== "paid") {
    if (order.inventoryStatus !== "reserved") return res.status(409).json({ success: false, message: "Inventory reservation is not active. Please contact support before retrying payment verification." });
    const paidOrder = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: "pending", inventoryStatus: "reserved" },
      { $set: { paymentStatus: "paid", status: "confirmed", inventoryStatus: "committed", razorpayPaymentId: input.razorpay_payment_id, paidAt: new Date() }, $push: { statusHistory: { status: "confirmed", note: "Payment verified", changedAt: new Date() } } },
      { new: true },
    );
    if (!paidOrder) {
      const latest = await Order.findById(order._id);
      if (latest?.paymentStatus !== "paid") return res.status(409).json({ success: false, message: "Order payment state changed. Please contact support." });
    } else {
      await createCustomerOrderNotification({ userId: paidOrder.userId, orderId: paidOrder._id, orderNumber: paidOrder.orderNumber, type: "order_confirmed" });
    }
  }
  const latestOrder = await Order.findById(order._id);
  return res.json({ success: true, data: { verified: true, paymentId: input.razorpay_payment_id, orderNumber: latestOrder!.orderNumber, orderId: String(latestOrder!._id), total: latestOrder!.total } });
}));
