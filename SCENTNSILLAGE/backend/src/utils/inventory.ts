import { Product } from "../models/Product.js";
import { Order } from "../models/Order.js";

type InventoryLine = { productId: unknown; variantId: string; quantity: number; productName: string };

/**
 * Reserve stock with conditional single-document updates. This retains the existing
 * standalone-MongoDB saga design. A failed multi-line reservation is compensated.
 */
export async function reserveOrderInventory(order: any): Promise<void> {
  const claimed = await Order.updateOne(
    { _id: order._id, inventoryStatus: "not_reserved" },
    { $set: { inventoryStatus: "reserving" } },
  );
  if (claimed.modifiedCount !== 1) throw new Error("Order inventory reservation has already started.");

  const reserved: InventoryLine[] = [];
  try {
    for (const line of order.items as InventoryLine[]) {
      const result = await Product.updateOne(
        { _id: line.productId, variants: { $elemMatch: { id: line.variantId, stock: { $gte: line.quantity } } } },
        { $inc: { "variants.$.stock": -line.quantity } },
      );
      if (result.modifiedCount !== 1) throw new Error(`Insufficient stock for ${line.productName}.`);
      reserved.push(line);
    }
    const completed = await Order.updateOne(
      { _id: order._id, inventoryStatus: "reserving" },
      { $set: { inventoryStatus: "reserved" } },
    );
    if (completed.modifiedCount !== 1) throw new Error("Could not finalize inventory reservation.");
  } catch (error) {
    let compensationFailed = false;
    for (let index = reserved.length - 1; index >= 0; index -= 1) {
      const line = reserved[index];
      try {
        const restored = await Product.updateOne(
          { _id: line.productId, "variants.id": line.variantId },
          { $inc: { "variants.$.stock": line.quantity } },
        );
        if (restored.modifiedCount !== 1) compensationFailed = true;
      } catch { compensationFailed = true; }
    }
    await Order.updateOne(
      { _id: order._id },
      { $set: { inventoryStatus: compensationFailed ? "releasing" : "released" } },
    );
    if (compensationFailed) throw new Error("Stock reservation failed and compensation was incomplete. Admin reconciliation is required.");
    throw error;
  }
}

/**
 * Idempotent stock release for standalone MongoDB.
 * Each product's stock increment and release key are committed atomically in the
 * same Product document. If the process crashes after incrementing a line, a retry
 * sees the key and will not increment that line twice.
 */
export async function releaseOrderInventory(orderId: unknown): Promise<boolean> {
  let order = await Order.findOneAndUpdate(
    { _id: orderId, inventoryStatus: "reserved", paymentStatus: { $ne: "paid" } },
    { $set: { inventoryStatus: "releasing", inventoryReleaseVersion: 2 } },
    { new: true },
  );
  if (!order) {
    const current: any = await Order.findById(orderId).select("inventoryStatus inventoryReleaseVersion paymentStatus").lean();
    if (current?.inventoryStatus === "released") return false;
    if (current?.paymentStatus === "paid") throw new Error("Paid order stock cannot be released through reservation expiry.");
    if (current?.inventoryStatus === "committed") throw new Error("Committed inventory cannot be released through reservation expiry.");
    if (current?.inventoryStatus === "releasing" && current?.inventoryReleaseVersion === 2) {
      // Safe recovery of a release started by this version of the idempotent algorithm.
      order = await Order.findById(orderId);
    } else if (current?.inventoryStatus === "releasing") {
      // Older code had no per-product operation markers. Its partial progress cannot
      // be inferred safely, so never retry it automatically and risk double-restocking.
      throw new Error("Legacy order is stuck in releasing state without an idempotency version. Manual stock reconciliation is required; do not retry automatically.");
    } else {
      return false;
    }
  }
  if (!order) throw new Error("Order disappeared during inventory release recovery.");

  const lines = order.items as InventoryLine[];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const operationKey = `release:${String(order._id)}:${index}`;
    const result = await Product.updateOne(
      {
        _id: line.productId,
        inventoryOperationKeys: { $ne: operationKey },
        variants: { $elemMatch: { id: line.variantId } },
      },
      {
        $inc: { "variants.$.stock": line.quantity },
        $addToSet: { inventoryOperationKeys: operationKey },
      },
    );

    if (result.modifiedCount !== 1) {
      const product: any = await Product.findById(line.productId).select("inventoryOperationKeys variants.id").lean();
      const alreadyRestored = product?.inventoryOperationKeys?.includes(operationKey);
      const variantExists = product?.variants?.some((variant: any) => variant.id === line.variantId);
      if (!alreadyRestored || !variantExists) {
        throw new Error(`Could not safely restore stock for ${line.productName} (${line.variantId}). Order remains in releasing state for admin reconciliation.`);
      }
    }
  }

  const finalized = await Order.updateOne(
    { _id: order._id, inventoryStatus: "releasing", paymentStatus: { $ne: "paid" } },
    { $set: { inventoryStatus: "released" } },
  );
  if (finalized.modifiedCount !== 1) {
    const latest: any = await Order.findById(order._id).select("inventoryStatus paymentStatus").lean().exec();
    if (latest?.inventoryStatus !== "released") throw new Error("Stock was restored but order release finalization needs reconciliation.");
  }
  return true;
}
