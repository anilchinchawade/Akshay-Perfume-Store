import type { Types } from "mongoose";
import { Notification } from "../models/Notification.js";

type NotificationEvent = "order_received" | "order_confirmed" | "order_shipped" | "order_delivered" | "order_cancelled";

const copy: Record<NotificationEvent, (orderNumber: string, courierName?: string, trackingNumber?: string) => { title: string; message: string }> = {
  order_received: (number) => ({ title: "We received your order", message: `Your order ${number} has been placed successfully. We will keep you updated as it progresses.` }),
  order_confirmed: (number) => ({ title: "Your order is confirmed", message: `Good news! Your order ${number} is confirmed and is being prepared.` }),
  order_shipped: (number, courier, tracking) => ({ title: "Your order is on its way", message: `Order ${number} has been dispatched${courier ? ` via ${courier}` : ""}${tracking ? `. Tracking/AWB: ${tracking}` : ""}.` }),
  order_delivered: (number) => ({ title: "Your order has been delivered", message: `Order ${number} is marked as delivered. We hope you enjoy your fragrance!` }),
  order_cancelled: (number) => ({ title: "Your order has been cancelled", message: `Order ${number} has been cancelled. If a refund was processed, allow the bank or UPI provider time to reflect it.` }),
};

export async function createCustomerOrderNotification(input: {
  userId: Types.ObjectId | string;
  orderId: Types.ObjectId | string;
  orderNumber: string;
  type: NotificationEvent;
  courierName?: string;
  trackingNumber?: string;
}) {
  const content = copy[input.type](input.orderNumber, input.courierName, input.trackingNumber);
  // A unique event key makes retries safe if a request is repeated after a timeout.
  try {
    await Notification.updateOne(
    { dedupeKey: `${String(input.orderId)}:${input.type}` },
    { $setOnInsert: {
      userId: input.userId, orderId: input.orderId, orderNumber: input.orderNumber,
      type: input.type, title: content.title, message: content.message,
      link: `/account/orders/${String(input.orderId)}`,
      dedupeKey: `${String(input.orderId)}:${input.type}`,
    } },
      { upsert: true },
    );
  } catch (error) {
    // Notification delivery must never roll back or fail an order/payment action.
    console.error("Customer notification could not be persisted:", error);
  }
}
