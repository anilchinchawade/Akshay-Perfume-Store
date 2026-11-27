import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminService, type AdminUpiSubmission } from "../services/adminService";

type SubmissionStatus = "pending" | "approved" | "rejected";
const tabs: { label: string; value: SubmissionStatus }[] = [
  { label: "Awaiting verification", value: "pending" },
  { label: "Approved", value: "approved" },
  { label: "Rejected", value: "rejected" }
];
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value || 0);
const dateTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function getOrder(submission: AdminUpiSubmission) {
  return typeof submission.orderId === "string" ? null : submission.orderId;
}

export function AdminUpiPaymentsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SubmissionStatus>("pending");
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const query = useQuery({ queryKey: ["admin", "upi-submissions", status], queryFn: () => adminService.upiSubmissions(status) });
  const review = useMutation({
    mutationFn: ({ id, decision, reason }: { id: string; decision: "approve" | "reject"; reason?: string }) => adminService.reviewUpiSubmission(id, decision, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "upi-submissions"] })
  });

  const submissions = query.data?.data.submissions ?? [];
  return <section>
    <div className="mb-6">
      <p className="text-xs uppercase tracking-[.2em] text-[#a17b45]">Manual UPI payments</p>
      <h1 className="mt-2 font-serif text-3xl">UPI payment verification</h1>
      <p className="mt-2 max-w-3xl text-sm text-stone-600">Compare each UTR and the order amount with the actual credit in your business bank or UPI account before approving.</p>
    </div>

    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <strong>Verification required:</strong> Do not approve based only on the submitted UTR or screenshot. Confirm that the exact amount has reached your business account. Approval marks the order as paid and confirms it.
    </div>

    <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="UPI submission status">
      {tabs.map(tab => <button key={tab.value} type="button" onClick={() => setStatus(tab.value)} className={`rounded-lg px-4 py-2 text-sm ${status === tab.value ? "bg-[#242321] text-white" : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"}`}>{tab.label}</button>)}
    </div>

    {query.isLoading && <p className="rounded-xl border bg-white p-6 text-sm text-stone-500">Loading UPI submissions…</p>}
    {query.isError && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">Could not load UPI submissions: {(query.error as Error).message}<button type="button" onClick={() => query.refetch()} className="ml-3 underline">Retry</button></div>}
    {!query.isLoading && !query.isError && submissions.length === 0 && <div className="rounded-xl border bg-white p-8 text-center text-sm text-stone-500">No {status} UPI submissions found.</div>}

    <div className="space-y-4">
      {submissions.map(submission => {
        const order = getOrder(submission);
        const expired = Boolean(order?.reservationExpiresAt && new Date(order.reservationExpiresAt).getTime() <= Date.now());
        const heldForReconciliation = order?.paymentReconciliationStatus === "required" && order.inventoryStatus === "reserved";
        return <article key={submission._id} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Order {submission.orderNumber}</h2>
              <p className="mt-1 text-xs text-stone-500">Submitted {dateTime(submission.createdAt)}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${submission.status === "approved" ? "bg-green-100 text-green-800" : submission.status === "rejected" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{submission.status}</span>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-xs text-stone-500">Customer</p><p className="mt-1 text-sm font-medium">{submission.userId?.fullName || "Customer"}</p><p className="text-xs text-stone-500">{submission.userId?.email || ""}</p><p className="text-xs text-stone-500">{submission.userId?.phone || ""}</p></div>
            <div><p className="text-xs text-stone-500">Order amount</p><p className="mt-1 text-lg font-semibold">{order ? money(order.total) : "Order details unavailable"}</p><p className="text-xs capitalize text-stone-500">Payment: {order?.paymentStatus || "unknown"}</p></div>
            <div><p className="text-xs text-stone-500">UTR / transaction reference</p><p className="mt-1 break-all font-mono text-sm font-semibold">{submission.utr}</p></div>
            <div><p className="text-xs text-stone-500">Inventory reservation</p><p className="mt-1 text-sm capitalize">{order?.inventoryStatus || "unknown"}</p>{order?.reservationExpiresAt && <p className={`text-xs ${expired ? "text-red-600" : "text-stone-500"}`}>{expired ? "Reservation time elapsed" : `Reserved until ${dateTime(order.reservationExpiresAt)}`}</p>}</div>
          </div>

          {order?.items?.length ? <div className="mt-4 border-t border-stone-100 pt-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Items</p><ul className="space-y-1 text-sm text-stone-700">{order.items.map((item, index) => <li key={`${item.productName}-${index}`}>{item.productName}{item.size ? ` (${item.size})` : ""} × {item.quantity} — {money(item.unitPrice * item.quantity)}</li>)}</ul></div> : null}

          {submission.screenshotUrl && <p className="mt-4 text-sm"><a href={submission.screenshotUrl} target="_blank" rel="noreferrer" className="text-[#9a7440] underline">Open customer payment screenshot</a></p>}
          {submission.rejectionReason && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Reason: {submission.rejectionReason}</p>}

          {submission.status === "pending" && <div className="mt-5 border-t border-stone-100 pt-4">
            <label className="mb-2 block text-xs font-medium text-stone-600" htmlFor={`reason-${submission._id}`}>Rejection reason (required when rejecting)</label>
            <textarea id={`reason-${submission._id}`} value={rejectionReasons[submission._id] || ""} onChange={event => setRejectionReasons(current => ({ ...current, [submission._id]: event.target.value }))} rows={2} maxLength={500} className="w-full rounded-lg border border-stone-300 p-3 text-sm outline-none focus:border-[#a17b45]" placeholder="e.g. Payment not received or amount does not match" />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={review.isPending || !order || order.inventoryStatus !== "reserved" || order.status === "cancelled"} onClick={() => { if (window.confirm(`Have you verified receipt of ${money(order?.total || 0)} in the business account for order ${submission.orderNumber}? For an expired reservation, stock has been held pending this manual check.`)) review.mutate({ id: submission._id, decision: "approve" }); }} className="rounded-lg bg-[#242321] px-4 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-40">{heldForReconciliation || expired ? "Approve after bank verification" : "Approve payment"}</button>
              <button type="button" disabled={review.isPending} onClick={() => { const reason = (rejectionReasons[submission._id] || "").trim(); if (reason && window.confirm(`Reject the UPI payment submission for order ${submission.orderNumber}?`)) review.mutate({ id: submission._id, decision: "reject", reason }); }} className="rounded-lg border border-red-300 px-4 py-2 text-sm text-red-700 disabled:cursor-not-allowed disabled:opacity-40">Reject submission</button>
              {(heldForReconciliation || expired) && <p className="basis-full rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Reservation expired. Stock is intentionally held while you check whether the customer transferred money. Approve only after confirming the matching credit. If no credit exists, reject with a reason to release stock safely.</p>}
              {(!order || order.inventoryStatus !== "reserved" || order.status === "cancelled") && <p className="basis-full text-xs text-red-600">Stock is not currently reserved. Do not approve this payment from this screen; contact the customer and reconcile/refund separately.</p>}
            </div>
          </div>}
        </article>;
      })}
    </div>
    {review.isSuccess && <p className="mt-4 text-sm text-green-700">UPI submission reviewed successfully.</p>}
    {review.isError && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">Review failed: {(review.error as Error).message}</p>}
  </section>;
}
