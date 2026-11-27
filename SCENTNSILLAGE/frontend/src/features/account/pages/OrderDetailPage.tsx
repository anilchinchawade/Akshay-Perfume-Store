import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Clock3, Package, Truck } from "lucide-react";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { accountService } from "@/features/account/services/accountService";
import { formatMoney } from "@/features/checkout/utils/formatMoney";

const stages = ["pending", "confirmed", "processing", "shipped", "delivered"] as const;
const labels: Record<string, string> = { pending: "Order placed", confirmed: "Confirmed", processing: "Preparing your order", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" };
const date = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["my-order", id], queryFn: () => accountService.order(id), enabled: Boolean(id) });
  const order = query.data?.data.order;
  const cancelMutation = useMutation({
    mutationFn: () => accountService.cancelOrder(id, "Cancelled by customer"),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-order", id] }); qc.invalidateQueries({ queryKey: ["my-orders"] }); },
  });

  return <Container><div className="py-10 sm:py-14">
    <Link to="/account/orders" className="text-xs underline">← Back to order history</Link>
    {query.isLoading && <p className="mt-10 animate-pulse text-sm text-muted">Loading order details…</p>}
    {query.isError && <div role="alert" className="mt-8 border border-red-200 p-6"><p className="text-sm text-red-700">{(query.error as Error).message}</p><p className="mt-2 text-xs text-muted">If this order does not belong to your account, it will not be shown.</p></div>}
    {order && <>
      <div className="mt-8 flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">Order details</p><h1 className="mt-2 font-display text-3xl sm:text-4xl">{order.orderNumber}</h1><p className="mt-2 text-xs text-muted">Placed {date(order.createdAt)}</p></div><span className="border border-ink/15 px-4 py-2 text-xs font-semibold uppercase tracking-wider">{labels[order.status] ?? order.status}</span></div>

      <section className="mt-8 border border-ink/10 p-5 sm:p-7"><div className="flex items-center gap-2"><Package size={18}/><h2 className="font-display text-2xl">Order progress</h2></div>
        {order.status === "cancelled" ? <div className="mt-6 border-l-2 border-red-500 pl-4"><p className="font-semibold text-red-700">Order cancelled</p>{order.statusHistory.filter(h => h.status === "cancelled").map((h,i)=><p key={i} className="mt-1 text-xs text-muted">{date(h.changedAt)}{h.note ? ` · ${h.note}` : ""}</p>)}</div> : <ol className="mt-7 grid gap-5 sm:grid-cols-5">{stages.map((stage,index)=>{
          const history = order.statusHistory.filter(h => h.status === stage);
          const currentIndex = stages.indexOf(order.status as typeof stages[number]);
          const passed = currentIndex >= index;
          return <li key={stage} className="relative flex gap-3 sm:block"><div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink/20">{passed ? <CheckCircle2 size={17} className="text-sage"/> : <Circle size={17} className="text-muted"/>}</div><div className="sm:mt-3"><p className={`text-sm font-semibold ${passed ? "text-ink" : "text-muted"}`}>{labels[stage]}</p>{history.length > 0 ? history.map((h,i)=><p key={i} className="mt-1 text-xs text-muted">{date(h.changedAt)}</p>) : stage === "pending" ? <p className="mt-1 text-xs text-muted">{date(order.createdAt)}</p> : passed ? <p className="mt-1 text-xs text-muted">Completed · date unavailable</p> : <p className="mt-1 text-xs text-muted">Not yet reached</p>}</div></li>;
        })}</ol>}
        {order.statusHistory.some(h => h.note) && <div className="mt-6 border-t border-ink/10 pt-4"><p className="text-xs font-semibold uppercase tracking-wider text-muted">Updates</p><ul className="mt-2 space-y-2">{order.statusHistory.map((h,i)=><li key={i} className="text-xs text-muted">{date(h.changedAt)} · {h.note || labels[h.status]}</li>)}</ul></div>}
        {(order.trackingNumber || order.shipment?.courierName) && <div className="mt-5 flex items-start gap-3 border-t border-ink/10 pt-5"><Truck size={18}/><div className="min-w-0"><p className="text-xs uppercase tracking-wider text-muted">Shipment details</p>{order.shipment?.courierName && <p className="mt-1 text-sm font-semibold">{order.shipment.courierName}</p>}{order.trackingNumber && <p className="mt-1 text-sm">Tracking / AWB: <strong>{order.trackingNumber}</strong></p>}{order.shipment?.shippedAt && <p className="mt-1 text-xs text-muted">Dispatched {date(order.shipment.shippedAt)}</p>}{order.shipment?.deliveredAt && <p className="mt-1 text-xs text-muted">Delivered {date(order.shipment.deliveredAt)}</p>}{order.shipment?.trackingUrl && <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold underline">Track shipment with courier ↗</a>}</div></div>}
      </section>

      <div className="mt-7 grid gap-7 lg:grid-cols-[1.2fr_.8fr]">
        <div className="space-y-7">
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Items ordered</h2><div className="mt-5 divide-y divide-ink/10">{order.items.map((item,index)=><div key={`${item.productName}-${index}`} className="flex gap-4 py-4 first:pt-0 last:pb-0">{item.image && <img src={item.image} alt={item.productName} className="h-24 w-20 object-cover"/>}<div className="min-w-0 flex-1"><p className="text-sm font-semibold">{item.productName}</p><p className="mt-1 text-xs text-muted">{item.size || "Size not specified"} · Qty {item.quantity}</p><p className="mt-2 text-xs text-muted">{formatMoney(item.unitPrice ?? 0)} each</p></div><strong className="whitespace-nowrap text-sm">{formatMoney((item.unitPrice ?? 0) * item.quantity)}</strong></div>)}</div></section>
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Delivery address</h2><div className="mt-4 space-y-1 text-sm"><p className="font-semibold">{order.shippingAddress.fullName}</p><p>{order.shippingAddress.address}</p><p>{[order.shippingAddress.city,order.shippingAddress.state,order.shippingAddress.pincode].filter(Boolean).join(", ")}</p><p className="pt-2 text-xs text-muted">{order.shippingAddress.phone}</p><p className="text-xs text-muted">{order.shippingAddress.email}</p></div></section>
        </div>
        <aside className="space-y-7">
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Payment</h2><div className="mt-4 space-y-3 text-sm"><div className="flex justify-between gap-3"><span className="text-muted">Method</span><strong>{order.paymentMethod === "upi_manual" ? "UPI transfer" : order.paymentMethod === "cod" ? "Cash on Delivery" : "Online payment"}</strong></div><div className="flex justify-between gap-3"><span className="text-muted">Payment status</span><strong className="capitalize">{order.paymentMethod === "upi_manual" && order.paymentDetails?.verificationStatus === "pending" ? "Awaiting verification" : order.paymentMethod === "upi_manual" && order.paymentDetails?.verificationStatus === "rejected" ? "Rejected" : order.paymentStatus}</strong></div>{order.paymentDetails?.utr && <div className="flex justify-between gap-3"><span className="text-muted">UTR reference</span><strong>{order.paymentDetails.utr}</strong></div>}{order.codCollection?.collectedAt && <div className="flex justify-between gap-3"><span className="text-muted">Cash collected</span><strong>{date(order.codCollection.collectedAt)}</strong></div>}</div>
            {order.paymentReconciliationStatus === "required" && <div className="mt-5 flex gap-2 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><Clock3 size={16} className="shrink-0"/><p>Payment needs manual reconciliation. {order.paymentReconciliationReason}</p></div>}
            {order.paymentDetails?.verificationStatus === "rejected" && <p className="mt-4 text-xs text-red-700">UPI verification was rejected. {order.paymentDetails.rejectionReason}</p>}
            {order.paymentMethod === "cod" && order.paymentStatus === "pending" && <p className="mt-4 text-xs text-muted">Please pay the delivery amount when your order arrives.</p>}
          </section>
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Order summary</h2><div className="mt-5 space-y-3 text-sm"><div className="flex justify-between"><span className="text-muted">Subtotal</span><span>{formatMoney(order.subtotal)}</span></div><div className="flex justify-between"><span className="text-muted">Shipping</span><span>{order.shippingFee === 0 ? "Free" : formatMoney(order.shippingFee)}</span></div><div className="flex justify-between border-t border-ink/10 pt-4 text-base"><strong>Total</strong><strong>{formatMoney(order.total)}</strong></div></div></section>
        </aside>
      </div>
      {order.status !== "cancelled" && order.paymentMethod === "cod" && order.paymentStatus === "pending" && ["pending", "confirmed", "processing"].includes(order.status) && <section className="mt-7 border border-amber-300 bg-amber-50/60 p-5 sm:p-6"><h2 className="font-semibold">Cancel this order</h2><p className="mt-2 text-sm text-muted">You can cancel this Cash on Delivery order before it is dispatched. Reserved stock will be restored safely.</p><Button className="mt-4" variant="secondary" disabled={cancelMutation.isPending} onClick={() => { if (window.confirm(`Cancel order ${order.orderNumber}? This cannot be undone.`)) cancelMutation.mutate(); }}>{cancelMutation.isPending ? "Cancelling…" : "Cancel order"}</Button>{cancelMutation.isError && <p role="alert" className="mt-3 text-sm text-red-700">{(cancelMutation.error as Error).message}</p>}{cancelMutation.isSuccess && <p className="mt-3 text-sm text-green-700">Order cancelled successfully.</p>}</section>}
      {order.status === "cancelled" && order.cancellationReason && <p className="mt-5 text-sm text-muted">Cancellation reason: {order.cancellationReason}</p>}
      {order.refund?.processedAt && <p className="mt-3 text-sm text-muted">Refund recorded: ₹{Number(order.refund.amount ?? 0).toLocaleString("en-IN")} · Reference {order.refund.reference} · {date(order.refund.processedAt)}</p>}
      <div className="mt-8"><Link to="/account/orders"><Button variant="secondary">Back to my orders</Button></Link></div>
    </>}
  </div></Container>;
}
