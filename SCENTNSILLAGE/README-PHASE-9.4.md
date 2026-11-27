# SCENTNSILLAGE Phase 9.4 – Backend foundation (standalone MongoDB)

## Files in this patch
- `backend/src/models/Product.ts` – variant sale window fields. Existing stock remains per variant.
- `backend/src/models/Order.ts` – inventory lifecycle state.
- `backend/src/utils/inventory.ts` – conditional atomic stock reservation and compensation helpers.
- `backend/src/routes/payments.ts` – reserve stock before creating Razorpay order; verify payment without a second deduction.
- `backend/src/routes/admin.ts` – sale fields validation, low-stock endpoint, manual stock adjustment, safe unpaid cancellation.
- `backend/src/routes/products.ts` – effective price and availability metadata in public product responses.

## Important standalone MongoDB limitation
This uses conditional single-document atomic updates plus a compensation (saga) pattern. It is not a multi-document transaction. If the Node process or machine stops after a stock decrement but before compensation completes, an order can remain in `reserving` or `releasing`. These states must be reconciled by an administrator before retrying. Do not blindly reset them or repeat a stock adjustment.

## API additions
- `GET /api/v1/admin/inventory/low-stock?threshold=5` (admin)
- `POST /api/v1/admin/inventory/adjust` (admin): `{ "productId": "sns-product-id", "variantId": "50ml", "quantityChange": 5, "reason": "Received supplier stock" }`

## Sale fields per variant
` salePrice `, ` saleStartsAt `, and ` saleEndsAt ` are optional. Sale price is active only when the current server time is inside the configured window and salePrice is lower than base price. Checkout recalculates the effective price on the server.

## Apply carefully
1. Back up your MongoDB database and copy the current versions of the listed files.
2. Merge these files into the matching paths; do not replace the entire backend folder.
3. Confirm the existing Product and Order model names/paths match these imports.
4. Run `npm run build` from `backend`.
5. Do not test with real payments; use Razorpay test mode.

This patch has been prepared against the route files supplied in this conversation, but it has not been compiled against your complete local backend project.
