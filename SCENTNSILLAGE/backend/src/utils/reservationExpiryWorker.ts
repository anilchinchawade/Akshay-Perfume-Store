import { Order } from "../models/Order.js";
import { releaseOrderInventory } from "./inventory.js";

let running = false;

/**
 * Expires unpaid reservations without transactions (standalone MongoDB compatible).
 * COD orders are released automatically. UPI orders are deliberately held and
 * queued for manual payment reconciliation because a customer may have transferred
 * money even if the UTR has not yet been submitted. Never auto-release that stock.
 */
export async function processExpiredReservations(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const expired = await Order.find({
      paymentStatus: "pending",
      reservationExpiresAt: { $lte: now },
      $or: [
        { inventoryStatus: "reserved" },
        { inventoryStatus: "releasing", inventoryReleaseVersion: 2 },
      ],
      status: { $ne: "cancelled" },
    }).sort({ reservationExpiresAt: 1 }).limit(100).select("_id paymentMethod inventoryStatus").lean();

    for (const item of expired) {
      try {
        if (item.paymentMethod === "upi_manual" || item.paymentMethod === "razorpay") {
          await Order.updateOne(
            { _id: item._id, paymentStatus: "pending", inventoryStatus: "reserved" },
            { $set: {
              paymentReconciliationStatus: "required",
              paymentReconciliationReason: "Reservation expired while payment may have been transferred. Verify the business bank/UPI account before approving or releasing stock.",
            } },
          );
          continue;
        }

        if (item.paymentMethod === "cod") {
          await releaseOrderInventory(item._id);
          await Order.updateOne(
            { _id: item._id, paymentStatus: "pending", inventoryStatus: "released" },
            { $set: { status: "cancelled", paymentReconciliationStatus: "resolved", paymentReconciliationReason: "COD reservation expired before dispatch." }, $push: { statusHistory: { status: "cancelled", note: "COD reservation expired before dispatch", changedAt: new Date() } } },
          );
        }
      } catch (error) {
        console.error(`[reservation-expiry] Could not process order ${String(item._id)}; it will be retried safely.`, error);
      }
    }
  } finally {
    running = false;
  }
}

export function startReservationExpiryWorker(intervalMs = 30_000): NodeJS.Timeout {
  const timer = setInterval(() => {
    void processExpiredReservations().catch(error => console.error("[reservation-expiry] Worker failed:", error));
  }, intervalMs);
  timer.unref();
  void processExpiredReservations().catch(error => console.error("[reservation-expiry] Initial run failed:", error));
  return timer;
}
