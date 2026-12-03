import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Review } from "../models/Review.js";
import { Product } from "../models/Product.js";
import { Order } from "../models/Order.js";
import { ReviewReport } from "../models/ReviewReport.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const reviewsRouter = Router();

const reviewInput = z.object({
  productId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(3).max(80),
  comment: z.string().trim().min(2).max(1200),
  photos: z.array(z.string().url().max(1000)).max(4).default([]),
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
  for (const photoUrl of input.photos) {
    let parsed: URL;
    try { parsed = new URL(photoUrl); } catch { return res.status(400).json({ success: false, message: "A review photo URL is invalid." }); }
    if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" || !parsed.pathname.includes(`/scentnsillage/review-photos/${req.auth!.userId}/`)) {
      return res.status(400).json({ success: false, message: "Review photos must be uploaded to your SCENTNSILLAGE review-photo folder." });
    }
  }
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
      photos: input.photos,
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
          photos: review.photos ?? [],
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

// A signed-in customer can mark an approved review helpful or remove their vote.
// Conditional updates keep the count and voter list consistent on standalone MongoDB.
reviewsRouter.post("/:reviewId/helpful", requireAuth, asyncHandler(async (req, res) => {
  const reviewId = String(req.params.reviewId);
  const userId = req.auth!.userId;
  if (!mongoose.Types.ObjectId.isValid(reviewId)) {
    return res.status(404).json({ success: false, message: "Approved review not found." });
  }
  const reviewExists = await Review.findOne({ _id: reviewId, status: "approved" }).select("userId");
  if (!reviewExists) {
    return res.status(404).json({ success: false, message: "Approved review not found." });
  }
  if (String(reviewExists.userId) === userId) {
    return res.status(403).json({ success: false, message: "You cannot vote on your own review." });
  }

  const added = await Review.updateOne(
    { _id: reviewId, status: "approved", helpfulBy: { $ne: userId } },
    { $addToSet: { helpfulBy: userId }, $inc: { helpfulCount: 1 } },
  );

  if (added.modifiedCount === 0) {
    await Review.updateOne(
      { _id: reviewId, status: "approved", helpfulBy: userId },
      { $pull: { helpfulBy: userId }, $inc: { helpfulCount: -1 } },
    );
  }

  const updated = await Review.findOne({ _id: reviewId, status: "approved" })
    .select("helpfulCount helpfulBy")
    .lean();
  if (!updated) return res.status(404).json({ success: false, message: "Approved review not found." });

  const updatedReview = updated as unknown as {
    helpfulCount?: number;
    helpfulBy?: mongoose.Types.ObjectId[];
  };

  res.json({
    success: true,
    data: {
      helpfulCount: updatedReview.helpfulCount ?? 0,
      isHelpful: (updatedReview.helpfulBy ?? []).some(
        (id) => String(id) === userId
      ),
    },
  });
}));


const reportInput = z.object({
  reason: z.enum(["spam", "offensive", "fake", "irrelevant", "conflict_of_interest", "other"]),
  details: z.string().trim().max(500).optional().default(""),
});

// Customers can report an approved review once. Reports never change review visibility automatically.
reviewsRouter.post("/:reviewId/report", requireAuth, asyncHandler(async (req, res) => {
  const reviewId = String(req.params.reviewId);
  if (!mongoose.Types.ObjectId.isValid(reviewId)) return res.status(404).json({ success: false, message: "Review not found." });
  const input = reportInput.parse(req.body);
  const review = await Review.findOne({ _id: reviewId, status: "approved" }).select("_id userId productId");
  if (!review) return res.status(404).json({ success: false, message: "This review is not available for reporting." });
  if (String(review.userId) === req.auth!.userId) return res.status(403).json({ success: false, message: "You cannot report your own review." });
  try {
    const report = await ReviewReport.create({ reviewId: review._id, productId: review.productId, reporterId: req.auth!.userId, reason: input.reason, details: input.details });
    return res.status(201).json({ success: true, data: { report: { id: report.id, status: report.status } } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) return res.status(409).json({ success: false, message: "You have already reported this review." });
    throw error;
  }
}));

reviewsRouter.get("/my-reports", requireAuth, asyncHandler(async (req, res) => {
  const reports = await ReviewReport.find({ reporterId: req.auth!.userId }).populate("productId", "name slug").sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, data: { reports: reports.map((r: any) => ({ id: r._id, reason: r.reason, status: r.status, action: r.action, createdAt: r.createdAt, product: r.productId })) } });
}));
