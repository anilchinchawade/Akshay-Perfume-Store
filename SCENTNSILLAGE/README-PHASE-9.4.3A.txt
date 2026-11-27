SCENTNSILLAGE – Phase 9.4.3A backend patch

Copy the backend/ folder contents into your existing project, preserving paths.

Customer endpoints:
GET  /api/v1/payments/methods
POST /api/v1/payments/upi/order
POST /api/v1/payments/upi/:orderId/submit
POST /api/v1/payments/cod/order

Admin endpoints (admin cookie required):
POST  /api/v1/admin/uploads/signature   body: {"purpose":"payment-qr"}
GET   /api/v1/admin/payment-settings
PATCH /api/v1/admin/payment-settings
GET   /api/v1/admin/upi-submissions?status=pending|approved|rejected
PATCH /api/v1/admin/upi-submissions/:id/review body: {"decision":"approve"} or {"decision":"reject","rejectionReason":"..."}

UPI: UTR is mandatory and globally unique; screenshotUrl is optional. Admin must verify the actual credit in the business bank/UPI account before approval. Approval marks the order paid and commits its reservation. Rejection records the reason but does not automatically release stock; reservation expiry/reconciliation is Phase 9.4.3D.

COD: backend default maximum is ₹5,000 and is stored in PaymentSettings. Change it via PATCH /api/v1/admin/payment-settings with {"codMaxOrderAmount":5000}. COD stock is reserved at placement and marked committed at dispatch. Collection confirmation/payment capture remains a later admin workflow phase.

Reservation duration defaults to 30 minutes and is configurable from 5–180 minutes. The expiry worker is NOT included in 9.4.3A; complete Phase 9.4.3D before production use of expiring reservations.

Razorpay is explicitly disabled by default. Set ENABLE_RAZORPAY=true only in a future phase after Razorpay is implemented/configured.

After copying, run npm run build in backend. The supplied ZIP contained src files only (no package.json/tsconfig), so a complete TypeScript build could not be executed here.
