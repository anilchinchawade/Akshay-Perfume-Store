import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminService } from "../services/adminService";

const reasons: Record<string, string> = { spam: "Spam", offensive: "Offensive language", fake: "Fake or misleading", irrelevant: "Irrelevant content", conflict_of_interest: "Conflict of interest", other: "Other" };
export function AdminReviewReportsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("pending");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ["admin", "review-reports", status], queryFn: () => adminService.reviewReports(status) });
  const mutation = useMutation({ mutationFn: ({ id, decision }: { id: string; decision: "under_review" | "dismiss" | "hide" | "reject" }) => adminService.reviewReportAction(id, decision, notes[id] || ""), onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "review-reports"] }); qc.invalidateQueries({ queryKey: ["admin", "reviews"] }); qc.invalidateQueries({ queryKey: ["product-reviews"] }); } });
  const reports = q.data?.data.reports ?? [];
  const tabs = ["pending", "under_review", "dismissed", "actioned"];
  return <div>
    <h1 className="font-serif text-3xl">Review reports</h1><p className="mt-2 text-sm text-stone-500">Investigate customer reports. Reviews remain visible until an administrator takes action.</p>
    <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{tabs.map(t => <div key={t} className="rounded-xl border bg-white p-4"><p className="text-xs capitalize text-stone-500">{t.replace("_", " ")}</p><p className="mt-1 text-2xl font-semibold">{q.data?.data.stats?.[t] ?? 0}</p></div>)}</div>
    <div className="mt-6 flex flex-wrap gap-2">{tabs.map(t => <button key={t} onClick={() => setStatus(t)} className={`rounded-full px-4 py-2 text-xs capitalize ${status === t ? "bg-stone-900 text-white" : "border bg-white text-stone-600"}`}>{t.replace("_", " ")}</button>)}</div>
    {q.isLoading ? <p className="py-10 text-sm text-stone-500">Loading reports…</p> : q.isError ? <p role="alert" className="py-8 text-sm text-red-600">{(q.error as Error).message}</p> : reports.length === 0 ? <p className="mt-6 rounded-xl border bg-white p-6 text-sm text-stone-500">No reports in this category.</p> : <div className="mt-5 space-y-4">{reports.map((r: any) => <article key={r._id} className="rounded-xl border bg-white p-5">
      <div className="flex flex-wrap justify-between gap-3"><div><p className="font-medium">{r.productId?.brand} · {r.productId?.name}</p><p className="mt-1 text-xs text-stone-500">Reported by {r.reporterId?.fullName || r.reporterId?.email || "Customer"} · {new Date(r.createdAt).toLocaleString("en-IN")}</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs capitalize text-amber-800">{r.status.replace("_", " ")}</span></div>
      <div className="mt-4 rounded-lg bg-stone-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Report reason: {reasons[r.reason] || r.reason}</p>{r.details && <p className="mt-2 text-sm text-stone-700">{r.details}</p>}</div>
      <div className="mt-4 border-t pt-4"><p className="text-xs text-stone-500">Reported review · {r.reviewId?.rating ?? "?"}/5 · {r.reviewId?.title ?? "Review unavailable"}</p><p className="mt-2 text-sm leading-6 text-stone-700">{r.reviewId?.comment ?? "The review is no longer available."}</p><p className="mt-2 text-xs text-stone-500">Author: {r.reviewId?.userId?.fullName || r.reviewId?.userId?.email || "Customer"}</p></div>
      {!["dismissed", "actioned"].includes(r.status) && <><label className="mt-4 block text-xs font-medium text-stone-600">Internal investigation note<textarea value={notes[r._id] ?? r.adminNote ?? ""} onChange={e => setNotes(v => ({ ...v, [r._id]: e.target.value }))} maxLength={500} rows={2} className="mt-1 w-full rounded-lg border p-2 text-sm" placeholder="Internal note (max 500 characters)"/></label><div className="mt-3 flex flex-wrap gap-2"><button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, decision: "under_review" })} className="rounded border px-3 py-2 text-xs">Investigate</button><button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, decision: "dismiss" })} className="rounded border px-3 py-2 text-xs">Dismiss report</button><button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, decision: "hide" })} className="rounded bg-stone-800 px-3 py-2 text-xs text-white">Uphold & hide review</button><button disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, decision: "reject" })} className="rounded bg-red-700 px-3 py-2 text-xs text-white">Uphold & reject review</button></div></>}
      {r.adminNote && <p className="mt-3 text-xs text-stone-500">Admin note: {r.adminNote}</p>}
    </article>)}</div>}
    {mutation.isError && <p role="alert" className="mt-4 text-sm text-red-600">{(mutation.error as Error).message}</p>}
  </div>;
}
