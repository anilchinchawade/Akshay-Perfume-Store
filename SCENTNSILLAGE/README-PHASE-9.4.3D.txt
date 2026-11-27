SCENTNSILLAGE – Phase 9.4.3D
Expired reservation handling, standalone MongoDB stock restoration, and UPI reconciliation

IMPORTANT PATCH BASELINE
Apply this incremental patch on top of the Phase 9.4.3A backend + Phase 9.4.3C backend/admin UPI verification changes already installed. It also updates the Phase 9.4.3C Admin UPI Payments frontend files. Do not apply it to the original archive without Phase 9.4.3A/9.4.3C.

FILES IN THIS PATCH
backend/src/models/Order.ts
  Adds payment reconciliation state and audit fields.
backend/src/models/Product.ts
  Adds persistent per-product inventory operation keys used to make stock restoration idempotent.
backend/src/routes/admin.ts
  Makes UPI approval/rejection safe for expired reservations. Approval commits stock held for reconciliation; rejection releases it and cancels the order. Approval is recoverable if the order update succeeded but the submission update did not.
backend/src/routes/payments.ts
  Allows a late UTR submission only while stock is still held; expired submissions are marked for reconciliation.
backend/src/utils/inventory.ts
  Makes reservation stock release retry-safe. Each product stock increment and its idempotency marker are one atomic update to the same MongoDB document.
backend/src/utils/reservationExpiryWorker.ts (new)
  Runs every 30 seconds after MongoDB connects.
backend/src/server.ts
  Starts the expiry worker.
frontend/src/features/admin/services/adminService.ts
frontend/src/features/admin/pages/AdminUpiPaymentsPage.tsx
  Shows the reconciliation state and allows approval after expiry only while stock remains reserved.

EXPIRY POLICY
1. Expired COD orders: stock is restored and order is cancelled automatically.
2. Expired UPI orders: stock is NOT automatically restored. They are marked paymentReconciliationStatus="required" and stock remains reserved while an admin checks whether money was transferred. This deliberately avoids selling the same stock twice when the customer may already have paid.
3. Expired Razorpay orders: also held for reconciliation rather than auto-released, in case a payment was captured externally. Razorpay remains disabled unless separately configured.
4. In Admin > UPI Payments, approve only after confirming actual bank/UPI credit. Approval changes paymentStatus to paid, order status to confirmed, and inventoryStatus to committed.
5. If no matching credit exists, enter a rejection reason and reject. The backend releases the reserved stock and cancels the order. If money was received, do NOT reject; approve after verifying funds. If a refund is needed, issue it outside this manual-payment flow and record the refund through a future dedicated refund workflow.

STANDALONE MONGODB SAFETY
- No multi-document transaction or replica set is required.
- Stock restoration uses a permanent operation key stored in the same Product document as the stock increment. A retry after a crash will not increment that product/variant twice.
- If restoration cannot complete because a product/variant is missing, the order remains inventoryStatus="releasing" for investigation; do not manually set it to released.
- A legacy order already in "releasing" from the older non-idempotent implementation has no version marker. The new worker deliberately will NOT retry it automatically because it cannot know which lines were previously restored. Reconcile its stock against movement/history before any manual correction.
- Product.inventoryOperationKeys is a permanent idempotency ledger and grows with completed releases. This is intentional for correctness; monitor document size for very high order volumes. A future dedicated stock-ledger design can replace it if scale requires.

APPLY
1. Back up the MongoDB database and current source files.
2. Extract this ZIP into the project root and merge/overwrite the listed files.
3. In backend, run: npm run build
4. If build succeeds, restart backend: npm run dev (or your normal production start command).
5. In frontend, run: npm run build
6. Restart frontend if needed.

TESTING
A. COD expiry test (use a test product/order):
- Create a COD order and let its reservation expire (or use a local test setting with reservationMinutes=5).
- Wait up to 30–60 seconds after expiry.
- Check MongoDB: order status should be cancelled; inventoryStatus released; paymentStatus pending.
- Check the product variant stock: it should increase exactly by the reserved quantity, once.

B. UPI expired but customer may have paid:
- Create a UPI order, submit a UTR, and allow the reservation to expire.
- In Admin > UPI Payments > Awaiting verification, the expired order should remain visible with reconciliation notice. Stock remains reserved; it is not restored automatically.
- If the exact amount is visible as credited in the business account, click “Approve after bank verification”. Expected: paymentStatus paid, status confirmed, inventoryStatus committed, reconciliation resolved.
- For a separate test order where no credit was received, reject with a reason. Expected: submission rejected, order cancelled, inventoryStatus released, stock restored exactly once.

C. Retry/idempotency:
- For an expired COD test order, call/trigger expiry processing more than once (worker naturally polls repeatedly). Confirm stock only increases once.
- If an order remains inventoryStatus="releasing", inspect its Product.inventoryOperationKeys and stock before any manual intervention. Worker retries are safe.

Do not use a real customer payment for testing. Do not approve based only on UTR or screenshot; verify actual credited funds.
