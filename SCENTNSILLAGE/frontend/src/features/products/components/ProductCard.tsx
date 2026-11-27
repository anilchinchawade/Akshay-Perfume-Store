import { Link } from "react-router-dom";
import { Heart, Star } from "lucide-react";
import type { Product } from "@/features/products/types/product.types";
import { Button } from "@/components/common/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { addItem } from "@/store/slices/cartSlice";
import { toggleWishlist } from "@/store/slices/wishlistSlice";
import { LOW_STOCK_THRESHOLD } from "@/features/products/constants/inventory";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function ProductCard({ product, view = "grid" }: { product: Product; view?: "grid" | "list" }) {
  const dispatch = useAppDispatch();
  const variant = product.variants.find(item => item.stock > 0) ?? product.variants[0];
  const image = product.images[0]?.url ?? "";
  const priceVariant = [...product.variants].sort(
    (a, b) => (a.effectivePrice ?? a.price) - (b.effectivePrice ?? b.price)
  )[0];
  const displayPrice = variant?.effectivePrice ?? variant?.price ?? 0;
  const fromPrice = priceVariant?.effectivePrice ?? priceVariant?.price ?? 0;
  const isOnSale = Boolean(priceVariant?.isOnSale && fromPrice < (priceVariant?.price ?? 0));
  const discountPercent = priceVariant?.discountPercent ??
    (isOnSale && priceVariant.price > 0 ? Math.round((1 - fromPrice / priceVariant.price) * 100) : 0);
  const isOutOfStock = !product.variants.some(item => item.stock > 0);
  const isLowStock = Boolean(variant && variant.stock > 0 && variant.stock <= LOW_STOCK_THRESHOLD);
  const isSaved = useAppSelector(state => state.wishlist.items.some(item => item.productId === product.id));
  const add = () => dispatch(addItem({ id: `${product.id}-${variant.id}`, productId: product.id, slug: product.slug, name: product.name, size: `${variant.size} ml`, price: displayPrice, quantity: 1, image, stock: variant.stock }));
  const save = () => dispatch(toggleWishlist({ productId: product.id, slug: product.slug, name: product.name, brand: product.brand, price: displayPrice, image }));

  return (
    <article className={view === "list" ? "grid grid-cols-[112px_1fr] gap-4 border-b border-ink/10 py-5 sm:grid-cols-[180px_1fr] sm:gap-7" : "group"}>
      <div className="relative">
        <Link to={`/product/${product.slug}`} className="block aspect-[4/5] overflow-hidden bg-[#eee8df]">
          <img src={image} alt={product.images[0]?.alt ?? product.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
          {(product.isNew || product.isBestseller || product.isDiscoverySet) && <span className="absolute left-3 top-3 bg-ivory px-2 py-1 text-[9px] font-semibold uppercase tracking-wider">{product.isDiscoverySet ? "Discovery set" : product.isNew ? "New" : "Bestseller"}</span>}
          {isOutOfStock && <span className="absolute bottom-3 left-3 bg-ink px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-white">Out of stock</span>}
          {!isOutOfStock && isLowStock && <span className="absolute bottom-3 left-3 bg-[#fff2dc] px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-[#875f2c]">Only {variant.stock} left</span>}
        </Link>
        <button type="button" onClick={save} aria-label={isSaved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`} aria-pressed={isSaved} className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-ivory/90">
          <Heart size={16} className={isSaved ? "fill-gold text-gold" : ""}/>
        </button>
      </div>
      <div className={view === "grid" ? "pt-4" : "flex flex-col justify-center"}>
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">{product.brand}</p>
        <Link to={`/product/${product.slug}`} className="mt-1 block font-display text-xl hover:text-gold sm:text-2xl">{product.name}</Link>
        <p className="mt-1 text-xs text-muted">{product.concentration} · {product.gender}</p>
        <div className="mt-2 flex items-center gap-1 text-xs"><Star size={13} className="fill-gold text-gold"/><span>{product.rating.toFixed(1)}</span><span className="text-muted">({product.reviewCount} reviews)</span></div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">From {money.format(fromPrice)}</span>
          {isOnSale && <><span className="text-xs text-muted line-through">{money.format(priceVariant.price)}</span><span className="bg-[#f3e8d6] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#875f2c]">{discountPercent}% off</span></>}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">{product.scentFamily.slice(0, 2).map(family => <span key={family} className="border border-ink/10 px-2 py-1 text-[9px] uppercase tracking-wider text-muted">{family}</span>)}</div>
        {view === "list" && <p className="mt-3 max-w-xl text-sm leading-6 text-muted">{product.shortDescription}</p>}
        {!isOutOfStock && isLowStock && <p className="mt-3 text-xs font-medium text-[#875f2c]">Only {variant.stock} left in this size — order soon.</p>}
        <Button className="mt-4 w-full sm:w-auto" onClick={add} disabled={!variant || isOutOfStock}>{isOutOfStock ? "Out of stock" : "Quick add"}</Button>
      </div>
    </article>
  );
}
