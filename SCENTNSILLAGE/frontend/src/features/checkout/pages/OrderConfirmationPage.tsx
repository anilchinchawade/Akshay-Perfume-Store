import { Link, useParams } from "react-router-dom";
import { CheckCircle2, Clock3, PackageCheck } from "lucide-react";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { formatMoney } from "@/features/checkout/utils/formatMoney";

type LastOrder = { reference: string; total: number; customer?: { fullName?: string }; paymentMethod?: "upi_manual" | "cod" | "razorpay"; paymentStatus?: string; paymentId?: string };
export function OrderConfirmationPage() {
  const { reference = "" } = useParams();
  let order: LastOrder | null = null;
  try { order = JSON.parse(sessionStorage.getItem("scentnsillage-last-order") ?? "null") as LastOrder | null; } catch { order = null; }
  const isUpiPending = order?.paymentMethod === "upi_manual";
  const isCod = order?.paymentMethod === "cod";
  const heading = isUpiPending ? "Payment submitted for verification." : isCod ? "Your COD order is placed." : "Thank you for your order.";
  const message = isUpiPending
    ? "We have received your UTR. Your order will be confirmed after our team verifies the payment in the business account. Please keep your order reference handy."
    : isCod
      ? "Your order has been placed successfully. Please keep the payment ready and pay when your fragrance is delivered."
      : "Your payment has been verified. We’re preparing your fragrance experience.";
  return <Container><div className="mx-auto max-w-2xl py-20 text-center">
    {isUpiPending ? <Clock3 size={54} className="mx-auto text-gold"/> : isCod ? <PackageCheck size={54} className="mx-auto text-sage"/> : <CheckCircle2 size={54} className="mx-auto text-sage"/>}
    <p className="eyebrow mt-7">{isUpiPending ? "Awaiting payment review" : isCod ? "Cash on delivery" : "A beautiful choice"}</p>
    <h1 className="mt-3 font-display text-4xl sm:text-5xl">{heading}</h1>
    <p className="mt-4 text-sm leading-7 text-muted">{order?.customer?.fullName ? `Thank you, ${order.customer.fullName}. ` : ""}{message}</p>
    <div className="mt-8 border-y border-ink/10 py-6 text-sm"><div className="flex justify-between"><span className="text-muted">Order reference</span><strong>{reference}</strong></div>{order?.total != null && <div className="mt-3 flex justify-between"><span className="text-muted">Order total</span><strong>{formatMoney(order.total)}</strong></div>}<div className="mt-3 flex justify-between"><span className="text-muted">Payment method</span><span>{isUpiPending ? "UPI – manual verification" : isCod ? "Cash on Delivery" : "Online payment"}</span></div><div className="mt-3 flex justify-between"><span className="text-muted">Payment status</span><strong className="capitalize">{isUpiPending ? "Pending verification" : isCod ? "Pay on delivery" : "Paid"}</strong></div></div>
    <Link to="/shop" className="mt-8 inline-block"><Button>Continue exploring</Button></Link>
  </div></Container>;
}
