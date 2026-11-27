SCENTNSILLAGE – Phase 9.4.3D COD Collection (Option A)

PURPOSE
Allow an administrator to record COD cash collection only after an order is Delivered.
Order fulfilment status and payment status remain separate.

BASELINE
Apply this patch on top of the installed Phase 9.4.3D expiry/reconciliation implementation, including the TypeScript fix supplied afterward. It contains only files changed for the COD collection feature.

FILES
backend/src/models/Order.ts
  Adds codCollection audit fields: collectedAt, collectedBy, and amount.
backend/src/routes/admin.ts
  Adds PATCH /api/v1/admin/orders/:id/cod-collection. The backend requires paymentMethod=cod, status=delivered, and paymentStatus=pending, then uses one conditional atomic MongoDB update to set paymentStatus=paid, paidAt, and the COD collection audit record.
frontend/src/features/admin/services/adminService.ts
  Adds payment method and COD collection types plus the markCodPaid API method.
frontend/src/features/admin/pages/AdminOrdersPage.tsx
  Displays payment method and status and shows Mark COD as Paid only for delivered, unpaid COD orders. Requires a confirmation prompt.

API
PATCH /api/v1/admin/orders/:id/cod-collection
JSON body: { "confirmCollection": true }
Requires admin authentication.

SAFETY
- COD collection is rejected unless order status is exactly delivered.
- UPI and Razorpay orders are rejected by the backend.
- Already-paid orders cannot be collected again.
- A conditional findOneAndUpdate makes simultaneous requests safe: only one can change pending to paid.
- The endpoint records the authenticated admin ID, collection timestamp, and order total.
- The endpoint does not move stock; inventory was committed during dispatch in the existing COD flow.

APPLY
1. Back up the current source and MongoDB database.
2. Extract this ZIP into the project root and merge/overwrite the four listed source files.
3. Backend: npm run build
4. Frontend: npm run build
5. Restart backend and frontend.

TEST
1. Create a COD test order. It should show Payment: COD / pending.
2. Mark it Confirmed or Shipped. It must remain pending and must not show the collection action.
3. Mark it Delivered and save.
4. Refresh Admin > Orders. Mark COD as Paid should now appear.
5. Click it and confirm actual cash was collected.
6. Refresh. Payment should show paid and the collection timestamp should be displayed.
7. Try the button/API again; backend should reject the duplicate collection.
8. Try a COD collection request before Delivered and with a UPI order; both must be rejected by the backend.

IMPORTANT
Only record collection after cash has actually been received. This feature records collection; it does not initiate or verify a bank/cash transfer independently.
