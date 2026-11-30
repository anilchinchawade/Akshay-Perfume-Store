import type { Types } from "mongoose";
import { Notification } from "../models/Notification.js";

type NotificationEvent = "order_received" | "order_confirmed" | "order_shipped" | "order_delivered" | "order_cancelled" | "return_request_submitted" | "return_request_received";

const copy: Record<NotificationEvent, (orderNumber: string, courierName?: string, trackingNumber?: string) => { title: string; message: string }> = {
  order_received: (number) => ({ title: "We received your order", message: `Your order ${number} has been placed successfully. We will keep you updated as it progresses.` }),
  order_confirmed: (number) => ({ title: "Your order is confirmed", message: `Good news! Your order ${number} is confirmed and is being prepared.` }),
  order_shipped: (number, courier, tracking) => ({ title: "Your order is on its way", message: `Order ${number} has been dispatched${courier ? ` via ${courier}` : ""}${tracking ? `. Tracking/AWB: ${tracking}` : ""}.` }),
  order_delivered: (number) => ({ title: "Your order has been delivered", message: `Order ${number} is marked as delivered. We hope you enjoy your fragrance!` }),
  order_cancelled: (number) => ({ title: "Your order has been cancelled", message: `Order ${number} has been cancelled. If a refund was processed, allow the bank or UPI provider time to reflect it.` }),
  return_request_submitted: (number) => ({ title: "Return or exchange request received", message: `We received your return or exchange request for order ${number}. Our team will review the product condition and request details.` }),
  return_request_received: (number) => ({ title: "We received your returned parcel", message: `The returned parcel for order ${number} has been received and recorded. Our team will proceed with the approved refund or exchange.` }),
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
      link: input.type.startsWith("return_") ? `/account/orders/${String(input.orderId)}#return-tracking` : `/account/orders/${String(input.orderId)}`,
      dedupeKey: `${String(input.orderId)}:${input.type}`,
    } },
      { upsert: true },
    );
  } catch (error) {
    // Notification delivery must never roll back or fail an order/payment action.
    console.error("Customer notification could not be persisted:", error);
  }
}


export async function createCustomerReturnNotification(input: {
  userId: Types.ObjectId | string;
  orderId: Types.ObjectId | string;
  orderNumber: string;
  returnRequestId: Types.ObjectId | string;
  event: "under_review" | "approved" | "rejected";
  note?: string;
}) {
  const content = input.event === "under_review"
    ? { title: "Your return request is under review", message: `Our team has started reviewing your request for order ${input.orderNumber}.` }
    : input.event === "approved"
      ? { title: "Your return or exchange request is approved", message: `Your request for order ${input.orderNumber} has been approved. Our team will share the next return instructions.` }
      : { title: "Your return or exchange request was not approved", message: `Your request for order ${input.orderNumber} was not approved.${input.note ? ` Reason: ${input.note}` : " Please contact the store if you need clarification."}` };
  const dedupeKey = `return:${String(input.returnRequestId)}:${input.event}`;
  try {
    await Notification.updateOne(
      { dedupeKey },
      { $setOnInsert: {
        userId: input.userId,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        type: `return_request_${input.event}`,
        title: content.title,
        message: content.message,
        link: `/account/orders/${String(input.orderId)}#return-tracking`,
        dedupeKey,
      } },
      { upsert: true },
    );
  } catch (error) {
    console.error("Return request notification could not be persisted:", error);
  }
}

export async function createCustomerReturnSettlementNotification(input: {
  userId: Types.ObjectId | string;
  orderId: Types.ObjectId | string;
  orderNumber: string;
  returnRequestId: Types.ObjectId | string;
  event: "refunded" | "exchange_shipped" | "exchange_delivered";
  amount?: number;
  reference?: string;
  trackingNumber?: string;
}) {
  const content = input.event === "refunded"
    ? { title: "Your return refund has been processed", message: `A refund of ₹${Number(input.amount || 0).toFixed(2)} for order ${input.orderNumber} has been recorded${input.reference ? `. Reference: ${input.reference}` : ""}.` }
    : input.event === "exchange_shipped"
      ? { title: "Your exchange replacement is on its way", message: `The replacement for order ${input.orderNumber} has been dispatched${input.trackingNumber ? `. Tracking/AWB: ${input.trackingNumber}` : ""}.` }
      : { title: "Your exchange replacement was delivered", message: `The replacement for order ${input.orderNumber} is marked as delivered.` };
  const dedupeKey = `return:${String(input.returnRequestId)}:${input.event}`;
  try {
    await Notification.updateOne(
      { dedupeKey },
      { $setOnInsert: {
        userId: input.userId, orderId: input.orderId, orderNumber: input.orderNumber,
        type: input.event === "refunded" ? "return_request_refunded" : input.event === "exchange_shipped" ? "return_exchange_shipped" : "return_exchange_delivered",
        title: content.title, message: content.message,
        link: `/account/orders/${String(input.orderId)}#return-tracking`, dedupeKey,
      } },
      { upsert: true },
    );
  } catch (error) {
    console.error("Return settlement notification could not be persisted:", error);
  }
}
