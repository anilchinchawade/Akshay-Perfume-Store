import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminService } from "../services/adminService";

const statuses = ["confirmed", "processing", "shipped", "delivered", "cancelled"];

export function AdminOrdersPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "orders"], queryFn: adminService.orders });
  const [values, setValues] = useState<Record<string, { status: string; tracking: string; courier: string; trackingUrl: string }>>({});
  const [refundValues, setRefundValues] = useState<Record<string, { reference: string; amount: string }>>({});

  const m = useMutation({
    mutationFn: ({ id, status, tracking, courier, trackingUrl }: { id: string; status: string; tracking: string; courier: string; trackingUrl: string }) => adminService.updateOrder(id, status, tracking, courier, trackingUrl),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });
  const refundMutation = useMutation({
    mutationFn: ({ id, reference, amount }: { id: string; reference: string; amount: number }) => adminService.refundAndCancelOrder(id, reference, amount),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });
  const codMutation = useMutation({
    mutationFn: (id: string) => adminService.markCodPaid(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });

  return <div>
    <h1 className="mb-6 font-serif text-3xl">Orders</h1>
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full min-w-[1050px] text-left text-sm">
        <thead className="bg-stone-50 text-xs uppercase text-stone-500">
          <tr>
            <th className="p-4">Order</th><th>Customer</th><th>Total</th><th>Payment</th>
            <th>Shipment / status</th><th>COD collection</th><th></th>
          </tr>
        </thead>
        <tbody>
          {q.data?.data.orders.map(o => {
            const v = values[o._id] || { status: o.status, tracking: o.trackingNumber || "", courier: o.shipment?.courierName || "", trackingUrl: o.shipment?.trackingUrl || "" };
            const canCollectCod = o.paymentMethod === "cod" && o.status === "delivered" && o.paymentStatus === "pending";
            const canRefund = ["upi_manual", "razorpay"].includes(o.paymentMethod) && o.paymentStatus === "paid" && ["pending", "confirmed", "processing"].includes(o.status);
            const canRecoverRefund = o.paymentStatus === "refunded" && o.status === "cancelled" && o.inventoryStatus === "releasing" && Boolean(o.refund?.reference);
            const refundValue = refundValues[o._id] || { reference: o.refund?.reference || "", amount: String(o.refund?.amount ?? o.total) };
            return <tr key={o._id} className="border-t align-top">
              <td className="p-4"><b>{o.orderNumber}</b><p className="text-xs text-stone-400">{new Date(o.createdAt).toLocaleDateString("en-IN")}</p></td>
              <td>{o.userId?.fullName || o.userId?.email || "Customer"}</td>
              <td>₹{o.total.toLocaleString("en-IN")}</td>
              <td>
                <p className="font-medium uppercase">{o.paymentMethod === "upi_manual" ? "UPI" : o.paymentMethod}</p>
                <p className={`text-xs capitalize ${o.paymentStatus === "paid" ? "text-green-700" : "text-amber-700"}`}>{o.paymentStatus}</p>
                {o.codCollection?.collectedAt && <p className="mt-1 text-xs text-stone-500">Collected {new Date(o.codCollection.collectedAt).toLocaleString("en-IN")}</p>}
              </td>
              <td className="min-w-[290px] p-3">
                <div className="space-y-2">
                  <select value={v.status} onChange={e => setValues(state => ({ ...state, [o._id]: { ...v, status: e.target.value } }))} className="w-full rounded border p-2">
                    {["pending", ...statuses].map(status => <option key={status} value={status}>{status}</option>)}
                  </select>
                  <input value={v.courier} onChange={e => setValues(state => ({ ...state, [o._id]: { ...v, courier: e.target.value } }))} className="w-full rounded border p-2" placeholder="Courier / delivery partner" />
                  <input value={v.tracking} onChange={e => setValues(state => ({ ...state, [o._id]: { ...v, tracking: e.target.value } }))} className="w-full rounded border p-2" placeholder="Tracking / AWB number" />
                  <input value={v.trackingUrl} onChange={e => setValues(state => ({ ...state, [o._id]: { ...v, trackingUrl: e.target.value } }))} className="w-full rounded border p-2" placeholder="Tracking URL (https://...)" />
                  {o.shipment?.shippedAt && <p className="text-xs text-stone-500">Dispatched {new Date(o.shipment.shippedAt).toLocaleString("en-IN")}</p>}
                  {o.shipment?.deliveredAt && <p className="text-xs text-stone-500">Delivered {new Date(o.shipment.deliveredAt).toLocaleString("en-IN")}</p>}
                </div>
              </td>
              <td className="min-w-[220px] p-3">
                {canCollectCod ? <button
                  disabled={codMutation.isPending}
                  onClick={() => {
                    const confirmed = window.confirm(`Confirm that ₹${o.total.toLocaleString("en-IN")} cash was actually collected for order ${o.orderNumber}? This will mark the payment as Paid.`);
                    if (confirmed) codMutation.mutate(o._id);
                  }}
                  className="rounded bg-green-700 px-3 py-2 text-xs text-white disabled:opacity-50"
                >Mark COD as Paid</button> : canRefund ? <div className="space-y-2">
                  <p className="text-xs font-semibold text-amber-800">Full refund required before cancellation</p>
                  <input value={refundValue.reference} onChange={e => setRefundValues(state => ({ ...state, [o._id]: { ...refundValue, reference: e.target.value } }))} className="w-full rounded border p-2 text-xs" placeholder="Bank / UPI refund reference" />
                  <input type="number" min="0.01" step="0.01" value={refundValue.amount} onChange={e => setRefundValues(state => ({ ...state, [o._id]: { ...refundValue, amount: e.target.value } }))} className="w-full rounded border p-2 text-xs" placeholder="Refund amount" />
                  <button disabled={refundMutation.isPending || refundValue.reference.trim().length < 6 || Number(refundValue.amount) !== o.total} onClick={() => { const confirmed = window.confirm(`Have you already transferred the full refund of ₹${o.total.toLocaleString("en-IN")} for ${o.orderNumber} outside this application? Only confirm after the actual refund is processed. This will cancel the order and restore stock.`); if (confirmed) refundMutation.mutate({ id: o._id, reference: refundValue.reference.trim(), amount: Number(refundValue.amount) }); }} className="rounded bg-amber-700 px-3 py-2 text-xs text-white disabled:opacity-50">Confirm refund & cancel</button>
                </div> : canRecoverRefund ? <div className="space-y-2"><p className="text-xs text-amber-800">Refund recorded; stock restoration needs recovery.</p><button disabled={refundMutation.isPending} onClick={() => refundMutation.mutate({ id: o._id, reference: o.refund?.reference || "", amount: Number(o.refund?.amount ?? o.total) })} className="rounded bg-amber-700 px-3 py-2 text-xs text-white disabled:opacity-50">Retry stock restoration</button></div> : o.paymentMethod === "cod" && o.paymentStatus === "pending" ? <span className="text-xs text-stone-500">Available after Delivered</span> : <span className="text-xs text-stone-400">—</span>}
                {o.refund?.processedAt && <p className="mt-2 text-xs text-green-700">Refund {o.refund.reference} recorded</p>}
              </td>
              <td><button disabled={m.isPending} onClick={() => m.mutate({ id: o._id, status: v.status, tracking: v.tracking, courier: v.courier, trackingUrl: v.trackingUrl })} className="rounded bg-[#242321] px-3 py-2 text-xs text-white disabled:opacity-50">Save</button></td>
            </tr>;
          })}
        </tbody>
      </table>
      {q.isLoading && <p className="p-6 text-sm">Loading orders…</p>}
      {q.isError && <p className="p-6 text-sm text-red-600">{(q.error as Error).message}</p>}
      {q.data?.data.orders.length === 0 && <p className="p-6 text-sm text-stone-500">No orders yet.</p>}
    </div>
    {m.isSuccess && <p className="mt-3 text-sm text-green-700">Order updated.</p>}
    {m.isError && <p className="mt-3 text-sm text-red-600">{(m.error as Error).message}</p>}
    {codMutation.isSuccess && <p className="mt-3 text-sm text-green-700">COD collection recorded. Payment status is now Paid.</p>}
    {codMutation.isError && <p className="mt-3 text-sm text-red-600">{(codMutation.error as Error).message}</p>}
    {refundMutation.isSuccess && <p className="mt-3 text-sm text-green-700">Refund recorded, order cancelled and stock restored.</p>}
    {refundMutation.isError && <p className="mt-3 text-sm text-red-600">{(refundMutation.error as Error).message}</p>}
  </div>;
}
