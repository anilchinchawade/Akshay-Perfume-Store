import { apiRequest } from "@/services/apiClient";

export interface CheckoutPayload {
  items: { productId: string; variantId: string; quantity: number }[];
  shippingAddress: {
    fullName: string; email: string; phone: string; address: string;
    city: string; state: string; pincode: string;
  };
}
export interface PaymentMethodsResponse {
  success: boolean;
  data: {
    upi: { enabled: boolean; qrImageUrl: string; upiId: string; businessName: string; instructions: string };
    cod: { enabled: boolean; maxOrderAmount: number };
    razorpay: { enabled: boolean };
  };
}
export interface ManualOrderResponse {
  success: boolean;
  data: { orderId: string; orderNumber: string; amount: number; currency: string; paymentMethod: "upi_manual" | "cod"; paymentStatus: string; reservationExpiresAt?: string };
}
export interface UpiSubmissionResponse {
  success: boolean;
  data: { submissionId: string; orderNumber: string; verificationStatus: "pending" };
}
export const paymentService = {
  methods: () => apiRequest<PaymentMethodsResponse>("/payments/methods"),
  createUpiOrder: (payload: CheckoutPayload) => apiRequest<ManualOrderResponse>("/payments/upi/order", { method: "POST", body: payload }),
  submitUpi: (orderId: string, payload: { utr: string; screenshotUrl?: string }) => apiRequest<UpiSubmissionResponse>(`/payments/upi/${encodeURIComponent(orderId)}/submit`, { method: "POST", body: payload }),
  createCodOrder: (payload: CheckoutPayload) => apiRequest<ManualOrderResponse>("/payments/cod/order", { method: "POST", body: payload }),
};
