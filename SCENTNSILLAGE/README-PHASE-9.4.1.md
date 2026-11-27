# SCENTNSILLAGE – Phase 9.4.1 Frontend Patch

## Files included
- `frontend/src/features/products/types/product.types.ts`
- `frontend/src/features/admin/pages/AdminProductsPage.tsx`
- `frontend/src/features/products/components/ProductCard.tsx`
- `frontend/src/features/products/pages/ProductDetailPage.tsx`

## Apply
Extract this ZIP into your project root, preserving the `frontend/src/...` folder structure only if your actual frontend folder is named `frontend`. The uploaded source archive used the path `fronend/src/...` (spelling as present in the ZIP). In your actual project, copy the four files to the matching `src/...` paths under your frontend application.

## Behavior
- Admin can configure optional sale price, start and end date/time per variant.
- Date/time inputs display in the administrator's local timezone and are converted to ISO timestamps before saving.
- Sale price must be non-negative and lower than the regular price.
- End time must be later than start time.
- Storefront card and detail page use backend-provided `effectivePrice`, `isOnSale`, and `discountPercent`, with a safe fallback to regular price when fields are absent.
- Add-to-cart and wishlist display price use the effective price returned by the API.

## Important
The frontend ZIP contained source files only, not `package.json`, lockfile, or `tsconfig`. This patch has therefore not been compiled against the complete local project. Apply it, then run `npm run build` in the frontend directory and share any errors.

The backend remains the authority for price calculation and checkout totals. These UI changes do not replace server-side validation.
