import { apiRequest } from "@/services/apiClient";
import type { Product } from "@/features/products/types/product.types";

export interface AdminProduct extends Product { _id: string; isActive: boolean; }
export type CollectionMode = "manual" | "automatic" | "hybrid";
export interface AdminCollectionRule { flag?: "isNew" | "isBestseller" | "isFeatured" | "isDiscoverySet"; category?: string; brand?: string; gender?: "men" | "women" | "unisex"; }
export interface AdminCollection { _id: string; title: string; slug: string; description: string; bannerImage: string; mode: CollectionMode; rule: AdminCollectionRule; productIds: string[]; isActive: boolean; sortOrder: number; }
export interface AdminOrder {
  _id: string;
  orderNumber: string;
  total: number;
  status: string;
  paymentMethod: "upi_manual" | "cod" | "razorpay";
  paymentStatus: string;
  trackingNumber?: string;
  shipment?: { courierName?: string; trackingUrl?: string; shippedAt?: string; deliveredAt?: string; updatedAt?: string };
  createdAt: string;
  paidAt?: string;
  codCollection?: { collectedAt?: string; collectedBy?: string; amount?: number };
  refund?: { reference?: string; amount?: number; processedAt?: string; note?: string };
  inventoryStatus?: string;
  userId?: { fullName?: string; email?: string };
}
export interface AdminUpiSubmission {
  _id: string;
  orderId: string | {
    _id: string;
    total: number;
    paymentStatus: string;
    status: string;
    reservationExpiresAt?: string;
    inventoryStatus: string;
    paymentReconciliationStatus?: "not_required" | "required" | "resolved";
    paymentReconciliationReason?: string;
    items?: { productName: string; size?: string; quantity: number; unitPrice: number }[];
  };
  orderNumber: string;
  userId?: { fullName?: string; email?: string; phone?: string };
  utr: string;
  screenshotUrl?: string;
  status: "pending" | "approved" | "rejected";
  rejectionReason?: string;
  createdAt: string;
  reviewedAt?: string;
}
export interface AdminReview {
  _id: string;
  rating: number;
  title: string;
  comment: string;
  photos?: string[];
  photoModerationHistory?: {
    photoUrl: string;
    reason: string;
    changedAt: string;
    changedBy?: { fullName?: string; email?: string };
    cloudinaryDeletionStatus?: "pending" | "deleted" | "failed";
  }[];
  status: "pending" | "approved" | "rejected" | "hidden";
  createdAt: string;
  moderationHistory?: { status: string; note?: string; changedAt: string; changedBy?: { fullName?: string; email?: string } }[];
  storeReply?: { message: string; repliedAt: string; repliedBy?: { fullName?: string; email?: string } };
  replyHistory?: { action: "saved" | "removed"; message?: string; changedAt: string; changedBy?: { fullName?: string; email?: string } }[];
  userId?: { fullName?: string; email?: string };
  productId?: { name?: string; brand?: string };
}
export interface AdminReviewStats { total: number; pending: number; approved: number; rejected: number; hidden: number; averageRating: number; approvedCount: number; ratingBreakdown: Record<number, number>; }

export interface ReviewAnalytics {
  range: string; generatedAt: string;
  summary: { totalReviews: number; approvedReviews: number; pendingReviews: number; averageRating: number; approvalRate: number; helpfulVotes: number };
  statusCounts: Record<string, number>; ratingBreakdown: Record<number, number>;
  monthlyTrend: { year: number; month: number; submitted: number; averageRating: number }[];
  topProducts: { productId: string; name?: string; brand?: string; reviewCount: number; averageRating: number }[];
  helpfulReviews: { _id: string; rating: number; title: string; comment: string; helpfulCount: number; productId?: { name?: string; brand?: string } }[];
  reportBreakdown: Record<string, Record<string, number>>;
  quality: { approvedReviews: number; averageCommentWords: number; detailedReviews: number; detailedReviewRate: number; sentiment: { positive: number; neutral: number; negative: number } };
  monthlyRatingTrend: { year: number; month: number; reviews: number; averageRating: number }[];
  photoInsights: {
    approvedPhotos: number; reviewsWithPhotos: number; removalOutcomes: Record<string, number>;
    monthlyTrend: { year: number; month: number; photoReviews: number; photos: number }[];
    topProducts: { productId: string; name?: string; brand?: string; reviewCount: number; photoReviewCount: number; photoParticipationRate: number }[];
  };
  negativeFeedbackProducts: { productId: string; name?: string; brand?: string; negativeReviews: number; averageRating: number }[];
}

export interface AdminReviewActivityEvent {
  id: string; type: "moderation" | "response" | "photo" | "report"; action: string;
  reviewId: string; reviewTitle: string; rating?: number; productName: string;
  adminName: string; occurredAt: string; detail: string;
}

export interface AdminCustomer { _id: string; fullName: string; email: string; phone?: string; isActive: boolean; createdAt: string; }

export interface AdminReturnRequest {
  _id: string;
  orderId: string | { _id: string; orderNumber: string; status: string; paymentMethod: string; paymentStatus: string; total: number; shippingAddress?: Record<string, string>; shipment?: { courierName?: string; trackingNumber?: string } };
  orderNumber: string;
  userId?: { _id?: string; fullName?: string; email?: string; phone?: string };
  requestType: "return" | "exchange";
  reason: "changed_mind" | "damaged_defective" | "wrong_item" | "other";
  condition: "sealed_unopened" | "opened_used" | "damaged_package";
  description: string;
  items: { orderItemIndex: number; productName: string; size?: string; quantity: number; unitPrice: number; image?: string }[];
  evidenceImages: string[];
  status: "submitted" | "under_review" | "approved" | "rejected" | "return_shipped" | "received" | "exchange_shipped" | "completed";
  deliveredAt: string;
  requestedAt: string;
  createdAt: string;
  adminNote?: string;
  reviewedAt?: string;
  reviewHistory?: { status: string; note?: string; changedAt: string; changedBy?: { fullName?: string; email?: string } }[];
  settlement?: {
    outcome?: "refund" | "exchange"; state?: "processing" | "completed" | "failed"; refundReference?: string;
    refundAmount?: number; shippingRefund?: number; courierName?: string; trackingNumber?: string; trackingUrl?: string;
    shippedAt?: string; deliveredAt?: string; note?: string;
    replacementItems?: { productId: string; variantId: string; productName: string; size?: string; quantity: number; unitPrice: number }[];
  };
}
export interface DashboardStats { products: number; orders: number; customers: number; revenue: number; pendingReviews: number; recentOrders: AdminOrder[]; }
interface ApiResult<T> { success: boolean; data: T; }
export interface CloudinarySignature { cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string; }

export const adminService = {
  dashboard: () => apiRequest<ApiResult<DashboardStats>>("/admin/dashboard"),
  products: (search = "", limit = 20) => apiRequest<ApiResult<{ products: AdminProduct[]; pagination: { page: number; pages: number; total: number } }>>(`/admin/products?search=${encodeURIComponent(search)}&limit=${limit}`),
  saveProduct: (data: Record<string, unknown>, id?: string) => apiRequest<ApiResult<{ product: AdminProduct }>>(id ? `/admin/products/${encodeURIComponent(id)}` : "/admin/products", { method: id ? "PATCH" : "POST", body: data }),
  deactivateProduct: (id: string) => apiRequest<ApiResult<{ product: AdminProduct }>>(`/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" }),
  collections: () => apiRequest<ApiResult<{ collections: AdminCollection[] }>>("/admin/collections"),
  saveCollection: (data: Omit<AdminCollection, "_id">, id?: string) => apiRequest<ApiResult<{ collection: AdminCollection }>>(id ? `/admin/collections/${encodeURIComponent(id)}` : "/admin/collections", { method: id ? "PATCH" : "POST", body: data }),
  deleteCollection: (id: string) => apiRequest<ApiResult<{ collection: AdminCollection }>>(`/admin/collections/${encodeURIComponent(id)}`, { method: "DELETE" }),
  cloudinarySignature: () => apiRequest<ApiResult<CloudinarySignature>>("/admin/uploads/signature", { method: "POST" }),
  orders: () => apiRequest<ApiResult<{ orders: AdminOrder[] }>>("/admin/orders"),
  updateOrder: (id: string, status: string, trackingNumber: string, courierName: string, trackingUrl: string) => apiRequest<ApiResult<{ order: AdminOrder }>>(`/admin/orders/${id}/status`, { method: "PATCH", body: { status, trackingNumber, courierName, trackingUrl } }),
  refundAndCancelOrder: (id: string, refundReference: string, refundAmount: number, reason?: string) => apiRequest<ApiResult<{ order: AdminOrder }>>(`/admin/orders/${encodeURIComponent(id)}/refund-and-cancel`, { method: "PATCH", body: { confirmRefundProcessed: true, refundReference, refundAmount, reason } }),
  markCodPaid: (id: string) => apiRequest<ApiResult<{ order: AdminOrder }>>(`/admin/orders/${encodeURIComponent(id)}/cod-collection`, { method: "PATCH", body: { confirmCollection: true } }),
  upiSubmissions: (status: "pending" | "approved" | "rejected") => apiRequest<ApiResult<{ submissions: AdminUpiSubmission[] }>>(`/admin/upi-submissions?status=${status}`),
  reviewUpiSubmission: (id: string, decision: "approve" | "reject", rejectionReason?: string) => apiRequest<ApiResult<{ submission: AdminUpiSubmission }>>(`/admin/upi-submissions/${encodeURIComponent(id)}/review`, { method: "PATCH", body: { decision, rejectionReason } }),
  reviews: (params: { status?: string; rating?: number | ""; search?: string; sort?: string; page?: number; limit?: number } = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
    return apiRequest<ApiResult<{ reviews: AdminReview[]; pagination: { page: number; pages: number; total: number }; stats: AdminReviewStats }>>(`/admin/reviews?${query.toString()}`);
  },
  moderateReview: (id: string, status: "approved" | "rejected" | "hidden", note = "") => apiRequest<ApiResult<{ review: AdminReview }>>(`/admin/reviews/${encodeURIComponent(id)}`, { method: "PATCH", body: { status, note } }),
  replyToReview: (id: string, payload: { action: "save"; message: string } | { action: "remove" }) =>
    apiRequest<ApiResult<{ review: AdminReview }>>(`/admin/reviews/${encodeURIComponent(id)}/reply`, { method: "PATCH", body: payload }),
  removeReviewPhoto: (id: string, photoUrl: string, reason: string) =>
    apiRequest<ApiResult<{ review: AdminReview; photoRemoved: boolean; cloudinaryDeleted: boolean; warning?: string }>>(
      `/admin/reviews/${encodeURIComponent(id)}/photos/remove`,
      { method: "PATCH", body: { photoUrl, reason } },
    ),
  reviewReports: (status = "pending") => apiRequest<ApiResult<{ reports: any[]; pagination: { page: number; pages: number; total: number }; stats: Record<string, number> }>>(`/admin/review-reports?status=${encodeURIComponent(status)}`),
  reviewAnalytics: (range: "30" | "90" | "365" | "all" = "30") => apiRequest<ApiResult<ReviewAnalytics>>(`/admin/review-analytics?range=${range}`),
  reviewActivity: (params: { range?: "30" | "90" | "365" | "all"; type?: "all" | "moderation" | "response" | "photo" | "report"; search?: string; page?: number; limit?: number } = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
    return apiRequest<ApiResult<{ events: AdminReviewActivityEvent[]; pagination: { page: number; pages: number; total: number; limit: number }; range: string; type: string; generatedAt: string; sourceLimitReached: boolean }>>(`/admin/review-activity?${query.toString()}`);
  },
  exportReviewActivity: async (params: { range?: "30" | "90" | "365" | "all"; type?: "all" | "moderation" | "response" | "photo" | "report"; search?: string } = {}) => {
    const query = new URLSearchParams({ format: "csv" });
    Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
    const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";
    const request = () => fetch(`${baseUrl}/admin/review-activity?${query.toString()}`, { credentials: "include", headers: { Accept: "text/csv" } });
    let response = await request();
    if (response.status === 401) {
      await apiRequest<ApiResult<unknown>>("/auth/refresh", { method: "POST" });
      response = await request();
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      throw new Error(payload?.message || "Unable to export review activity. Please try again.");
    }
    return { blob: await response.blob(), sourceLimitReached: response.headers.get("X-Source-Limit-Reached") === "true" };
  },
  reviewReportAction: (id: string, decision: "under_review" | "dismiss" | "hide" | "reject", adminNote: string) => apiRequest<ApiResult<{ report: any }>>(`/admin/review-reports/${encodeURIComponent(id)}`, { method: "PATCH", body: { decision, adminNote } }),
  customers: (search = "") => apiRequest<ApiResult<{ customers: AdminCustomer[] }>>(`/admin/customers?search=${encodeURIComponent(search)}`),
  returnRequests: (status?: AdminReturnRequest["status"]) => apiRequest<ApiResult<{ requests: AdminReturnRequest[]; pagination: { page: number; pages: number; total: number } }>>(`/admin/returns${status ? `?status=${status}` : ""}`),
  reviewReturnRequest: (id: string, decision: "under_review" | "approve" | "reject", adminNote: string) => apiRequest<ApiResult<{ returnRequest: AdminReturnRequest }>>(`/admin/returns/${encodeURIComponent(id)}/review`, { method: "PATCH", body: { decision, adminNote } }),
  receiveReturn: (id: string, inspectionNote: string) => apiRequest<ApiResult<{ returnRequest: AdminReturnRequest }>>(`/admin/returns/${encodeURIComponent(id)}/receive`, { method: "PATCH", body: { inspectionNote } }),
  processReturnRefund: (id: string, payload: { confirmRefundProcessed: true; refundReference: string; acceptedItems: { orderItemIndex: number; acceptedQuantity: number; restockQuantity: number }[]; adminNote: string }) => apiRequest<ApiResult<{ returnRequest: AdminReturnRequest; refundAmount: number; shippingRefund: number }>>(`/admin/returns/${encodeURIComponent(id)}/refund`, { method: "PATCH", body: payload }),
  dispatchExchange: (id: string, payload: { acceptedItems: { orderItemIndex: number; acceptedQuantity: number; restockQuantity: number }[]; replacementItems: { productId: string; variantId: string; quantity: number }[]; courierName: string; trackingNumber: string; trackingUrl?: string; adminNote: string }) => apiRequest<ApiResult<{ returnRequest: AdminReturnRequest }>>(`/admin/returns/${encodeURIComponent(id)}/exchange-dispatch`, { method: "PATCH", body: payload }),
  markExchangeDelivered: (id: string, deliveryNote: string) => apiRequest<ApiResult<{ returnRequest: AdminReturnRequest }>>(`/admin/returns/${encodeURIComponent(id)}/exchange-delivered`, { method: "PATCH", body: { deliveryNote } })
};
