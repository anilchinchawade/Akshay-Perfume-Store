import { Order } from "../models/Order.js";
import { Product } from "../models/Product.js";
import { ManualPaymentSubmission } from "../models/ManualPaymentSubmission.js";
import { createCustomerOrderNotification } from "./customerNotifications.js";

type CancellationActor = { userId: string; isAdmin?: boolean };
const cancellableStatuses = ["pending", "confirmed", "processing"];

/**
 * Complete an inventory compensation started by a cancellation/refund.
 * Each stock increment and its idempotency key are written to the same Product
 * document, so this remains safe on standalone MongoDB and after process restarts.
 */
export async function completeCancellationInventoryRelease(orderId: unknown): Promise<void> {
  const order: any = await Order.findById(orderId).select("items inventoryStatus cancellationInventoryReleaseVersion").lean().exec();
  if (!order) throw new Error("Order not found while completing cancellation inventory release.");
  if (order.inventoryStatus === "released") return;
  if (order.inventoryStatus !== "releasing" || order.cancellationInventoryReleaseVersion !== 1) {
    throw new Error("Cancellation inventory state is not safely recoverable. Admin stock reconciliation is required.");
  }

  for (let index = 0; index < order.items.length; index += 1) {
    const line = order.items[index];
    const operationKey = `cancel-release:${String(orderId)}:${index}`;
    const result = await Product.updateOne(
      { _id: line.productId, inventoryOperationKeys: { $ne: operationKey }, variants: { $elemMatch: { id: line.variantId } } },
      { $inc: { "variants.$.stock": line.quantity }, $addToSet: { inventoryOperationKeys: operationKey } },
    );
    if (result.modifiedCount !== 1) {
      const product: any = await Product.findById(line.productId).select("inventoryOperationKeys variants.id").lean();
      const alreadyRestored = product?.inventoryOperationKeys?.includes(operationKey);
      const variantExists = product?.variants?.some((variant: any) => variant.id === line.variantId);
      if (!alreadyRestored || !variantExists) {
        throw new Error(`Could not safely restore stock for ${line.productName} (${line.variantId}). Order remains in cancellation reconciliation.`);
      }
    }
  }

  const finalized = await Order.updateOne(
    { _id: orderId, status: "cancelled", inventoryStatus: "releasing", cancellationInventoryReleaseVersion: 1 },
    { $set: { inventoryStatus: "released" } },
  );
  if (finalized.modifiedCount !== 1) {
    const latest: any = await Order.findById(orderId).select("inventoryStatus").lean();
    if (latest?.inventoryStatus !== "released") throw new Error("Stock was restored but cancellation finalization needs admin reconciliation.");
  }
}

/** Cancel an unpaid, pre-dispatch order. UPI submissions/reconciliation are protected. */
export async function cancelUnpaidOrder(orderId: string, actor: CancellationActor, reason: string, ownerId?: string) {
  const current: any = await Order.findById(orderId);
  if (!current || (ownerId && String(current.userId) !== ownerId)) return { kind: "not_found" as const };
  if (current.status === "cancelled") {
    if (current.inventoryStatus === "releasing" && current.cancellationInventoryReleaseVersion === 1) {
      await completeCancellationInventoryRelease(current._id);
      const recovered = await Order.findById(current._id);
      return { kind: "cancelled" as const, order: recovered, recovered: true };
    }
    if (current.inventoryStatus === "released") return { kind: "cancelled" as const, order: current, recovered: false };
    return { kind: "conflict" as const, message: "This order is already cancelled but its inventory state needs admin reconciliation." };
  }
  if (!cancellableStatuses.includes(current.status)) return { kind: "conflict" as const, message: "Only orders that have not been dispatched can be cancelled." };
  if (current.paymentStatus !== "pending") return { kind: "conflict" as const, message: "Only unpaid orders can use the cancellation flow. Paid orders require the refund workflow." };
  if (!["reserved", "not_reserved"].includes(current.inventoryStatus)) return { kind: "conflict" as const, message: "Inventory is committed, releasing, or otherwise unavailable. Admin reconciliation is required; do not retry blindly." };

  if (current.paymentMethod === "upi_manual") {
    const hasSubmission = await ManualPaymentSubmission.exists({ orderId: current._id });
    if (hasSubmission || current.paymentDetails?.utr || current.paymentDetails?.verificationStatus === "pending" || current.paymentReconciliationStatus === "required") {
      return { kind: "conflict" as const, message: "UPI details have been submitted or require reconciliation. Verify the bank/UPI account before cancelling this order." };
    }
  }
  if (current.paymentMethod === "razorpay" && current.razorpayPaymentId) {
    return { kind: "conflict" as const, message: "A payment reference exists. Verify the payment and use the refund workflow if funds were captured." };
  }

  const reserved = current.inventoryStatus === "reserved";
  const filter: Record<string, unknown> = {
    _id: current._id,
    status: { $in: cancellableStatuses },
    paymentStatus: "pending",
    inventoryStatus: current.inventoryStatus,
  };
  if (ownerId) filter.userId = ownerId;
  if (current.paymentMethod === "upi_manual") {
    filter["paymentDetails.verificationStatus"] = { $ne: "pending" };
    filter["paymentDetails.utr"] = { $in: [null, ""] };
    filter.paymentReconciliationStatus = { $ne: "required" };
  }
  if (current.paymentMethod === "razorpay") filter.razorpayPaymentId = { $in: [null, ""] };

  const now = new Date();
  const updated = await Order.findOneAndUpdate(
    filter,
    { $set: {
      status: "cancelled",
      inventoryStatus: reserved ? "releasing" : "released",
      ...(reserved ? { cancellationInventoryReleaseVersion: 1 } : {}),
      cancellationReason: reason,
      cancelledAt: now,
      cancelledBy: actor.userId,
    }, $push: { statusHistory: { status: "cancelled", note: reason, changedAt: now, changedBy: actor.userId } } },
    { new: true },
  );
  if (!updated) return { kind: "conflict" as const, message: "The order or payment state changed while cancellation was being processed. Refresh and review the order." };
  if (reserved) await completeCancellationInventoryRelease(updated._id);
  await createCustomerOrderNotification({ userId: updated.userId, orderId: updated._id, orderNumber: updated.orderNumber, type: "order_cancelled" });
  const finalOrder = await Order.findById(updated._id);
  return { kind: "cancelled" as const, order: finalOrder, recovered: false };
}

/** Record a refund that has already been processed externally, then restore stock. */
export async function refundAndCancelOrder(orderId: string, actorId: string, refundReference: string, refundAmount: number, reason: string) {
  const current: any = await Order.findById(orderId);
  if (!current) return { kind: "not_found" as const };
  if (current.paymentStatus === "refunded" && current.status === "cancelled") {
    if (current.refund?.reference !== refundReference) return { kind: "conflict" as const, message: "This order already has a refund recorded with a different reference." };
    if (current.inventoryStatus === "releasing" && current.cancellationInventoryReleaseVersion === 1) await completeCancellationInventoryRelease(current._id);
    const recovered = await Order.findById(current._id);
    return { kind: "refunded" as const, order: recovered, recovered: true };
  }
  if (!cancellableStatuses.includes(current.status)) return { kind: "conflict" as const, message: "Shipped or delivered orders cannot use ordinary cancellation/refund. Use a return workflow." };
  if (current.paymentStatus !== "paid") return { kind: "conflict" as const, message: "Only a paid order can be recorded as refunded." };
  if (!["upi_manual", "razorpay"].includes(current.paymentMethod)) return { kind: "conflict" as const, message: "COD orders cannot use this pre-dispatch refund endpoint." };
  if (current.inventoryStatus !== "committed") return { kind: "conflict" as const, message: "Inventory is not in the expected committed state. Admin reconciliation is required before refund cancellation." };
  if (Math.abs(Number(current.total) - refundAmount) > 0.01) return { kind: "conflict" as const, message: `Full cancellation requires a refund of exactly ₹${Number(current.total).toFixed(2)}.` };

  const now = new Date();
  const updated = await Order.findOneAndUpdate(
    { _id: current._id, status: { $in: cancellableStatuses }, paymentStatus: "paid", paymentMethod: current.paymentMethod, inventoryStatus: "committed" },
    { $set: {
      paymentStatus: "refunded",
      status: "cancelled",
      inventoryStatus: "releasing",
      cancellationInventoryReleaseVersion: 1,
      cancellationReason: reason,
      cancelledAt: now,
      cancelledBy: actorId,
      refund: { reference: refundReference, amount: refundAmount, processedAt: now, processedBy: actorId, note: reason },
    }, $push: { statusHistory: { status: "cancelled", note: `Refund ${refundReference} recorded; order cancelled`, changedAt: now, changedBy: actorId } } },
    { new: true, runValidators: true },
  );
  if (!updated) return { kind: "conflict" as const, message: "The order changed while the refund was being recorded. Refresh and verify the actual refund before retrying." };
  await completeCancellationInventoryRelease(updated._id);
  await createCustomerOrderNotification({ userId: updated.userId, orderId: updated._id, orderNumber: updated.orderNumber, type: "order_cancelled" });
  const finalOrder = await Order.findById(updated._id);
  return { kind: "refunded" as const, order: finalOrder, recovered: false };
}
