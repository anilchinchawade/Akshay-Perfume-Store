import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ShieldCheck, Star, Heart, ThumbsUp } from "lucide-react";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { FragrancePyramid } from "@/features/products/components/FragrancePyramid";
import { ProductCard } from "@/features/products/components/ProductCard";
import { productService } from "@/features/products/services/productService";
import { useAppDispatch } from "@/store/hooks";
import { addItem } from "@/store/slices/cartSlice";
import { toggleWishlist } from "@/store/slices/wishlistSlice";
import { useAppSelector } from "@/store/hooks";
import { products as catalogue } from "@/features/products/data/products";
import { ReviewForm } from "@/features/reviews/components/ReviewForm";
import { reviewService } from "@/features/reviews/services/reviewService";
import { LOW_STOCK_THRESHOLD } from "@/features/products/constants/inventory";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const RECENT_KEY = "scentnsillage-recent-products";

export function ProductDetailPage() {
  const { slug = "" } = useParams();
  const dispatch = useAppDispatch();
  const queryClient = useQueryClient();
  const authStatus = useAppSelector(state => state.auth.status);
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [selectedImage, setSelectedImage] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [recentSlugs, setRecentSlugs] = useState<string[]>([]);
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewSort, setReviewSort] = useState<"newest" | "oldest" | "highest" | "lowest" | "helpful">("newest");
  const [reviewPhotosOnly, setReviewPhotosOnly] = useState(false);
  const [selectedReviewPhoto, setSelectedReviewPhoto] = useState<{
    url: string;
    alt: string;
    reviewId?: string;
    reviewTitle?: string;
    customerName?: string;
    rating?: number;
  } | null>(null);
  const { data: product, isLoading, isError } = useQuery({ queryKey: ["product", slug], queryFn: () => productService.getProductBySlug(slug) });
  const isSaved = useAppSelector(state => state.wishlist.items.some(item => item.productId === product?.id));
  const { data: related = [] } = useQuery({ queryKey: ["similar-products", product?.id], queryFn: () => product ? productService.getSimilarProducts(product) : Promise.resolve([]), enabled: Boolean(product) });
  const reportMutation = useMutation({
    mutationFn: ({ reviewId, reason, details }: { reviewId: string; reason: string; details: string }) => reviewService.report(reviewId, { reason, details }),
  });
  const helpfulMutation = useMutation({
    mutationFn: (reviewId: string) => reviewService.markHelpful(reviewId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product-reviews", slug] }),
  });
  const { data: reviewData, isLoading: reviewsLoading } = useQuery({
    queryKey: ["product-reviews", slug, reviewPage, reviewRating, reviewSort, reviewPhotosOnly],
    queryFn: () => reviewService.forProduct(slug, { page: reviewPage, rating: reviewRating, sortBy: reviewSort, withPhotos: reviewPhotosOnly }),
    enabled: Boolean(product),
  });

  useEffect(() => {
    if (!product) return;
    const previous: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const next = [product.slug, ...previous.filter(item => item !== product.slug)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    setRecentSlugs(next.filter(item => item !== product.slug));
  }, [product]);
  useEffect(() => {
    if (product && !product.variants.some(variant => variant.id === selectedVariantId)) {
      const available = product.variants.find(variant => variant.stock > 0) ?? product.variants[0];
      setSelectedVariantId(available?.id ?? "");
    }
  }, [product, selectedVariantId]);

  if (isLoading) return <Container><div className="grid animate-pulse gap-10 py-16 md:grid-cols-2"><div className="aspect-[4/5] bg-beige"/><div className="space-y-5"><div className="h-8 w-2/3 bg-beige"/><div className="h-4 w-1/2 bg-beige"/><div className="h-20 bg-beige"/></div></div></Container>;
  if (isError || !product) return <Container><div className="py-24 text-center"><h1 className="font-display text-3xl">Fragrance not found</h1><Link to="/shop" className="mt-5 inline-block underline">Return to the collection</Link></div></Container>;

  const ratingDistribution = reviewData?.data.ratingDistribution ?? [5, 4, 3, 2, 1].map(rating => ({ rating, count: 0, percentage: 0 }));
  const averageRating = Number(reviewData?.data.averageRating ?? 0);
  const reviewPagination = reviewData?.data.pagination;
  const photoReviewCount = reviewData?.data.photoReviewCount ?? 0;
  const variant = product.variants.find(item => item.id === selectedVariantId) ?? product.variants[0];
  const image = product.images[selectedImage]?.url ?? product.images[0]?.url ?? "";
  const inStock = variant.stock > 0;
  const isLowStock = inStock && variant.stock <= LOW_STOCK_THRESHOLD;
  const displayPrice = variant.effectivePrice ?? variant.price;
  const isOnSale = Boolean(variant.isOnSale && displayPrice < variant.price);
  const discountPercent = variant.discountPercent ?? (isOnSale && variant.price > 0 ? Math.round((1 - displayPrice / variant.price) * 100) : 0);
  const handleAdd = () => dispatch(addItem({ id: `${product.id}-${variant.id}`, productId: product.id, slug: product.slug, name: product.name, size: `${variant.size} ml`, price: displayPrice, quantity: 1, image, stock: variant.stock }));
  const handleWishlist = () => dispatch(toggleWishlist({ productId: product.id, slug: product.slug, name: product.name, brand: product.brand, price: displayPrice, image }));

  return <Container>
    <div className="py-7 text-xs text-muted"><Link to="/">Home</Link> / <Link to="/shop">Shop</Link> / <span className="text-ink">{product.name}</span></div>
    <section className="grid gap-10 pb-20 md:grid-cols-2 md:gap-14">
      <div><button type="button" onClick={() => setZoomOpen(true)} aria-label="Zoom product image" className="block w-full overflow-hidden bg-[#eee8df]"><img src={image} alt={product.images[selectedImage]?.alt ?? product.name} className="aspect-[4/5] w-full object-cover transition-transform duration-500 hover:scale-105"/></button>{product.images.length > 1 && <div className="mt-3 grid grid-cols-4 gap-3">{product.images.map((item, index) => <button key={item.url} aria-label={`View product image ${index + 1}`} aria-pressed={selectedImage === index} onClick={() => setSelectedImage(index)} className={`overflow-hidden border-2 ${selectedImage === index ? "border-gold" : "border-transparent"}`}><img src={item.url} alt={item.alt} className="aspect-square w-full object-cover"/></button>)}</div>}</div>
      <div className="md:sticky md:top-28 md:self-start"><p className="eyebrow">{product.brand}</p><h1 className="mt-3 font-display text-4xl leading-tight sm:text-5xl">{product.name}</h1><p className="mt-3 text-sm text-muted">{product.concentration} · {product.gender} · {product.scentFamily.join(" / ")}</p><div className="mt-4 flex items-center gap-2 text-sm"><Star size={15} className="fill-gold text-gold"/><strong>{product.rating.toFixed(1)}</strong><span className="text-muted">({product.reviewCount} reviews)</span></div>
        <p className="mt-6 text-sm leading-7 text-muted">{product.description}</p>
        <button type="button" onClick={handleWishlist} aria-pressed={isSaved} className="mt-6 inline-flex items-center gap-2 border border-ink/20 px-4 py-3 text-xs uppercase tracking-widest"><Heart size={15} className={isSaved ? "fill-gold text-gold" : ""}/>{isSaved ? "Saved to wishlist" : "Add to wishlist"}</button>
        <div className="mt-8"><p className="text-xs font-semibold uppercase tracking-widest">Choose your size</p><div className="mt-3 grid grid-cols-3 gap-2">{product.variants.map(item => <button key={item.id} disabled={item.stock < 1} onClick={() => setSelectedVariantId(item.id)} className={`border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${selectedVariantId === item.id ? "border-gold bg-[#eee8df]" : "border-ink/15"}`}><span className="block text-sm font-semibold">{item.size} ml</span><span className="mt-1 block text-xs text-muted">{money.format(item.effectivePrice ?? item.price)}</span>{item.isOnSale && <span className="mt-1 block text-[10px] font-semibold text-[#956d37]">{item.discountPercent ?? Math.round((1 - (item.effectivePrice ?? item.price) / item.price) * 100)}% OFF</span>}{item.stock < 1 && <span className="mt-1 block text-[10px] font-semibold text-red-700">Out of stock</span>}{item.stock > 0 && item.stock <= LOW_STOCK_THRESHOLD && <span className="mt-1 block text-[10px] font-semibold text-[#875f2c]">Only {item.stock} left</span>}{item.stock > LOW_STOCK_THRESHOLD && <span className="mt-1 block text-[10px] text-sage">In stock</span>}</button>)}</div></div>
        <div className="mt-6 flex flex-wrap items-center gap-3"><p className="font-display text-3xl">{money.format(displayPrice)}</p>{isOnSale && <><p className="text-sm text-muted line-through">{money.format(variant.price)}</p><span className="bg-[#f3e8d6] px-2 py-1 text-xs font-semibold text-[#875f2c]">{discountPercent}% OFF</span></>}{!isOnSale && variant.compareAtPrice && <p className="text-sm text-muted line-through">{money.format(variant.compareAtPrice)}</p>}</div><p className={`mt-2 text-xs ${!inStock ? "text-red-700" : isLowStock ? "font-semibold text-[#875f2c]" : "text-sage"}`}>{!inStock ? "Currently out of stock" : isLowStock ? `Only ${variant.stock} left in this size — order soon.` : "In stock and ready to ship."}</p><Button className="mt-5 w-full" disabled={!inStock} onClick={handleAdd}>{inStock ? "Add to bag" : "Notify me when available"}</Button>
        <div className="mt-6 space-y-3 border-t border-ink/10 pt-5 text-xs text-muted"><p className="flex items-center gap-2"><ShieldCheck size={16} className="text-gold"/> Authenticity guarantee</p><p className="flex items-center gap-2"><Check size={16} className="text-gold"/> Secure checkout</p><p>Batch information: {product.batchInformation}</p></div>
      </div>
    </section>
    <section className="border-t border-ink/10 py-16"><FragrancePyramid notes={product.notes}/></section>
    <section className="border-t border-ink/10 py-14"><p className="eyebrow">Know your fragrance</p><h2 className="mt-2 font-display text-3xl">The details</h2><div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4"><Attribute label="Concentration" value={product.concentration}/><Attribute label="Longevity" value={product.longevity}/><Attribute label="Sillage" value={product.sillage}/><Attribute label="Occasion" value={product.occasion.join(", ")}/><Attribute label="Season" value={product.season.join(", ")}/><Attribute label="Gender" value={product.gender}/><Attribute label="Scent family" value={product.scentFamily.join(", ")}/></div></section>
    <section id="reviews" className="border-t border-ink/10 py-14">
      <div className="grid gap-8 lg:grid-cols-[1fr_420px]">
        <div>
          <p className="eyebrow">Customer impressions</p>
          <h2 className="mt-2 font-display text-3xl">Customer reviews ({reviewData?.data.total ?? 0})</h2>
          {Boolean(reviewData?.data.photoGallery?.length) && <section className="mt-7" aria-label="Customer photo gallery">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div><p className="eyebrow">Real customer moments</p><h3 className="mt-1 font-display text-2xl">Customer photo gallery</h3></div>
              <span className="text-xs text-muted">{reviewData?.data.photoReviewCount ?? 0} reviews with photos</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {reviewData?.data.photoGallery?.map(photo => <button
                key={photo.id}
                type="button"
                onClick={() => setSelectedReviewPhoto({
                  url: photo.url,
                  alt: `Customer photo for ${photo.reviewTitle}`,
                  reviewId: photo.reviewId,
                  reviewTitle: photo.reviewTitle,
                  customerName: photo.customerName,
                  rating: photo.rating,
                })}
                className="group relative overflow-hidden bg-beige focus:outline-none focus:ring-2 focus:ring-gold"
                aria-label={`View photo from ${photo.customerName}'s review: ${photo.reviewTitle}`}
              >
                <img src={photo.url} alt={`Customer-submitted photo for ${product.name}`} loading="lazy" className="aspect-square w-full object-cover transition duration-300 group-hover:scale-105"/>
                <span className="absolute inset-x-0 bottom-0 bg-black/65 px-2 py-1 text-left text-[10px] text-white opacity-0 transition group-hover:opacity-100 group-focus:opacity-100">{photo.customerName} · {photo.rating}/5</span>
              </button>)}
            </div>
          </section>}
          {reviewData && <div className="mt-6 grid gap-6 border-y border-ink/10 py-6 sm:grid-cols-[180px_1fr]">
            <div className="text-center sm:text-left">
              <p className="font-display text-5xl">{averageRating.toFixed(1)}</p>
              <div className="mt-2 flex justify-center gap-1 text-gold sm:justify-start" aria-label={`${averageRating.toFixed(1)} out of 5 stars`}>
                {Array.from({ length: 5 }, (_, index) => <Star key={index} size={15} className={index < Math.round(averageRating) ? "fill-gold" : ""}/>) }
              </div>
              <p className="mt-2 text-xs text-muted">Based on {reviewData.data.total} approved {reviewData.data.total === 1 ? "review" : "reviews"}</p>
            </div>
            <div className="space-y-2">
              {ratingDistribution.map(item => <button key={item.rating} type="button" onClick={() => { setReviewRating(reviewRating === item.rating ? 0 : item.rating); setReviewPage(1); }} aria-pressed={reviewRating === item.rating} className={`grid w-full grid-cols-[42px_1fr_34px] items-center gap-3 text-xs ${reviewRating === item.rating ? "font-semibold text-ink" : "text-muted"}`}>
                <span>{item.rating} stars</span><span className="h-2 overflow-hidden bg-ink/10"><span className="block h-full bg-gold" style={{ width: `${item.percentage}%` }}/></span><span className="text-right tabular-nums">{item.count}</span>
              </button>)}
            </div>
          </div>}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">{reviewRating ? `Showing ${reviewRating}-star reviews` : "All approved customer reviews"}{reviewPhotosOnly ? " with customer photos" : ""}</p>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button type="button" aria-pressed={reviewPhotosOnly} onClick={() => { setReviewPhotosOnly(value => !value); setReviewPage(1); }} className={`border px-3 py-2 transition ${reviewPhotosOnly ? "border-gold bg-gold/10 text-ink" : "border-ink/20 text-muted hover:border-gold"}`}>With photos ({photoReviewCount})</button>
              {(reviewRating > 0 || reviewPhotosOnly) && <button type="button" onClick={() => { setReviewRating(0); setReviewPhotosOnly(false); setReviewPage(1); }} className="text-muted underline hover:text-ink">Clear filters</button>}
              <div className="flex items-center gap-2"><label htmlFor="review-sort" className="text-muted">Sort by</label><select id="review-sort" value={reviewSort} onChange={event => { setReviewSort(event.target.value as typeof reviewSort); setReviewPage(1); }} className="border border-ink/20 bg-transparent px-2 py-2"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="highest">Highest rating</option><option value="lowest">Lowest rating</option><option value="helpful">Most helpful</option></select></div>
            </div>
          </div>
          {reviewsLoading ? <p className="mt-6 text-sm text-muted">Loading reviews…</p> : reviewData?.data.reviews?.length ? <div className="mt-5 space-y-5">{reviewData.data.reviews.map(review => <article id={`review-${review.id}`} key={review.id} className="scroll-mt-28 border-b border-ink/10 pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1 text-gold" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} size={13} className={index < review.rating ? "fill-gold" : ""}/>)}</div><p className="text-xs text-muted">{new Date(review.createdAt).toLocaleDateString("en-IN")}</p></div>
            <h3 className="mt-3 text-sm font-semibold">{review.title}</h3><p className="mt-2 text-sm leading-6 text-muted">{review.comment}</p><p className="mt-3 text-xs text-muted">Verified customer · {review.customerName ?? "Customer"}</p>
            {review.photos?.length ? <div className="mt-4 grid max-w-md grid-cols-4 gap-2">{review.photos.map((photo,index)=><button type="button" key={`${photo}-${index}`} onClick={() => setSelectedReviewPhoto({ url: photo, alt: `Customer photo ${index+1} for ${review.title}`, reviewId: review.id, reviewTitle: review.title, customerName: review.customerName ?? "Customer", rating: review.rating })} aria-label={`View customer photo ${index+1} for ${review.title}`} className="overflow-hidden focus:outline-none focus:ring-2 focus:ring-gold"><img src={photo} alt={`Customer photo ${index+1} for ${review.title}`} className="aspect-square w-full object-cover transition-transform hover:scale-105" loading="lazy"/></button>)}</div> : null}
            {review.storeReply && <div className="mt-4 border-l-2 border-gold bg-beige/40 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-ink">{review.storeReply.displayName || "Scent N Sillage Team"}</p><p className="text-[11px] text-muted">Response · {new Date(review.storeReply.repliedAt).toLocaleDateString("en-IN")}</p></div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{review.storeReply.message}</p>
            </div>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {authStatus === "authenticated" ? <button type="button" disabled={helpfulMutation.isPending} onClick={() => helpfulMutation.mutate(review.id)} aria-pressed={Boolean(review.isHelpful)} className={`inline-flex items-center gap-2 border px-3 py-2 text-xs transition ${review.isHelpful ? "border-gold bg-gold/10 text-ink" : "border-ink/15 text-muted hover:border-gold hover:text-ink"}`}><ThumbsUp size={14} className={review.isHelpful ? "fill-current" : ""}/>{review.isHelpful ? "Helpful" : "Was this helpful?"} · {review.helpfulCount ?? 0}</button> : <Link to="/login" className="inline-flex items-center gap-2 border border-ink/15 px-3 py-2 text-xs text-muted hover:border-gold hover:text-ink"><ThumbsUp size={14}/>Sign in to vote · {review.helpfulCount ?? 0}</Link>}
              {authStatus === "authenticated" && <button type="button" onClick={() => {
                const reason = window.prompt("Report reason: spam, offensive, fake, irrelevant, conflict_of_interest, other");
                if (!reason) return;
                const normalized = reason.trim().toLowerCase();
                if (!["spam", "offensive", "fake", "irrelevant", "conflict_of_interest", "other"].includes(normalized)) { window.alert("Please enter one of the listed report reasons."); return; }
                const details = window.prompt("Additional details (optional, max 500 characters):") ?? "";
                reportMutation.mutate({ reviewId: review.id, reason: normalized, details });
              }} disabled={reportMutation.isPending} className="text-xs text-muted underline hover:text-ink">Report review</button>}
              {reportMutation.isError && <span className="text-xs text-red-700">{(reportMutation.error as Error).message || "Could not submit report."}</span>}
              {reportMutation.isSuccess && <span className="text-xs text-sage">Report submitted for review.</span>}
              {helpfulMutation.isError && <span className="text-xs text-red-700">Could not save your vote. Please try again.</span>}
            </div>
          </article>)}</div> : <p className="mt-5 border border-ink/10 p-5 text-sm text-muted">{reviewPhotosOnly ? "No approved reviews with photos match these filters yet." : reviewRating ? "No approved reviews match this rating yet." : "Be the first to share your impression of this fragrance."}</p>}
          {reviewPagination && reviewPagination.totalPages > 1 && <div className="mt-6 flex items-center justify-between"><button type="button" disabled={reviewPage <= 1} onClick={() => setReviewPage(page => Math.max(1, page - 1))} className="border border-ink/20 px-4 py-2 text-xs disabled:opacity-40">Previous</button><span className="text-xs text-muted">Page {reviewPagination.page} of {reviewPagination.totalPages}</span><button type="button" disabled={reviewPage >= reviewPagination.totalPages} onClick={() => setReviewPage(page => page + 1)} className="border border-ink/20 px-4 py-2 text-xs disabled:opacity-40">Next</button></div>}
        </div>
        <ReviewForm productId={product.id}/>
      </div>
    </section>
    {related.length > 0 && <section className="border-t border-ink/10 py-16"><p className="eyebrow">You may also love</p><h2 className="mt-2 font-display text-3xl">Similar fragrances</h2><div className="mt-8 grid grid-cols-2 gap-5 md:grid-cols-4">{related.map(item => <ProductCard key={item.id} product={item}/>)}</div></section>}
    {recentSlugs.length > 0 && <section className="border-t border-ink/10 py-16"><p className="eyebrow">A second look</p><h2 className="mt-2 font-display text-3xl">Recently viewed</h2><div className="mt-8 grid grid-cols-2 gap-5 md:grid-cols-4">{catalogue.filter(item => recentSlugs.includes(item.slug)).map(item => <ProductCard key={item.id} product={item}/>)}</div></section>}
    {selectedReviewPhoto && <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-4 bg-ink/90 p-5" role="dialog" aria-modal="true" aria-label="Customer review photo" onClick={() => setSelectedReviewPhoto(null)}><button type="button" className="absolute right-6 top-6 text-sm text-white underline" onClick={() => setSelectedReviewPhoto(null)}>Close</button><img src={selectedReviewPhoto.url} alt={selectedReviewPhoto.alt} className="max-h-[78vh] max-w-full object-contain" onClick={event => event.stopPropagation()}/><div className="max-w-xl text-center text-white" onClick={event => event.stopPropagation()}>{selectedReviewPhoto.reviewTitle && <p className="text-sm font-semibold">{selectedReviewPhoto.reviewTitle}</p>}{selectedReviewPhoto.customerName && <p className="mt-1 text-xs text-white/75">Photo shared by {selectedReviewPhoto.customerName}{selectedReviewPhoto.rating ? ` · ${selectedReviewPhoto.rating}/5 stars` : ""}</p>}{selectedReviewPhoto.reviewId && <a href={`#review-${selectedReviewPhoto.reviewId}`} onClick={() => setSelectedReviewPhoto(null)} className="mt-3 inline-block text-xs text-white underline underline-offset-4">View customer review</a>}</div></div>}
    {zoomOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/90 p-5" role="dialog" aria-modal="true" aria-label="Product image zoom" onClick={() => setZoomOpen(false)}><button type="button" className="absolute right-6 top-6 text-sm text-white underline" onClick={() => setZoomOpen(false)}>Close</button><img src={image} alt={product.images[selectedImage]?.alt ?? product.name} className="max-h-[88vh] max-w-full object-contain"/></div>}
  </Container>;
}

function Attribute({ label, value }: { label: string; value: string }) {
  return <div className="border-t border-ink/15 pt-3"><p className="text-[10px] uppercase tracking-widest text-muted">{label}</p><p className="mt-2 text-sm capitalize">{value}</p></div>;
}
