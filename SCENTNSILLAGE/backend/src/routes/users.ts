import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "../models/User.js";
import { Order } from "../models/Order.js";
import { Review } from "../models/Review.js";
import { Notification } from "../models/Notification.js";
import { cancelUnpaidOrder } from "../utils/orderCancellation.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
export const usersRouter = Router();
usersRouter.use(requireAuth);
usersRouter.get("/me", asyncHandler(async (req, res) => { const user = await User.findById(req.auth!.userId); if (!user) return res.status(404).json({ success: false, message: "Customer not found." }); res.json({ success: true, data: { user: { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone, role: user.role } } }); }));
usersRouter.patch("/me", asyncHandler(async (req, res) => {
    const input = z.object({ fullName: z.string().trim().min(2).max(100), phone: z.string().regex(/^[6-9]\d{9}$/).optional().or(z.literal("")) }).parse(req.body);
    const user = await User.findByIdAndUpdate(req.auth!.userId, { fullName: input.fullName, phone: input.phone || undefined }, { new: true, runValidators: true });
    if (!user) return res.status(404).json({ success: false, message: "Customer not found." });
    res.json({ success: true, data: { user: { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone, role: user.role } } });
}));
// usersRouter.get("/me/orders", asyncHandler(async (req, res) => {
//     const orders = await Order.find({ userId: req.auth!.userId }).sort({ createdAt: -1 }).lean();
//     res.json({ success: true, data: { orders: orders.map(o => ({ id: String(o._id), orderNumber: o.orderNumber, createdAt: o.createdAt, status: o.status, paymentStatus: o.paymentStatus, total: o.total, items: o.items.map(i => ({ productName: i.productName, size: i.size, quantity: i.quantity, image: i.image, productSlug: i.productSlug })), trackingNumber: o.trackingNumber })) } });
// }));

usersRouter.get("/me/orders", asyncHandler(async (req, res) => {
    const orders = await Order.find({
        userId: req.auth!.userId
    })
        .sort({ createdAt: -1 })
        .lean();

    res.json({
        success: true,
        data: {
            orders: orders.map(o => ({
                id: String(o._id),
                orderNumber: o.orderNumber,
                createdAt: o.createdAt,
                status: o.status,
                paymentStatus: o.paymentStatus,
                total: o.total,
                items: o.items.map((i: {
                    productName: string;
                    size?: string;
                    quantity: number;
                    image?: string;
                    productSlug?: string;
                }) => ({
                    productName: i.productName,
                    size: i.size,
                    quantity: i.quantity,
                    image: i.image,
                    productSlug: i.productSlug
                })),
                trackingNumber: o.trackingNumber
            }))
        }
    });
}));



// Customer cancellation is limited to unpaid, pre-dispatch orders. The service
// conditionally claims the order and restores stock using per-product idempotency keys.
usersRouter.post("/me/orders/:id/cancel", asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    if (!mongoose.isValidObjectId(orderId)) return res.status(404).json({ success: false, message: "Order not found." });
    const input = z.object({ reason: z.string().trim().max(300).optional() }).parse(req.body ?? {});
    const current: any = await Order.findOne({ _id: orderId, userId: req.auth!.userId }).select("paymentMethod").lean();
    if (!current) return res.status(404).json({ success: false, message: "Order not found." });
    if (current.paymentMethod !== "cod") {
        return res.status(409).json({ success: false, message: "For UPI or online-payment orders, contact the store so payment status can be checked before cancellation." });
    }
    const result = await cancelUnpaidOrder(orderId, { userId: req.auth!.userId }, input.reason || "Cancelled by customer", req.auth!.userId);
    if (result.kind === "not_found") return res.status(404).json({ success: false, message: "Order not found." });
    if (result.kind === "conflict") return res.status(409).json({ success: false, message: result.message });
    res.json({ success: true, data: { order: result.order, recovered: result.recovered } });
}));

// Customer order detail is strictly owner-scoped; an order ID cannot be used to
// inspect another customer's address, payment references, or order contents.
usersRouter.get("/me/orders/:id", asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ success: false, message: "Order not found." });
    }
    // Order is currently exported from a dynamically registered Mongoose model.
    // Its inferred lean() overload can become a document-or-array union in
    // TypeScript, so narrow the result to the single-document shape returned
    // by findOne() before reading customer order fields.
    type CustomerOrderDetail = {
        _id: mongoose.Types.ObjectId;
        orderNumber: string;
        createdAt: Date;
        updatedAt: Date;
        status: string;
        statusHistory?: Array<{
            status: string;
            note?: string;
            changedAt?: Date;
            changedBy?: mongoose.Types.ObjectId;
        }>;
        paymentMethod: string;
        paymentStatus: string;
        paymentDetails?: {
            utr?: string;
            verificationStatus?: string;
            rejectionReason?: string;
        };
        paymentReconciliationStatus?: string;
        paymentReconciliationReason?: string;
        codCollection?: { collectedAt?: Date; amount?: number };
        refund?: { reference?: string; amount?: number; processedAt?: Date; note?: string };
        cancellationReason?: string; cancelledAt?: Date;
        items: unknown[];
        shippingAddress: unknown;
        subtotal: number;
        shippingFee: number;
        total: number;
        currency: string;
        trackingNumber?: string;
        shipment?: { courierName?: string; trackingUrl?: string; shippedAt?: Date; deliveredAt?: Date; updatedAt?: Date };
    };

    const order = await Order.findOne({
        _id: req.params.id,
        userId: req.auth!.userId
    }).lean().exec() as unknown as CustomerOrderDetail | null;
    if (!order) return res.status(404).json({ success: false, message: "Order not found." });
    const statusHistory = Array.isArray(order.statusHistory) && order.statusHistory.length
        ? order.statusHistory
        : [{ status: "pending", note: "Order placed", changedAt: order.createdAt }];
    res.json({ success: true, data: { order: {
        id: String(order._id), orderNumber: order.orderNumber, createdAt: order.createdAt,
        updatedAt: order.updatedAt, status: order.status, statusHistory,
        paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus,
        paymentDetails: order.paymentMethod === "upi_manual" ? {
            utr: order.paymentDetails?.utr,
            verificationStatus: order.paymentDetails?.verificationStatus,
            rejectionReason: order.paymentDetails?.rejectionReason,
        } : undefined,
        paymentReconciliationStatus: order.paymentReconciliationStatus,
        paymentReconciliationReason: order.paymentReconciliationReason,
        codCollection: order.codCollection?.collectedAt ? { collectedAt: order.codCollection.collectedAt, amount: order.codCollection.amount } : undefined,
        refund: order.refund?.processedAt ? { reference: order.refund.reference, amount: order.refund.amount, processedAt: order.refund.processedAt, note: order.refund.note } : undefined,
        cancellationReason: order.cancellationReason, cancelledAt: order.cancelledAt,
        items: order.items, shippingAddress: order.shippingAddress,
        subtotal: order.subtotal, shippingFee: order.shippingFee, total: order.total,
        currency: order.currency, trackingNumber: order.trackingNumber, shipment: order.shipment,
    } } });
}));


// Customer notifications are always scoped to the authenticated account.
usersRouter.get("/me/notifications", asyncHandler(async (req, res) => {
    const [notifications, unreadCount] = await Promise.all([
        Notification.find({ userId: req.auth!.userId }).sort({ createdAt: -1 }).limit(50).lean(),
        Notification.countDocuments({ userId: req.auth!.userId, readAt: { $exists: false } }),
    ]);
    res.json({ success: true, data: { notifications, unreadCount } });
}));

usersRouter.patch("/me/notifications/read-all", asyncHandler(async (req, res) => {
    await Notification.updateMany({ userId: req.auth!.userId, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
    res.json({ success: true, message: "All notifications marked as read." });
}));

usersRouter.patch("/me/notifications/:id/read", asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: "Notification not found." });
    const notification = await Notification.findOneAndUpdate(
        { _id: req.params.id, userId: req.auth!.userId },
        { $set: { readAt: new Date() } },
        { new: true },
    ).lean();
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    res.json({ success: true, data: { notification } });
}));

usersRouter.get("/me/reviews", asyncHandler(async (req, res) => {
    const reviews = await Review.find({ userId: req.auth!.userId }).populate("productId", "name slug").sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: { reviews: reviews.map((r: any) => ({ id: String(r._id), productId: String(r.productId?._id ?? r.productId), productName: r.productId?.name ?? "Fragrance", productSlug: r.productId?.slug ?? "", rating: r.rating, title: r.title, comment: r.comment, createdAt: r.createdAt, status: r.status })) } });
}));
