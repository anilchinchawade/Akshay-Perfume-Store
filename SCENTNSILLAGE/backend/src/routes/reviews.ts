import { Router } from "express";
import { z } from "zod";
import { Review } from "../models/Review.js";
import { Product } from "../models/Product.js";
import { Order } from "../models/Order.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const reviewsRouter = Router();

const reviewInput = z.object({
  productId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(3).max(80),
  comment: z.string().trim().min(20).max(1200),
});

/**
 * A review is allowed only after a matching order has been delivered and paid.
 * COD orders become eligible after the delivered-only COD collection endpoint
 * records collection and changes paymentStatus to "paid".
 */
reviewsRouter.get("/eligibility/:productId", requireAuth, asyncHandler(async (req, res) => {
  const product = await Product.findOne({
    id: req.params.productId,
    isActive: true,
  }).select("_id");

  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found." });
  }

  const existingReview = await Review.findOne({
    userId: req.auth!.userId,
    productId: product._id,
  }).select("status");

  if (existingReview) {
    return res.json({
      success: true,
      data: {
        eligible: false,
        alreadyReviewed: true,
        reviewStatus: existingReview.status,
        reason: "already_reviewed",
      },
    });
  }

  const deliveredPaidOrder = await Order.exists({
    userId: req.auth!.userId,
    "items.productId": product._id,
    status: "delivered",
    paymentStatus: "paid",
  });

  res.json({
    success: true,
    data: {
      eligible: Boolean(deliveredPaidOrder),
      alreadyReviewed: false,
      reviewStatus: null,
      reason: deliveredPaidOrder ? null : "delivery_and_payment_required",
    },
  });
}));

reviewsRouter.post("/", requireAuth, asyncHandler(async (req, res) => {
  const input = reviewInput.parse(req.body);
  const product = await Product.findOne({ id: input.productId, isActive: true });

  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found." });
  }

  const existingReview = await Review.exists({
    userId: req.auth!.userId,
    productId: product._id,
  });

  if (existingReview) {
    return res.status(409).json({
      success: false,
      message: "You have already reviewed this fragrance.",
    });
  }

  const deliveredPaidOrder = await Order.exists({
    userId: req.auth!.userId,
    "items.productId": product._id,
    status: "delivered",
    paymentStatus: "paid",
  });

  if (!deliveredPaidOrder) {
    return res.status(403).json({
      success: false,
      message: "You can review this fragrance after your order has been delivered and payment has been completed.",
    });
  }

  try {
    const review = await Review.create({
      userId: req.auth!.userId,
      productId: product._id,
      rating: input.rating,
      title: input.title,
      comment: input.comment,
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      data: {
        review: {
          id: review.id,
          productId: input.productId,
          productName: product.name,
          productSlug: product.slug,
          rating: review.rating,
          title: review.title,
          comment: review.comment,
          createdAt: review.createdAt,
          status: review.status,
        },
      },
    });
  } catch (error) {
    // The unique user/product index is the final protection against two
    // simultaneous submissions creating duplicate reviews.
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this fragrance.",
      });
    }
    throw error;
  }
}));
