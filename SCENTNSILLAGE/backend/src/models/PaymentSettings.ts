import mongoose, { Schema } from "mongoose";

const paymentSettingsSchema = new Schema({
  key: { type: String, required: true, unique: true, default: "primary" },
  upiEnabled: { type: Boolean, default: true },
  upiQrImageUrl: { type: String, default: "" },
  upiId: { type: String, default: "" },
  businessName: { type: String, default: "Scent N Sillage" },
  upiInstructions: { type: String, default: "Scan the QR code and pay the exact order amount. Submit your UTR after payment." },
  codEnabled: { type: Boolean, default: true },
  codMaxOrderAmount: { type: Number, min: 1, default: 5000 },
  reservationMinutes: { type: Number, min: 5, max: 180, default: 30 },
}, { timestamps: true });

export const PaymentSettings = mongoose.models.PaymentSettings || mongoose.model("PaymentSettings", paymentSettingsSchema);
