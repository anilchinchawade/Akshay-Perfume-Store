SCENTNSILLAGE Phase 9.4.3B – Frontend checkout patch

Files: paymentService.ts, CheckoutForm.tsx, OrderConfirmationPage.tsx

Extract into project root and allow the files to merge/replace.

Customer checkout now offers manual UPI QR and COD. Razorpay is not shown. Backend remains authoritative for pricing, shipping, stock and COD limit. UPI UTR is required; screenshot URL is optional.

The optional screenshot field accepts a URL. A customer-facing direct Cloudinary proof upload flow needs a customer-authorized upload-signature endpoint; do not expose an admin-only signature route to customers.
