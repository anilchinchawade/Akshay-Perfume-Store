import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminService, type AdminReview } from "../services/adminService";

export function AdminReviewsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("pending");
  const [rating, setRating] = useState<number | "">("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const params = useMemo(() => ({ status, rating, search, sort, page, limit: 20 }), [status, rating, search, sort, page]);
  const q = useQuery({ queryKey: ["admin", "reviews", params], queryFn: () => adminService.reviews(params) });
  const mutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "approved" | "rejected" | "hidden" }) => adminService.moderateReview(id, nextStatus, notes[id] || ""),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "reviews"] }); qc.invalidateQueries({ queryKey: ["admin", "dashboard"] }); qc.invalidateQueries({ queryKey: ["product-reviews"] }); },
  });
  const stats = q.data?.data.stats;
  const reviews = q.data?.data.reviews ?? [];
  const tabs = ["pending", "approved", "rejected", "hidden"];
  const action = (r: AdminReview, nextStatus: "approved" | "rejected" | "hidden", label: string, cls: string) =>
    <button key={nextStatus} disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, nextStatus })} className={`rounded px-3 py-2 text-xs font-medium disabled:opacity-50 ${cls}`}>{label}</button>;
  return <div>
    <div className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="font-serif text-3xl">Review management</h1><p className="mt-2 text-sm text-stone-500">Moderate customer feedback and maintain a review audit trail.</p></div><div className="text-sm text-stone-500">Approved average: <strong className="text-stone-900">{stats?.averageRating?.toFixed(1) ?? "—"}/5</strong></div></div>
    <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">{[["Total",stats?.total],["Pending",stats?.pending],["Approved",stats?.approved],["Rejected",stats?.rejected],["Hidden",stats?.hidden]].map(([label,value])=><div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p></div>)}</div>
    <div className="mt-6 flex flex-wrap gap-2">{tabs.map(tab=><button key={tab} onClick={()=>{setStatus(tab);setPage(1);}} className={`rounded-full px-4 py-2 text-xs capitalize ${status===tab?"bg-stone-900 text-white":"border bg-white text-stone-600"}`}>{tab}</button>)}</div>
    <div className="mt-4 grid gap-3 md:grid-cols-[1fr_150px_170px]"><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search customer, product or review" className="rounded-lg border bg-white px-3 py-2 text-sm"/><select value={rating} onChange={e=>{setRating(e.target.value?Number(e.target.value):"");setPage(1);}} className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="">All ratings</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} stars</option>)}</select><select value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}} className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="highest">Highest rating</option><option value="lowest">Lowest rating</option></select></div>
    {q.isLoading?<p className="py-10 text-sm text-stone-500">Loading reviews…</p>:q.isError?<p role="alert" className="py-8 text-sm text-red-600">{(q.error as Error).message}</p>:<div className="mt-5 space-y-4">{reviews.map(r=><article key={r._id} className="rounded-xl border bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{r.productId?.brand} · {r.productId?.name}</p><p className="mt-1 text-xs text-stone-500">By {r.userId?.fullName||r.userId?.email||"Customer"} · {new Date(r.createdAt).toLocaleDateString("en-IN")}</p></div><span className="text-sm text-[#9a7440]">{"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</span></div><h2 className="mt-4 font-semibold">{r.title}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-stone-600">{r.comment}</p><label className="mt-4 block text-xs font-medium text-stone-600">Internal moderation note<textarea value={notes[r._id] ?? ""} onChange={e=>setNotes(v=>({...v,[r._id]:e.target.value}))} maxLength={500} rows={2} placeholder="Optional note for audit history" className="mt-1 w-full rounded-lg border p-2 text-sm"/></label><div className="mt-3 flex flex-wrap gap-2">{r.status!=="approved"&&action(r,"approved","Approve / restore","bg-green-700 text-white")}{r.status!=="rejected"&&action(r,"rejected","Reject","border border-red-200 text-red-700")}{r.status==="approved"&&action(r,"hidden","Hide from storefront","border text-stone-700")}</div>
      {r.moderationHistory?.length ? <details className="mt-4 border-t pt-3"><summary className="cursor-pointer text-xs font-semibold text-stone-600">Moderation history ({r.moderationHistory.length})</summary><ol className="mt-3 space-y-2">{[...r.moderationHistory].reverse().map((h,i)=><li key={`${h.changedAt}-${i}`} className="text-xs text-stone-500"><strong className="capitalize text-stone-700">{h.status}</strong> · {new Date(h.changedAt).toLocaleString("en-IN")} · {h.changedBy?.fullName||h.changedBy?.email||"Admin"}{h.note?` — ${h.note}`:""}</li>)}</ol></details>:null}
    </article>)}{!reviews.length&&<div className="rounded-xl border bg-white p-8 text-center text-sm text-stone-500">No reviews match these filters.</div>}</div>}
    {mutation.isError&&<p role="alert" className="mt-3 text-sm text-red-600">{(mutation.error as Error).message}</p>}
    <div className="mt-5 flex items-center justify-between text-sm"><span className="text-stone-500">{q.data?.data.pagination.total ?? 0} reviews</span><div className="flex gap-2"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="rounded border bg-white px-3 py-2 disabled:opacity-40">Previous</button><span className="px-2 py-2">Page {q.data?.data.pagination.page ?? page} / {Math.max(1,q.data?.data.pagination.pages ?? 1)}</span><button disabled={page>=(q.data?.data.pagination.pages ?? 1)} onClick={()=>setPage(p=>p+1)} className="rounded border bg-white px-3 py-2 disabled:opacity-40">Next</button></div></div>
  </div>;
}
