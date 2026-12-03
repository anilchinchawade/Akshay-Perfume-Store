import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Clock3, Package, Truck } from "lucide-react";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { accountService, type CustomerReturnRequest } from "@/features/account/services/accountService";
import { formatMoney } from "@/features/checkout/utils/formatMoney";

const stages = ["pending", "confirmed", "processing", "shipped", "delivered"] as const;
const labels: Record<string, string> = { pending: "Order placed", confirmed: "Confirmed", processing: "Preparing your order", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" };
const date = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const [requestType, setRequestType] = useState<"return" | "exchange">("return");
  const [reason, setReason] = useState<"changed_mind" | "damaged_defective" | "wrong_item" | "other">("changed_mind");
  const [condition, setCondition] = useState<"sealed_unopened" | "opened_used" | "damaged_package">("sealed_unopened");
  const [description, setDescription] = useState("");
  const [selectedItems, setSelectedItems] = useState<Record<number, number>>({});
  const [evidenceImages, setEvidenceImages] = useState<string[]>([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [evidenceError, setEvidenceError] = useState("");
  const query = useQuery({ queryKey: ["my-order", id], queryFn: () => accountService.order(id), enabled: Boolean(id) });
  const order = query.data?.data.order;
  const deliveredAt = order?.shipment?.deliveredAt || [...(order?.statusHistory ?? [])].reverse().find(entry => entry.status === "delivered")?.changedAt;
  const returnWindowOpen = Boolean(order?.status === "delivered" && deliveredAt && Date.now() <= new Date(deliveredAt).getTime() + 7 * 24 * 60 * 60 * 1000);
  const returnMutation = useMutation({
    mutationFn: () => accountService.submitReturnRequest(id, {
      requestType, reason, condition, description,
      items: Object.entries(selectedItems).filter(([, quantity]) => quantity > 0).map(([orderItemIndex, quantity]) => ({ orderItemIndex: Number(orderItemIndex), quantity })),
      evidenceImages,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-order", id] }); qc.invalidateQueries({ queryKey: ["my-notifications"] }); },
  });
  const cancelMutation = useMutation({
    mutationFn: () => accountService.cancelOrder(id, "Cancelled by customer"),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-order", id] }); qc.invalidateQueries({ queryKey: ["my-orders"] }); },
  });

  async function uploadEvidence(files: FileList | null) {
    if (!files?.length) return;
    setEvidenceError("");
    const chosen = Array.from(files);
    if (evidenceImages.length + chosen.length > 4) { setEvidenceError("You can upload up to four photos."); return; }
    if (chosen.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setEvidenceError("Use JPG, PNG or WEBP images up to 5 MB each."); return;
    }
    setUploadingEvidence(true);
    try {
      const signature = (await accountService.returnUploadSignature()).data;
      const uploaded: string[] = [];
      for (const file of chosen) {
        const body = new FormData();
        body.append("file", file);
        body.append("api_key", signature.apiKey);
        body.append("timestamp", String(signature.timestamp));
        body.append("folder", signature.folder);
        body.append("signature", signature.signature);
        const response = await fetch(`https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`, { method: "POST", body });
        const payload = await response.json() as { secure_url?: string; error?: { message?: string } };
        if (!response.ok || !payload.secure_url) throw new Error(payload.error?.message || "Evidence image upload failed.");
        uploaded.push(payload.secure_url);
      }
      setEvidenceImages(current => [...current, ...uploaded]);
    } catch (error) {
      setEvidenceError(error instanceof Error ? error.message : "Evidence image upload failed.");
    } finally {
      setUploadingEvidence(false);
    }
  }

  return <Container><div className="py-10 sm:py-14">
    <Link to="/account/orders" className="text-xs underline">← Back to order history</Link>
    {query.isLoading && <p className="mt-10 animate-pulse text-sm text-muted">Loading order details…</p>}
    {query.isError && <div role="alert" className="mt-8 border border-red-200 p-6"><p className="text-sm text-red-700">{(query.error as Error).message}</p><p className="mt-2 text-xs text-muted">If this order does not belong to your account, it will not be shown.</p></div>}
    {order && <>
      <div className="mt-8 flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">Order details</p><h1 className="mt-2 font-display text-3xl sm:text-4xl">{order.orderNumber}</h1><p className="mt-2 text-xs text-muted">Placed {date(order.createdAt)}</p></div><span className="border border-ink/15 px-4 py-2 text-xs font-semibold uppercase tracking-wider">{labels[order.status] ?? order.status}</span></div>

      <section className="mt-8 border border-ink/10 p-5 sm:p-7"><div className="flex items-center gap-2"><Package size={18} /><h2 className="font-display text-2xl">Order progress</h2></div>
        {order.status === "cancelled" ? <div className="mt-6 border-l-2 border-red-500 pl-4"><p className="font-semibold text-red-700">Order cancelled</p>{order.statusHistory.filter(h => h.status === "cancelled").map((h, i) => <p key={i} className="mt-1 text-xs text-muted">{date(h.changedAt)}{h.note ? ` · ${h.note}` : ""}</p>)}</div> : <ol className="mt-7 grid gap-5 sm:grid-cols-5">{stages.map((stage, index) => {
          const history = order.statusHistory.filter(h => h.status === stage);
          const currentIndex = stages.indexOf(order.status as typeof stages[number]);
          const passed = currentIndex >= index;
          return <li key={stage} className="relative flex gap-3 sm:block"><div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink/20">{passed ? <CheckCircle2 size={17} className="text-sage" /> : <Circle size={17} className="text-muted" />}</div><div className="sm:mt-3"><p className={`text-sm font-semibold ${passed ? "text-ink" : "text-muted"}`}>{labels[stage]}</p>{history.length > 0 ? history.map((h, i) => <p key={i} className="mt-1 text-xs text-muted">{date(h.changedAt)}</p>) : stage === "pending" ? <p className="mt-1 text-xs text-muted">{date(order.createdAt)}</p> : passed ? <p className="mt-1 text-xs text-muted">Completed · date unavailable</p> : <p className="mt-1 text-xs text-muted">Not yet reached</p>}</div></li>;
        })}</ol>}
        {order.statusHistory.some(h => h.note) && <div className="mt-6 border-t border-ink/10 pt-4"><p className="text-xs font-semibold uppercase tracking-wider text-muted">Updates</p><ul className="mt-2 space-y-2">{order.statusHistory.map((h, i) => <li key={i} className="text-xs text-muted">{date(h.changedAt)} · {h.note || labels[h.status]}</li>)}</ul></div>}
        {(order.trackingNumber || order.shipment?.courierName) && <div className="mt-5 flex items-start gap-3 border-t border-ink/10 pt-5"><Truck size={18} /><div className="min-w-0"><p className="text-xs uppercase tracking-wider text-muted">Shipment details</p>{order.shipment?.courierName && <p className="mt-1 text-sm font-semibold">{order.shipment.courierName}</p>}{order.trackingNumber && <p className="mt-1 text-sm">Tracking / AWB: <strong>{order.trackingNumber}</strong></p>}{order.shipment?.shippedAt && <p className="mt-1 text-xs text-muted">Dispatched {date(order.shipment.shippedAt)}</p>}{order.shipment?.deliveredAt && <p className="mt-1 text-xs text-muted">Delivered {date(order.shipment.deliveredAt)}</p>}{order.shipment?.trackingUrl && <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold underline">Track shipment with courier ↗</a>}</div></div>}
      </section>

      <div className="mt-7 grid gap-7 lg:grid-cols-[1.2fr_.8fr]">
        <div className="space-y-7">
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Items ordered</h2><div className="mt-5 divide-y divide-ink/10">{order.items.map((item, index) => <div key={`${item.productName}-${index}`} className="flex gap-4 py-4 first:pt-0 last:pb-0">{item.image && <img src={item.image} alt={item.productName} className="h-24 w-20 object-cover" />}<div className="min-w-0 flex-1"><p className="text-sm font-semibold">{item.productName}</p><p className="mt-1 text-xs text-muted">{item.size || "Size not specified"} · Qty {item.quantity}</p><p className="mt-2 text-xs text-muted">{formatMoney(item.unitPrice ?? 0)} each</p></div><strong className="whitespace-nowrap text-sm">{formatMoney((item.unitPrice ?? 0) * item.quantity)}</strong></div>)}</div></section>
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Delivery address</h2><div className="mt-4 space-y-1 text-sm"><p className="font-semibold">{order.shippingAddress.fullName}</p><p>{order.shippingAddress.address}</p><p>{[order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.pincode].filter(Boolean).join(", ")}</p><p className="pt-2 text-xs text-muted">{order.shippingAddress.phone}</p><p className="text-xs text-muted">{order.shippingAddress.email}</p></div></section>
        </div>
        <aside className="space-y-7">
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Payment</h2><div className="mt-4 space-y-3 text-sm"><div className="flex justify-between gap-3"><span className="text-muted">Method</span><strong>{order.paymentMethod === "upi_manual" ? "UPI transfer" : order.paymentMethod === "cod" ? "Cash on Delivery" : "Online payment"}</strong></div><div className="flex justify-between gap-3"><span className="text-muted">Payment status</span><strong className="capitalize">{order.paymentMethod === "upi_manual" && order.paymentDetails?.verificationStatus === "pending" ? "Awaiting verification" : order.paymentMethod === "upi_manual" && order.paymentDetails?.verificationStatus === "rejected" ? "Rejected" : order.paymentStatus}</strong></div>{order.paymentDetails?.utr && <div className="flex justify-between gap-3"><span className="text-muted">UTR reference</span><strong>{order.paymentDetails.utr}</strong></div>}{order.codCollection?.collectedAt && <div className="flex justify-between gap-3"><span className="text-muted">Cash collected</span><strong>{date(order.codCollection.collectedAt)}</strong></div>}</div>
            {order.paymentReconciliationStatus === "required" && <div className="mt-5 flex gap-2 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><Clock3 size={16} className="shrink-0" /><p>Payment needs manual reconciliation. {order.paymentReconciliationReason}</p></div>}
            {order.paymentDetails?.verificationStatus === "rejected" && <p className="mt-4 text-xs text-red-700">UPI verification was rejected. {order.paymentDetails.rejectionReason}</p>}
            {order.paymentMethod === "cod" && order.paymentStatus === "pending" && <p className="mt-4 text-xs text-muted">Please pay the delivery amount when your order arrives.</p>}
          </section>
          <section className="border border-ink/10 p-5 sm:p-7"><h2 className="font-display text-2xl">Order summary</h2><div className="mt-5 space-y-3 text-sm"><div className="flex justify-between"><span className="text-muted">Subtotal</span><span>{formatMoney(order.subtotal)}</span></div><div className="flex justify-between"><span className="text-muted">Shipping</span><span>{order.shippingFee === 0 ? "Free" : formatMoney(order.shippingFee)}</span></div><div className="flex justify-between border-t border-ink/10 pt-4 text-base"><strong>Total</strong><strong>{formatMoney(order.total)}</strong></div></div></section>
        </aside>
      </div>
      {order.status !== "cancelled" && order.paymentMethod === "cod" && order.paymentStatus === "pending" && ["pending", "confirmed", "processing"].includes(order.status) && <section className="mt-7 border border-amber-300 bg-amber-50/60 p-5 sm:p-6"><h2 className="font-semibold">Cancel this order</h2><p className="mt-2 text-sm text-muted">You can cancel this Cash on Delivery order before it is dispatched. Reserved stock will be restored safely.</p><Button className="mt-4" variant="secondary" disabled={cancelMutation.isPending} onClick={() => { if (window.confirm(`Cancel order ${order.orderNumber}? This cannot be undone.`)) cancelMutation.mutate(); }}>{cancelMutation.isPending ? "Cancelling…" : "Cancel order"}</Button>{cancelMutation.isError && <p role="alert" className="mt-3 text-sm text-red-700">{(cancelMutation.error as Error).message}</p>}{cancelMutation.isSuccess && <p className="mt-3 text-sm text-green-700">Order cancelled successfully.</p>}</section>}
      {order.status === "cancelled" && order.cancellationReason && <p className="mt-5 text-sm text-muted">Cancellation reason: {order.cancellationReason}</p>}
      {order.refund?.processedAt && <p className="mt-3 text-sm text-muted">Refund recorded: ₹{Number(order.refund.amount ?? 0).toLocaleString("en-IN")} · Reference {order.refund.reference} · {date(order.refund.processedAt)}</p>}

      {order.returnRequest ? <ReturnRequestSummary request={order.returnRequest} /> : returnWindowOpen ? <section className="mt-8 border border-ink/15 p-5 sm:p-7">
        <p className="eyebrow">After-delivery support</p><h2 className="mt-2 font-display text-2xl">Request a return or exchange</h2>
        <p className="mt-2 text-sm text-muted">You can submit a request within 7 days of delivery. All requests are subject to product-condition inspection and store approval.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">Request type<select value={requestType} onChange={event => setRequestType(event.target.value as "return" | "exchange")} className="mt-1 w-full border border-ink/20 bg-white p-2"><option value="return">Return</option><option value="exchange">Exchange</option></select></label>
          <label className="text-sm">Reason<select value={reason} onChange={event => setReason(event.target.value as typeof reason)} className="mt-1 w-full border border-ink/20 bg-white p-2"><option value="changed_mind">Changed my mind</option><option value="damaged_defective">Damaged / defective product</option><option value="wrong_item">Wrong item received</option><option value="other">Other</option></select></label>
          <label className="text-sm sm:col-span-2">Product condition<select value={condition} onChange={event => setCondition(event.target.value as typeof condition)} className="mt-1 w-full border border-ink/20 bg-white p-2"><option value="sealed_unopened">Sealed and unopened</option><option value="opened_used">Opened / used</option><option value="damaged_package">Packaging damaged</option></select></label>
        </div>
        {reason === "changed_mind" && condition !== "sealed_unopened" && <p className="mt-3 text-xs text-red-700">Change-of-mind requests require the product to be sealed and unopened. For a damaged or incorrect product, choose the relevant reason.</p>}
        <div className="mt-6"><p className="text-sm font-semibold">Select products and quantities</p><div className="mt-3 divide-y divide-ink/10">{order.items.map((item, index) => <div key={`${item.productName}-${index}`} className="flex flex-wrap items-center gap-3 py-3"><label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(selectedItems[index])} onChange={event => setSelectedItems(current => { const next = { ...current }; if (event.target.checked) next[index] = 1; else delete next[index]; return next; })} /><span>{item.productName} · {item.size || "Size not specified"} (ordered {item.quantity})</span></label>{selectedItems[index] ? <label className="text-xs">Qty <input type="number" min={1} max={item.quantity} value={selectedItems[index]} onChange={event => setSelectedItems(current => ({ ...current, [index]: Math.max(1, Math.min(item.quantity, Number(event.target.value) || 1)) }))} className="ml-1 w-16 border border-ink/20 p-1" /></label> : null}</div>)}</div></div>
        <label className="mt-5 block text-sm">Additional details<textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} rows={3} placeholder="Describe the issue or the reason for your request…" className="mt-1 w-full border border-ink/20 p-3" /></label>
        
        <div className="mt-5"><label className="block text-sm font-semibold">Supporting photos (optional, up to 4)<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploadingEvidence || evidenceImages.length >= 4} onChange={event => { void uploadEvidence(event.target.files); event.currentTarget.value = ""; }} className="mt-2 block w-fit border border-gray-300 px-2 py-1 text-center text-xs text-gray-600 rounded file:mr-2 file:border-0 file:bg-transparent file:font-medium file:text-blue-600 hover:file:text-blue-700" /></label><p className="mt-1 text-xs text-muted">JPG, PNG or WEBP; maximum 5 MB per photo. Photos are uploaded securely before submitting the request.</p>{uploadingEvidence && <p className="mt-2 text-xs text-muted">Uploading photos…</p>}{evidenceError && <p role="alert" className="mt-2 text-xs text-red-700">{evidenceError}</p>}{evidenceImages.length > 0 && <div className="mt-3 flex flex-wrap gap-3">{evidenceImages.map((url, index) => <div key={url} className="relative"><img src={url} alt={`Return evidence ${index + 1}`} className="h-20 w-20 object-cover" /><button type="button" onClick={() => setEvidenceImages(current => current.filter(image => image !== url))} className="mt-1 block text-xs underline">Remove photo</button></div>)}</div>}</div>
        <Button className="mt-6" disabled={returnMutation.isPending || uploadingEvidence || Object.keys(selectedItems).length === 0 || (reason === "changed_mind" && condition !== "sealed_unopened") || (reason === "other" && condition !== "sealed_unopened")} onClick={() => returnMutation.mutate()}>{returnMutation.isPending ? "Submitting request…" : "Submit return / exchange request"}</Button>
        {returnMutation.isError && <p role="alert" className="mt-3 text-sm text-red-700">{(returnMutation.error as Error).message}</p>}
        <p className="mt-3 text-xs text-muted">One consolidated return/exchange request is accepted per order. You can select multiple items above.</p>
      </section> : order.status === "delivered" && <p className="mt-8 border border-ink/10 p-5 text-sm text-muted">The 7-day return/exchange request period has ended, or the delivery date is not recorded. Please contact the store if you need assistance.</p>}
      <div className="mt-8"><Link to="/account/orders"><Button variant="secondary">Back to my orders</Button></Link></div>
    </>}
  </div></Container>;
}


function ReturnRequestSummary({ request }: { request: CustomerReturnRequest }) {
  const statusLabels: Record<CustomerReturnRequest["status"], string> = {
    submitted: "Submitted – awaiting review", under_review: "Under review", approved: "Approved",
    rejected: "Rejected", return_shipped: "Return shipment in progress", received: "Returned item received", exchange_shipped: "Replacement dispatched", completed: "Completed",
  };
  const events = [
    { key: "submitted", title: "Request submitted", at: request.requestedAt || request.createdAt, note: request.description },
    ...(request.reviewHistory ?? []).map((entry, index) => ({ key: `review-${index}`, title: entry.status === "under_review" ? "Under review" : entry.status === "approved" ? "Request approved" : "Request rejected", at: entry.changedAt, note: entry.note })),
    ...(request.processingHistory ?? []).map((entry, index) => ({ key: `processing-${index}`, title: entry.action === "received" ? "Returned parcel received" : entry.action === "refund_processed" ? "Refund processed" : entry.action === "exchange_dispatched" ? "Replacement dispatched" : "Replacement delivered", at: entry.changedAt, note: entry.note })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  return <section id="return-tracking" className="mt-8 scroll-mt-24 border border-ink/15 p-5 sm:p-7">
    <p className="eyebrow">After-delivery support</p><h2 className="mt-2 font-display text-2xl">Your {request.requestType} request</h2>
    <p className="mt-3 text-sm font-semibold">Current status: {statusLabels[request.status]}</p>
    <p className="mt-1 text-xs text-muted">Submitted {date(request.requestedAt || request.createdAt)}</p>
    <div className="mt-5"><h3 className="text-sm font-semibold">Request tracking history</h3><ol className="mt-3 space-y-4 border-l border-ink/15 pl-4">{events.map((event) => <li key={event.key} className="relative"><span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-gold bg-white" /><p className="text-sm font-semibold">{event.title}</p><p className="mt-0.5 text-xs text-muted">{date(event.at)}</p>{event.note && event.key !== "submitted" && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{event.note}</p>}</li>)}</ol></div>
    <div className="mt-5 space-y-2 text-sm"><p>Reason: <strong>{request.reason.replaceAll("_", " ")}</strong></p><p>Condition reported: <strong>{request.condition.replaceAll("_", " ")}</strong></p>{request.description && <p className="text-muted">{request.description}</p>}</div>
    <ul className="mt-4 list-disc pl-5 text-sm">{request.items.map((item, index) => <li key={`${item.orderItemIndex}-${index}`}>{item.productName}{item.size ? ` · ${item.size}` : ""} · Qty {item.quantity}</li>)}</ul>
    {request.evidenceImages.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{request.evidenceImages.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Evidence ${index + 1}`} className="h-16 w-16 object-cover" /></a>)}</div>}
    {request.adminNote && <div className="mt-4 border-l-2 border-gold bg-beige/40 p-3 text-sm"><p className="font-semibold">Latest store update</p><p className="mt-1 whitespace-pre-wrap">{request.adminNote}</p>{request.reviewedAt && <p className="mt-1 text-xs text-muted">Updated {date(request.reviewedAt)}</p>}</div>}
    {request.settlement?.outcome === "refund" && request.settlement.state === "completed" && <div className="mt-5 border border-green-200 bg-green-50/50 p-4 text-sm"><p className="font-semibold">Refund completed</p><p className="mt-1">Refund amount: {formatMoney(request.settlement.refundAmount ?? 0)}</p>{request.settlement.shippingRefund ? <p>Shipping refunded: {formatMoney(request.settlement.shippingRefund)}</p> : null}{request.settlement.refundReference && <p>Refund reference: <strong>{request.settlement.refundReference}</strong></p>}<p className="mt-1 text-xs text-muted">Processed {date(request.settlement.processedAt)}</p></div>}
    {request.settlement?.outcome === "exchange" && <div className="mt-5 border border-ink/10 p-4 text-sm"><p className="font-semibold">Replacement shipment</p>{request.settlement.replacementItems?.map((item, index) => <p key={`${item.productName}-${index}`} className="mt-1">{item.productName}{item.size ? ` · ${item.size}` : ""} · Qty {item.quantity}</p>)}{request.settlement.courierName && <p className="mt-2">Courier: {request.settlement.courierName}</p>}{request.settlement.trackingNumber && <p>Tracking/AWB: <strong>{request.settlement.trackingNumber}</strong></p>}{request.settlement.trackingUrl && <a className="mt-2 inline-block underline" href={request.settlement.trackingUrl} target="_blank" rel="noreferrer">Track replacement shipment →</a>}{request.settlement.shippedAt && <p className="mt-1 text-xs text-muted">Dispatched {date(request.settlement.shippedAt)}</p>}{request.settlement.deliveredAt && <p className="mt-1 text-xs text-muted">Delivered {date(request.settlement.deliveredAt)}</p>}</div>}
    <p className="mt-4 text-xs text-muted">Status updates are shown using timestamps recorded by the store. Refunds are recorded after external payment processing; replacement tracking is shown when shipment details are provided.</p>
  </section>;
}
