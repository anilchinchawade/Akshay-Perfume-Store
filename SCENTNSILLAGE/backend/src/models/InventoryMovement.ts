import mongoose, { Schema } from "mongoose";

const inventoryMovementSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  productPublicId: { type: String, required: true },
  variantId: { type: String, required: true },
  quantityChange: { type: Number, required: true },
  reason: { type: String, required: true },
  performedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  status: { type: String, enum: ["pending", "completed", "failed"], default: "pending", index: true },
  stockAfter: { type: Number, min: 0 },
}, { timestamps: true });

export const InventoryMovement = mongoose.models.InventoryMovement || mongoose.model("InventoryMovement", inventoryMovementSchema);
