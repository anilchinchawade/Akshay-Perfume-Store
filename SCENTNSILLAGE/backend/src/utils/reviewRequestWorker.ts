import { Order } from "../models/Order.js";
import { Review } from "../models/Review.js";
import { Notification } from "../models/Notification.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const INITIAL_REQUEST_AFTER_DAYS = 3;
const REMINDER_AFTER_DAYS = 7;
let running = false;

function getDeliveredAt(order: {
  shipment?: { deliveredAt?: Date };
  statusHistory?: Array<{ status: string; changedAt?: Date }>;
}): Date | null {
  if (order.shipment?.deliveredAt) return new Date(order.shipment.deliveredAt);
  const deliveredEntry = [...(order.statusHistory ?? [])].reverse().find((entry) => entry.status === "delivered");
  return deliveredEntry?.changedAt ? new Date(deliveredEntry.changedAt) : null;
}

async function createReviewNotification(input: {
  orderId: unknown;
  userId: unknown;
  orderNumber: string;
  productId: unknown;
  productName: string;
  productSlug?: string;
  type: "review_request" | "review_reminder";
}) {
  const isReminder = input.type === "review_reminder";
  const dedupeKey = `${String(input.orderId)}:${String(input.productId)}:${input.type}`;
  const title = isReminder ? "A friendly reminder to review your fragrance" : "How are you enjoying your fragrance?";
  const message = isReminder
    ? `You recently received ${input.productName} in order ${input.orderNumber}. Share your experience and help other fragrance lovers choose.`
    : `It has been a few days since order ${input.orderNumber} was delivered. Tell us what you think about ${input.productName}.`;
  try {
    await Notification.updateOne(
      { dedupeKey },
      { $setOnInsert: {
        userId: input.userId,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        type: input.type,
        title,
        message,
        link: input.productSlug ? `/products/${input.productSlug}#reviews` : `/account/orders/${String(input.orderId)}`,
        dedupeKey,
      } },
      { upsert: true },
    );
  } catch (error) {
    // Notification failures must never affect order fulfilment or payment state.
    console.error(`[review-request] Could not create ${input.type} for order ${input.orderNumber}:`, error);
  }
}

/**
 * Creates in-app review requests for delivered, paid orders. The unique notification
 * dedupe key makes every scheduled pass safe to repeat on standalone MongoDB.
 */
export async function processReviewRequests(now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const orders = await Order.find({ status: "delivered", paymentStatus: "paid" })
      .sort({ updatedAt: -1 })
      .limit(300)
      .select("_id userId orderNumber items shipment.deliveredAt statusHistory")
      .lean();

    for (const order of orders) {
      const deliveredAt = getDeliveredAt(order as Parameters<typeof getDeliveredAt>[0]);
      if (!deliveredAt || Number.isNaN(deliveredAt.getTime())) continue;
      const ageMs = now.getTime() - deliveredAt.getTime();
      if (ageMs < INITIAL_REQUEST_AFTER_DAYS * DAY_MS) continue;

      const productIds = [...new Map((order.items ?? []).map((item: any) => [String(item.productId), item.productId])).values()];
      if (!productIds.length) continue;
      const reviewed = await Review.find({ userId: order.userId, productId: { $in: productIds } })
        .select("productId")
        .lean();
      const reviewedIds = new Set(reviewed.map((review: any) => String(review.productId)));

      for (const item of order.items ?? []) {
        const productId = String(item.productId);
        if (reviewedIds.has(productId)) continue;
        const notificationInput = {
          orderId: order._id,
          userId: order.userId,
          orderNumber: order.orderNumber,
          productId: item.productId,
          productName: item.productName,
          productSlug: item.productSlug,
        };
        await createReviewNotification({ ...notificationInput, type: "review_request" });
        if (ageMs >= REMINDER_AFTER_DAYS * DAY_MS) {
          await createReviewNotification({ ...notificationInput, type: "review_reminder" });
        }
      }
    }
  } catch (error) {
    console.error("[review-request] Worker pass failed; it will retry on the next run:", error);
  } finally {
    running = false;
  }
}

export function startReviewRequestWorker(intervalMs = 6 * 60 * 60 * 1000): NodeJS.Timeout {
  const timer = setInterval(() => {
    void processReviewRequests().catch((error) => console.error("[review-request] Worker failed:", error));
  }, intervalMs);
  timer.unref();
  void processReviewRequests().catch((error) => console.error("[review-request] Initial run failed:", error));
  return timer;
}
