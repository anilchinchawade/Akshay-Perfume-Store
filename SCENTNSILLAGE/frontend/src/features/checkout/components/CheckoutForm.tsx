import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearCart } from "@/store/slices/cartSlice";
import { formatMoney, FREE_SHIPPING_THRESHOLD, SHIPPING_FEE } from "@/features/checkout/utils/formatMoney";
import { paymentService, type CheckoutPayload, type PaymentMethodsResponse } from "@/features/checkout/services/paymentService";

const checkoutSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name"),
  email: z.string().trim().email("Enter a valid email address"),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  address: z.string().trim().min(8, "Enter your complete address"),
  city: z.string().trim().min(2, "Enter your city"),
  state: z.string().trim().min(2, "Enter your state"),
  pincode: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
});
type FormValues = z.infer<typeof checkoutSchema>;
type Method = "upi_manual" | "cod";
const initial: FormValues = { fullName: "", email: "", phone: "", address: "", city: "", state: "", pincode: "" };

export function CheckoutForm() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const items = useAppSelector(state => state.cart.items);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const estimatedShipping = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const estimatedTotal = subtotal + estimatedShipping;
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [methods, setMethods] = useState<PaymentMethodsResponse["data"] | null>(null);
  const [method, setMethod] = useState<Method>("upi_manual");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [upiOrder, setUpiOrder] = useState<{ orderId: string; orderNumber: string; amount: number; qrImageUrl: string; upiId: string; businessName: string; instructions: string } | null>(null);
  const [utr, setUtr] = useState("");
  const [screenshotUrl, setScreenshotUrl] = useState("");

  useEffect(() => {
    let active = true;
    paymentService.methods().then(result => {
      if (!active) return;
      setMethods(result.data);
      if (!result.data.upi.enabled && result.data.cod.enabled) setMethod("cod");
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Unable to load payment methods."); });
    return () => { active = false; };
  }, []);

  const update = (key: keyof FormValues, value: string) => setValues(current => ({ ...current, [key]: value }));
  const field = (key: keyof FormValues, label: string, wide = false) => (
    <label className={wide ? "block sm:col-span-2" : "block"}>
      <span className="mb-2 block text-xs font-semibold uppercase tracking-wider">{label}</span>
      <input value={values[key]} onChange={e => update(key, e.target.value)} className="w-full border border-ink/20 bg-white px-3 py-3 text-sm outline-none focus:border-gold" aria-invalid={Boolean(errors[key])} />
      {errors[key] && <span className="mt-1 block text-xs text-red-700">{errors[key]}</span>}
    </label>
  );
  const checkoutPayload = (): CheckoutPayload => ({
    items: items.map(item => {
      if (!item.productId) throw new Error(`Cart item "${item.name}" is missing its product reference. Remove it and add it again from the catalogue.`);
      return { productId: item.productId, variantId: item.id.slice(item.productId.length + 1), quantity: item.quantity };
    }),
    shippingAddress: values,
  });
  const validateAddress = () => {
    const parsed = checkoutSchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<keyof FormValues, string>> = {};
      parsed.error.issues.forEach(issue => { const key = issue.path[0] as keyof FormValues; next[key] = issue.message; });
      setErrors(next); return false;
    }
    setErrors({}); return true;
  };
  const saveOrderAndContinue = (data: { orderNumber: string; amount: number; paymentMethod: Method; status: string }) => {
    sessionStorage.setItem("scentnsillage-last-order", JSON.stringify({ reference: data.orderNumber, total: data.amount, customer: values, paymentMethod: data.paymentMethod, paymentStatus: data.status }));
    dispatch(clearCart());
    navigate(`/order-confirmation/${data.orderNumber}`);
  };
  const createUpiOrder = async () => {
    if (!validateAddress() || !methods?.upi.enabled) return;
    setBusy(true); setError("");
    try {
      const result = await paymentService.createUpiOrder(checkoutPayload());
      setUpiOrder({ ...result.data, qrImageUrl: methods.upi.qrImageUrl, upiId: methods.upi.upiId, businessName: methods.upi.businessName, instructions: methods.upi.instructions });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create UPI order."); }
    finally { setBusy(false); }
  };
  const submitUpi = async () => {
    if (!upiOrder) return;
    if (!/^[a-zA-Z0-9]{8,40}$/.test(utr.trim())) { setError("Enter a valid UTR / transaction reference (8–40 letters or numbers)."); return; }
    setBusy(true); setError("");
    try {
      await paymentService.submitUpi(upiOrder.orderId, { utr: utr.trim(), ...(screenshotUrl.trim() ? { screenshotUrl: screenshotUrl.trim() } : {}) });
      saveOrderAndContinue({ orderNumber: upiOrder.orderNumber, amount: upiOrder.amount, paymentMethod: "upi_manual", status: "pending_verification" });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to submit payment details."); }
    finally { setBusy(false); }
  };
  const createCodOrder = async () => {
    if (!validateAddress()) return;
    setBusy(true); setError("");
    try {
      const result = await paymentService.createCodOrder(checkoutPayload());
      saveOrderAndContinue({ orderNumber: result.data.orderNumber, amount: result.data.amount, paymentMethod: "cod", status: "pending" });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to place COD order."); }
    finally { setBusy(false); }
  };
  const action = method === "upi_manual" ? createUpiOrder : createCodOrder;
  const shownTotal = upiOrder?.amount ?? estimatedTotal;
  const codAllowed = Boolean(methods?.cod.enabled && estimatedTotal <= (methods?.cod.maxOrderAmount ?? 5000));

  if (!items.length) return <Container><div className="py-24 text-center"><h1 className="font-display text-3xl">Your bag is empty</h1><Link to="/shop" className="mt-5 inline-block underline">Return to the collection</Link></div></Container>;

  return <Container><div className="py-12 sm:py-16">
    <p className="eyebrow">Almost yours</p><h1 className="mt-3 font-display text-4xl sm:text-5xl">Checkout</h1>
    <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_360px]">
      <section>
        <h2 className="font-display text-2xl">Delivery details</h2>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">{field("fullName", "Full name")}{field("email", "Email address")}{field("phone", "Mobile number")}{field("pincode", "PIN code")}{field("address", "Full address", true)}{field("city", "City")}{field("state", "State")}</div>
        <h2 className="mt-10 font-display text-2xl">Choose payment method</h2>
        {!methods && <p className="mt-3 text-sm text-muted">Loading available payment methods…</p>}
        {methods && <div className="mt-5 space-y-3">
          {methods.upi.enabled && <label className="flex cursor-pointer items-start gap-3 border border-ink/15 p-4"><input type="radio" name="payment" checked={method === "upi_manual"} onChange={() => { setMethod("upi_manual"); setUpiOrder(null); setError(""); }} className="mt-1"/><span><strong className="block text-sm">UPI – Scan and Pay</strong><span className="mt-1 block text-xs text-muted">Pay directly to {methods.upi.businessName}. Admin verifies your transaction.</span></span></label>}
          {methods.cod.enabled && <label className={`flex items-start gap-3 border border-ink/15 p-4 ${codAllowed ? "cursor-pointer" : "opacity-50"}`}><input type="radio" name="payment" disabled={!codAllowed} checked={method === "cod"} onChange={() => { setMethod("cod"); setUpiOrder(null); setError(""); }} className="mt-1"/><span><strong className="block text-sm">Cash on Delivery</strong><span className="mt-1 block text-xs text-muted">Pay when your order arrives. Maximum order value: {formatMoney(methods.cod.maxOrderAmount)}.</span>{!codAllowed && <span className="mt-1 block text-xs text-red-700">COD is unavailable for this order value.</span>}</span></label>}
          {!methods.upi.enabled && !methods.cod.enabled && <p className="border border-amber-200 bg-amber-50 p-4 text-sm">No payment methods are currently available. Please contact the store.</p>}
        </div>}
        {error && <p role="alert" className="mt-5 border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {upiOrder && <div className="mt-8 border border-ink/15 p-5">
          <p className="eyebrow">UPI payment</p><h3 className="mt-2 font-display text-2xl">Scan and pay {formatMoney(upiOrder.amount)}</h3>
          <div className="mt-5 flex flex-col items-center gap-3"><img src={upiOrder.qrImageUrl} alt="Business UPI QR code" className="h-56 w-56 border bg-white object-contain p-2"/><strong>{upiOrder.businessName}</strong>{upiOrder.upiId && <span className="text-sm text-muted">UPI ID: {upiOrder.upiId}</span>}</div>
          {upiOrder.instructions && <p className="mt-4 text-sm leading-6">{upiOrder.instructions}</p>}
          <p className="mt-3 text-xs leading-5 text-amber-800">Pay the exact amount shown. Your order will remain pending until the store verifies the credit. Do not submit a UTR before completing the payment.</p>
          <label className="mt-5 block"><span className="mb-2 block text-xs font-semibold uppercase tracking-wider">UPI UTR / transaction reference *</span><input value={utr} onChange={e => setUtr(e.target.value)} maxLength={40} placeholder="Enter 8–40 letter/number reference" className="w-full border border-ink/20 px-3 py-3 text-sm"/></label>
          <label className="mt-4 block"><span className="mb-2 block text-xs font-semibold uppercase tracking-wider">Payment screenshot URL (optional)</span><input type="url" value={screenshotUrl} onChange={e => setScreenshotUrl(e.target.value)} placeholder="Optional image URL" className="w-full border border-ink/20 px-3 py-3 text-sm"/><span className="mt-1 block text-xs text-muted">You can leave this blank. The transaction reference is required.</span></label>
          <Button className="mt-5 w-full" onClick={submitUpi} disabled={busy}>{busy ? "Submitting…" : "I have paid – submit UTR"}</Button>
        </div>}
      </section>
      <aside className="h-fit border border-ink/10 p-6"><h2 className="font-display text-2xl">Order summary</h2><div className="mt-5 space-y-4">{items.map(item => <div key={item.id} className="flex gap-3"><img src={item.image} alt="" className="h-16 w-12 object-cover"/><div className="min-w-0 flex-1"><p className="text-sm">{item.name}</p><p className="text-xs text-muted">{item.size} · Qty {item.quantity}</p></div><span className="text-sm">{formatMoney(item.price * item.quantity)}</span></div>)}</div>
        <div className="mt-6 border-t border-ink/10 pt-5 text-sm"><div className="flex justify-between"><span className="text-muted">Estimated subtotal</span><span>{formatMoney(subtotal)}</span></div><div className="mt-3 flex justify-between"><span className="text-muted">Estimated shipping</span><span>{estimatedShipping === 0 ? "Complimentary" : formatMoney(estimatedShipping)}</span></div><div className="mt-5 flex justify-between border-t border-ink/10 pt-4 text-base font-semibold"><span>Estimated total</span><span>{formatMoney(shownTotal)}</span></div><p className="mt-2 text-[10px] leading-4 text-muted">Final prices and shipping are calculated by the server and shown after order creation.</p></div>
        {!upiOrder && <Button className="mt-6 w-full" onClick={action} disabled={busy || !methods || (method === "upi_manual" ? !methods.upi.enabled : !codAllowed)}>{busy ? "Please wait…" : method === "cod" ? "Place COD order" : "Continue to UPI payment"}</Button>}
        <p className="mt-3 text-center text-[10px] leading-5 text-muted">UPI payments are manually verified by the store. Razorpay is not enabled.</p>
      </aside>
    </div>
  </div></Container>;
}
