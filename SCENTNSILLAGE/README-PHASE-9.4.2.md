# SCENTNSILLAGE – Phase 9.4.2: Storefront inventory visibility

## Changed/new files
- `frontend/src/features/products/components/ProductCard.tsx` (changed)
- `frontend/src/features/products/pages/ProductDetailPage.tsx` (changed)
- `frontend/src/features/products/constants/inventory.ts` (new)

## Behavior
- Uses a low-stock threshold of 5 units, matching the default threshold used when checking the admin low-stock endpoint.
- Product cards display an Out of stock badge when every variant has zero stock.
- Product cards display an Only N left badge and message when the quick-add variant has 1–5 units.
- Product detail size choices display Out of stock, Only N left, or In stock.
- The selected variant's availability message updates with the selected size.
- Existing scheduled-sale pricing changes from Phase 9.4.1 are retained in both modified files.

## Apply
Extract the ZIP and copy the `frontend/src` contents into the existing frontend application's `src` directory, overwriting only the two changed files and adding the new constant.

## Verify
Run `npm run build` in the frontend directory. Then test products with variant stock values 0, 1, 5, and 6. The low-stock threshold is a frontend display constant; change it in `constants/inventory.ts` if the store's chosen threshold differs.

This is display-only. The backend's conditional inventory updates remain authoritative and prevent overselling.
