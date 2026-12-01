import { Router } from "express";
import { Product } from "../models/Product.js";
import { Review } from "../models/Review.js";
import { Collection } from "../models/Collection.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { optionalAuth } from "../middleware/auth.js";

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

  // Public storefront data is restricted to approved reviews. Summary statistics
  // are calculated across ALL approved reviews, not just the current page.
  const approvedFilter = { productId: product._id, status: "approved" };
  const requestedPage = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 5));
  const rating = Number(req.query.rating) || 0;
  const sortBy = String(req.query.sortBy ?? "newest");
  const sortMap: Record<string, SortSpec> = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    highest: { rating: -1, createdAt: -1 },
    lowest: { rating: 1, createdAt: -1 },
    helpful: { helpfulCount: -1, createdAt: -1 },
  };
  const reviewFilter: Record<string, any> = { ...approvedFilter };
  if (rating >= 1 && rating <= 5) reviewFilter.rating = rating;

  const [distributionRows, filteredTotal] = await Promise.all([
    Review.aggregate([
      { $match: approvedFilter },
      { $group: { _id: "$rating", count: { $sum: 1 }, ratingTotal: { $sum: "$rating" } } },
      { $sort: { _id: -1 } },
    ]),
    Review.countDocuments(reviewFilter),
  ]);

  const total = distributionRows.reduce((sum: number, row: any) => sum + row.count, 0);
  const ratingTotal = distributionRows.reduce((sum: number, row: any) => sum + row.ratingTotal, 0);
  const averageRating = total ? ratingTotal / total : 0;
  const ratingDistribution = [5, 4, 3, 2, 1].map(value => {
    const row = distributionRows.find((item: any) => item._id === value);
    const count = row?.count ?? 0;
    return { rating: value, count, percentage: total ? Math.round((count / total) * 100) : 0 };
  });

  const page = Math.min(requestedPage, Math.max(1, Math.ceil(filteredTotal / limit)));
  const reviews = await Review.find(reviewFilter)
    .populate("userId", "fullName")
    .sort(sortMap[sortBy] ?? sortMap.newest)
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();

  res.json({ success: true, data: {
    reviews: reviews.map((review: any) => ({
      id: String(review._id), productId: String(review.productId), productName: "", productSlug: req.params.slug,
      rating: review.rating, title: review.title, comment: review.comment, createdAt: review.createdAt,
      customerName: review.userId?.fullName ?? "Customer",
      helpfulCount: review.helpfulCount ?? 0,
      isHelpful: Boolean(req.auth && (review.helpfulBy ?? []).some((id: any) => String(id) === req.auth!.userId)),
    })),
    averageRating: Number(averageRating.toFixed(1)), total, ratingDistribution,
    pagination: { page, limit, total: filteredTotal, totalPages: Math.ceil(filteredTotal / limit) },
  } });
}));

productsRouter.get("/:slug", asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, isActive: true }).lean();
  if (!product) return res.status(404).json({ success: false, message: "Fragrance not found." });
  res.json({ success: true, data: { product: withEffectivePricing(product) } });
}));
