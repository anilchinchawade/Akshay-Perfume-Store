import { Router } from "express";
import { Product } from "../models/Product.js";
import { Review } from "../models/Review.js";
import { Collection } from "../models/Collection.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";

export const productsRouter = Router();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type SortSpec = Record<string, 1 | -1>;

function withEffectivePricing(product: any) {
  const now = new Date();
  return { ...product, variants: (product.variants ?? []).map((variant: any) => {
    const starts = variant.saleStartsAt ? new Date(variant.saleStartsAt) : null;
    const ends = variant.saleEndsAt ? new Date(variant.saleEndsAt) : null;
    const onSale = variant.salePrice != null && Number(variant.salePrice) >= 0 && (!starts || starts <= now) && (!ends || ends >= now) && Number(variant.salePrice) < Number(variant.price);
    const effectivePrice = onSale ? Number(variant.salePrice) : Number(variant.price);
    return { ...variant, effectivePrice, isOnSale: onSale, discountPercent: onSale && variant.price > 0 ? Math.round((1 - effectivePrice / Number(variant.price)) * 100) : 0, availability: variant.stock > 0 ? "in-stock" : "out-of-stock" };
  }) };
}

// Phase 12.7: recommendations inferred from the customer's own approved reviews.
// Ratings 4-5 build positive scent preferences; ratings 1-2 are treated as avoid signals.
productsRouter.get("/recommendations/personalized", requireAuth, asyncHandler(async (req, res) => {
  const userId = req.auth!.userId;
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 8));
  const customerReviews = await Review.find({ userId }).select("productId rating status").lean();
  const reviewedIds = [...new Set(customerReviews.map((review: any) => String(review.productId)))];
  const positiveIds = customerReviews.filter((review: any) => review.status === "approved" && Number(review.rating) >= 4).map((review: any) => review.productId);
  const negativeIds = customerReviews.filter((review: any) => review.status === "approved" && Number(review.rating) <= 2).map((review: any) => review.productId);

  const [positiveProducts, negativeProducts] = await Promise.all([
    positiveIds.length ? Product.find({ _id: { $in: positiveIds }, isActive: true }).select("scentFamily notes gender concentration occasion season").lean() : Promise.resolve([]),
    negativeIds.length ? Product.find({ _id: { $in: negativeIds }, isActive: true }).select("scentFamily notes").lean() : Promise.resolve([]),
  ]);
  const weights = new Map<string, number>();
  const addFeatures = (products: any[], weight: number) => {
    for (const product of products) {
      for (const family of product.scentFamily ?? []) {
        const key = `family:${String(family).toLowerCase()}`;
        weights.set(key, (weights.get(key) ?? 0) + weight);
      }
      for (const note of [...(product.notes?.top ?? []), ...(product.notes?.middle ?? []), ...(product.notes?.base ?? [])]) {
        const key = `note:${String(note).toLowerCase()}`;
        weights.set(key, (weights.get(key) ?? 0) + weight * 0.65);
      }
    }
  };
  addFeatures(positiveProducts as any[], 1);
  addFeatures(negativeProducts as any[], -0.8);

  const hasPreferenceProfile = positiveProducts.length > 0 && [...weights.values()].some(value => value > 0);
  const excludeIds = reviewedIds;
  const candidates = await Product.find({
    isActive: true,
    ...(excludeIds.length ? { _id: { $nin: excludeIds } } : {}),
  }).sort({ rating: -1, popularity: -1, createdAt: -1 }).limit(100).lean();

  const ranked = candidates.map((product: any) => {
    let score = 0;
    const matchedFamilies: string[] = [];
    for (const family of product.scentFamily ?? []) {
      const value = weights.get(`family:${String(family).toLowerCase()}`) ?? 0;
      score += value * 3;
      if (value > 0) matchedFamilies.push(String(family));
    }
    for (const note of [...(product.notes?.top ?? []), ...(product.notes?.middle ?? []), ...(product.notes?.base ?? [])]) {
      score += weights.get(`note:${String(note).toLowerCase()}`) ?? 0;
    }
    score += Math.max(0, Number(product.rating) || 0) * 0.15;
    score += Math.log1p(Math.max(0, Number(product.popularity) || 0)) * 0.05;
    return { product, score, matchedFamilies };
  }).filter((entry: any) => !hasPreferenceProfile || entry.score > 0)
    .sort((a: any, b: any) => b.score - a.score || Number(b.product.rating ?? 0) - Number(a.product.rating ?? 0))
    .slice(0, limit);

  const items = ranked.map((entry: any) => ({
    ...withEffectivePricing(entry.product),
    recommendationReason: hasPreferenceProfile && entry.matchedFamilies.length
      ? `Recommended because you enjoyed ${entry.matchedFamilies.slice(0, 2).join(" and ")} fragrances`
      : hasPreferenceProfile ? "Selected from scent notes in your highly rated reviews" : "Popular fragrances customers are enjoying",
  }));
  res.json({ success: true, data: { items, personalized: hasPreferenceProfile, basedOnReviews: positiveProducts.length, message: hasPreferenceProfile ? "Recommendations are based on your approved 4- and 5-star reviews." : "Rate a few fragrances to receive recommendations tailored to your taste." } });
}));

productsRouter.get("/", asyncHandler(async (req, res) => {
  const q = String(req.query.search ?? "").trim();
  const filter: Record<string, any> = { isActive: true };
  if (q) filter.$text = { $search: q };
  for (const key of ["brand", "gender"]) {
    if (req.query[key]) filter[key] = new RegExp(`^${escapeRegex(String(req.query[key]))}$`, "i");
  }
  if (req.query.scentFamily) filter.scentFamily = { $in: [new RegExp(escapeRegex(String(req.query.scentFamily)), "i")] };
  if (req.query.availability === "in-stock") filter["variants.stock"] = { $gt: 0 };
  if (req.query.minRating) filter.rating = { $gte: Number(req.query.minRating) };
  if (req.query.minPrice || req.query.maxPrice) {
    const prices: Record<string, number> = {};
    if (req.query.minPrice) prices.$gte = Number(req.query.minPrice);
    if (req.query.maxPrice) prices.$lte = Number(req.query.maxPrice);
    filter.variants = { $elemMatch: { price: prices } };
  }
  if (req.query.size) filter["variants.size"] = Number(req.query.size);

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 9));
  const sortMap: Record<string, SortSpec> = {
    featured: { isFeatured: -1, popularity: -1 },
    newest: { createdAt: -1 },
    "price-asc": { "variants.price": 1 },
    "price-desc": { "variants.price": -1 },
    rating: { rating: -1 },
    popularity: { popularity: -1 },
  };
  const sort = sortMap[String(req.query.sortBy)] ?? sortMap.featured;
  const [items, total] = await Promise.all([
    Product.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items: items.map(withEffectivePricing), total, page, limit, totalPages: Math.ceil(total / limit) } });
}));

productsRouter.get("/featured", asyncHandler(async (_req, res) => {
  const items = await Product.find({ isActive: true, isFeatured: true }).sort({ popularity: -1 }).limit(8).lean();
  res.json({ success: true, data: { items: items.map(withEffectivePricing) } });
}));

// Phase 9.2 automatic collections.
productsRouter.get("/collections/:collection", asyncHandler(async (req, res) => {
  const collection = String(req.params.collection);
  const flags: Record<string, string> = { new: "isNew", bestsellers: "isBestseller", featured: "isFeatured", "discovery-sets": "isDiscoverySet" };
  const flag = flags[collection];
  if (!flag) return res.status(404).json({ success: false, message: "Collection not found." });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 8));
  const filter: Record<string, any> = { isActive: true, [flag]: true };
  const collectionSort: SortSpec = collection === "new" ? { createdAt: -1 } : collection === "bestsellers" ? { popularity: -1, rating: -1 } : { popularity: -1, createdAt: -1 };
  const [items, total] = await Promise.all([
    Product.find(filter).sort(collectionSort).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items: items.map(withEffectivePricing), total, page, limit, totalPages: Math.ceil(total / limit) } });
}));

productsRouter.get("/collections/category/:category", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 8));
  const filter = { isActive: true, category: new RegExp(`^${escapeRegex(String(req.params.category))}$`, "i") };
  const [items, total] = await Promise.all([
    Product.find(filter).sort({ popularity: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  res.json({ success: true, data: { items: items.map(withEffectivePricing), total, page, limit, totalPages: Math.ceil(total / limit) } });
}));

// Resolve manual product order and optional automatic rule results.
async function resolveCollectionProducts(collection: any, limit = 8) {
  const manualIds: string[] = (collection.productIds ?? []).map((id: unknown) => String(id));
  const manualFound = manualIds.length ? await Product.find({ _id: { $in: manualIds }, isActive: true }).lean() : [];
  const manualById = new Map(manualFound.map(product => [String(product._id), product]));
  const manualProducts = manualIds.map(id => manualById.get(id)).filter((product): product is (typeof manualFound)[number] => Boolean(product));
  if (collection.mode === "manual") return manualProducts.slice(0, limit);

  const rule = collection.rule ?? {};
  const automaticFilter: Record<string, any> = { isActive: true };
  if (rule.flag) automaticFilter[rule.flag] = true;
  if (rule.category) automaticFilter.category = new RegExp(`^${escapeRegex(String(rule.category))}$`, "i");
  if (rule.brand) automaticFilter.brand = new RegExp(`^${escapeRegex(String(rule.brand))}$`, "i");
  if (rule.gender) automaticFilter.gender = rule.gender;
  if (Object.keys(automaticFilter).length === 1) return manualProducts.slice(0, limit);

  const automaticProducts = await Product.find(automaticFilter)
    .sort({ popularity: -1, createdAt: -1 })
    .limit(limit + manualIds.length)
    .lean();
  if (collection.mode === "automatic") return automaticProducts.slice(0, limit);
  const seen = new Set(manualProducts.map(product => String(product._id)));
  const merged = [...manualProducts, ...automaticProducts.filter(product => !seen.has(String(product._id)))];
  return merged.slice(0, limit);
}

// Public custom collections are separate from /collections/:collection to avoid route conflicts.
productsRouter.get("/custom-collections", asyncHandler(async (_req, res) => {
  const collections = await Collection.find({ isActive: true }).sort({ sortOrder: 1, createdAt: -1 }).lean();
  const results = await Promise.all(collections.map(async collection => ({
    title: collection.title,
    slug: collection.slug,
    description: collection.description,
    bannerImage: collection.bannerImage,
    products: (await resolveCollectionProducts(collection, 8)).map(withEffectivePricing),
  })));
  res.json({ success: true, data: { collections: results } });
}));

productsRouter.get("/custom-collections/:slug", asyncHandler(async (req, res) => {
  // const collection = await Collection.findOne({ slug: req.params.slug, isActive: true }).lean();
  type PublicCollection = {
  title: string;
  slug: string;
  description?: string;
  bannerImage?: string;
  [key: string]: unknown;
};
  const collection = (await Collection.findOne({
  slug: req.params.slug,
  isActive: true,
}).lean().exec()) as PublicCollection | null;
  if (!collection) return res.status(404).json({ success: false, message: "Collection not found." });
  const products = (await resolveCollectionProducts(collection, 48)).map(withEffectivePricing);
  res.json({ success: true, data: { collection: { title: collection.title, slug: collection.slug, description: collection.description, bannerImage: collection.bannerImage, products } } });
}));

productsRouter.get("/slug/:slug", asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, isActive: true }).lean();
  if (!product) return res.status(404).json({ success: false, message: "Fragrance not found." });
  res.json({ success: true, data: { product: withEffectivePricing(product) } });
}));

productsRouter.get("/:slug/reviews", optionalAuth, asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, isActive: true }).select("_id");
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });

  // The rating summary and photo count describe all approved reviews. The
  // selected rating/photo filters affect only the review list and pagination.
  const baseFilter = { productId: product._id, status: "approved" };
  const requestedRating = req.query.rating == null || req.query.rating === "" ? 0 : Number(req.query.rating);
  if (req.query.rating != null && req.query.rating !== "" && (!Number.isInteger(requestedRating) || requestedRating < 1 || requestedRating > 5)) {
    return res.status(400).json({ success: false, message: "Rating filter must be between 1 and 5." });
  }

  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const limit = 5;
  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    highest: { rating: -1, createdAt: -1 },
    lowest: { rating: 1, createdAt: -1 },
    helpful: { helpfulCount: -1, createdAt: -1 },
  };
  const sortBy = String(req.query.sortBy ?? "newest");
  const sort = sortMap[sortBy] ?? sortMap.newest;
  const withPhotos = req.query.withPhotos === "true";
  const filteredFilter: Record<string, any> = { ...baseFilter };
  if (requestedRating) filteredFilter.rating = requestedRating;
  if (withPhotos) filteredFilter.photos = { $exists: true, $ne: [] };

  const [total, ratingCounts, filteredTotal, photoReviewCount, reviews, photoReviews] = await Promise.all([
    Review.countDocuments(baseFilter),
    Review.aggregate([
      { $match: baseFilter },
      { $group: { _id: "$rating", count: { $sum: 1 }, ratingTotal: { $sum: "$rating" } } },
    ]),
    Review.countDocuments(filteredFilter),
    Review.countDocuments({ ...baseFilter, photos: { $exists: true, $ne: [] } }),
    Review.find(filteredFilter)
      .populate("userId", "fullName")
      .select("userId productId rating title comment photos createdAt status helpfulCount helpfulBy storeReply")
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.find({ ...baseFilter, photos: { $exists: true, $ne: [] } })
      .populate("userId", "fullName")
      .select("userId rating title photos createdAt")
      .sort({ createdAt: -1 })
      .limit(12)
      .lean(),
  ]);

  const ratingCountByValue = new Map<number, number>(
    ratingCounts.map((item: { _id: number; count: number }) => [Number(item._id), Number(item.count)]),
  );
  const ratingTotal = ratingCounts.reduce(
    (sum: number, item: { ratingTotal: number }) => sum + Number(item.ratingTotal),
    0,
  );
  const averageRating = total ? ratingTotal / total : 0;
  const ratingDistribution = [5, 4, 3, 2, 1].map(rating => {
    const count = ratingCountByValue.get(rating) ?? 0;
    return { rating, count, percentage: total ? Math.round((count / total) * 100) : 0 };
  });

  const currentUserId = req.auth?.userId;
  const photoGallery = photoReviews.flatMap((review: any) =>
    (review.photos ?? []).map((url: string, index: number) => ({
      id: `${String(review._id)}-${index}`,
      reviewId: String(review._id),
      url,
      reviewTitle: review.title,
      rating: review.rating,
      customerName: review.userId?.fullName ?? "Customer",
      createdAt: review.createdAt,
    })),
  ).slice(0, 12);

  const mappedReviews = reviews.map((review: any) => ({
    id: String(review._id),
    productId: String(review.productId),
    productName: "",
    productSlug: req.params.slug,
    rating: review.rating,
    title: review.title,
    comment: review.comment,
    photos: review.photos ?? [],
    createdAt: review.createdAt,
    status: review.status,
    customerName: review.userId?.fullName ?? "Customer",
    helpfulCount: review.helpfulCount ?? 0,
    // helpfulBy is used only to derive this boolean and is never exposed.
    isHelpful: Boolean(currentUserId && (review.helpfulBy ?? []).some((id: unknown) => String(id) === currentUserId)),
    storeReply: review.storeReply?.message ? {
      message: review.storeReply.message,
      repliedAt: review.storeReply.repliedAt,
      displayName: "Scent N Sillage Team",
    } : null,
  }));

  res.json({
    success: true,
    data: {
      reviews: mappedReviews,
      photoGallery,
      averageRating,
      total,
      photoReviewCount,
      ratingDistribution,
      pagination: {
        page,
        limit,
        total: filteredTotal,
        totalPages: Math.ceil(filteredTotal / limit),
      },
    },
  });
}));

productsRouter.get("/:slug", asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, isActive: true }).lean();
  if (!product) return res.status(404).json({ success: false, message: "Fragrance not found." });
  res.json({ success: true, data: { product: withEffectivePricing(product) } });
}));
