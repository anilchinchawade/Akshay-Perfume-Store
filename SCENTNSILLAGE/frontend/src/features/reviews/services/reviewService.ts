import { apiRequest } from "@/services/apiClient";

export interface ProductReview {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  rating: number;
  title: string;
  comment: string;
  createdAt: string;
  status: "pending" | "approved" | "rejected";
  helpfulCount?: number;
  isHelpful?: boolean;
}

export type MySubmittedReview = Omit<ProductReview, "status">;

export interface ReviewEligibility {
  eligible: boolean;
  alreadyReviewed: boolean;
  reviewStatus: "pending" | "approved" | "rejected" | null;
  reason: "already_reviewed" | "delivery_and_payment_required" | null;
}

export const reviewService = {
  mine: () => apiRequest<{ success: boolean; data: { reviews: MySubmittedReview[] } }>("/users/me/reviews"),
  create: (payload: { productId: string; rating: number; title: string; comment: string }) =>
    apiRequest<{ success: boolean; data: { review: ProductReview } }>("/reviews", { method: "POST", body: payload }),
  eligibility: (productId: string) =>
    apiRequest<{ success: boolean; data: ReviewEligibility }>(`/reviews/eligibility/${encodeURIComponent(productId)}`),
  report: (reviewId: string, payload: { reason: string; details?: string }) => apiRequest<{ success: boolean; data: { report: { id: string; status: string } } }>(`/reviews/${encodeURIComponent(reviewId)}/report`, { method: "POST", body: payload }),
  myReports: () => apiRequest<{ success: boolean; data: { reports: { id: string; reason: string; status: string; createdAt: string }[] } }>("/reviews/my-reports"),
  markHelpful: (reviewId: string) => apiRequest<{ success: boolean; data: { helpfulCount: number; isHelpful: boolean } }>(`/reviews/${encodeURIComponent(reviewId)}/helpful`, { method: "POST" }),
  forProduct: (slug: string, options: { page?: number; rating?: number; sortBy?: "newest" | "oldest" | "highest" | "lowest" | "helpful" } = {}) => {
    const params = new URLSearchParams();
    if (options.page) params.set("page", String(options.page));
    if (options.rating) params.set("rating", String(options.rating));
    if (options.sortBy) params.set("sortBy", options.sortBy);
    const query = params.toString();
    return apiRequest<{ success: boolean; data: {
      reviews: (ProductReview & { customerName?: string })[];
      averageRating: number;
      total: number;
      ratingDistribution: { rating: number; count: number; percentage: number }[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    } }>(`/products/${encodeURIComponent(slug)}/reviews${query ? `?${query}` : ""}`);
  },
};
