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
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [photoPreview, setPhotoPreview] = useState<{ url: string; reviewTitle: string } | null>(null);
  const params = useMemo(() => ({ status, rating, search, sort, page, limit: 20 }), [status, rating, search, sort, page]);
  const q = useQuery({ queryKey: ["admin", "reviews", params], queryFn: () => adminService.reviews(params) });
  const refreshReviews = () => {
    qc.invalidateQueries({ queryKey: ["admin", "reviews"] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    qc.invalidateQueries({ queryKey: ["product-reviews"] });
  };
  const mutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "approved" | "rejected" | "hidden" }) => adminService.moderateReview(id, nextStatus, notes[id] || ""),
    onSuccess: refreshReviews,
  });
  const photoMutation = useMutation({
    mutationFn: ({ id, photoUrl, reason }: { id: string; photoUrl: string; reason: string }) =>
      adminService.removeReviewPhoto(id, photoUrl, reason),
    onSuccess: refreshReviews,
  });
  const replyMutation = useMutation({
    mutationFn: ({ id, action, message }: { id: string; action: "save" | "remove"; message?: string }) =>
      action === "save"
        ? adminService.replyToReview(id, { action: "save", message: message ?? "" })
        : adminService.replyToReview(id, { action: "remove" }),
    onSuccess: (_result, variables) => {
      if (variables.action === "save") {
        setReplyDrafts(current => ({ ...current, [variables.id]: variables.message ?? "" }));
      } else {
        setReplyDrafts(current => ({ ...current, [variables.id]: "" }));
      }
      refreshReviews();
    },
  });
  const stats = q.data?.data.stats;
  const reviews = q.data?.data.reviews ?? [];
  const tabs = ["pending", "approved", "rejected", "hidden"];
  const action = (r: AdminReview, nextStatus: "approved" | "rejected" | "hidden", label: string, cls: string) =>
    <button key={nextStatus} disabled={mutation.isPending} onClick={() => mutation.mutate({ id: r._id, nextStatus })} className={`rounded px-3 py-2 text-xs font-medium disabled:opacity-50 ${cls}`}>{label}</button>;
  return <div>
    <div className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="font-serif text-3xl">Review management</h1><p className="mt-2 text-sm text-stone-500">Moderate customer feedback and publish store responses to approved reviews.</p></div><div className="text-sm text-stone-500">Approved average: <strong className="text-stone-900">{stats?.averageRating?.toFixed(1) ?? "—"}/5</strong></div></div>
    <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">{[["Total",stats?.total],["Pending",stats?.pending],["Approved",stats?.approved],["Rejected",stats?.rejected],["Hidden",stats?.hidden]].map(([label,value])=><div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p></div>)}</div>
    <div className="mt-6 flex flex-wrap gap-2">{tabs.map(tab=><button key={tab} onClick={()=>{setStatus(tab);setPage(1);}} className={`rounded-full px-4 py-2 text-xs capitalize ${status===tab?"bg-stone-900 text-white":"border bg-white text-stone-600"}`}>{tab}</button>)}</div>
    <div className="mt-4 grid gap-3 md:grid-cols-[1fr_150px_170px]"><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search customer, product or review" className="rounded-lg border bg-white px-3 py-2 text-sm"/><select value={rating} onChange={e=>{setRating(e.target.value?Number(e.target.value):"");setPage(1);}} className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="">All ratings</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} stars</option>)}</select><select value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}} className="rounded-lg border bg-white px-3 py-2 text-sm"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="highest">Highest rating</option><option value="lowest">Lowest rating</option></select></div>
    {q.isLoading?<p className="py-10 text-sm text-stone-500">Loading reviews…</p>:q.isError?<p role="alert" className="py-8 text-sm text-red-600">{(q.error as Error).message}</p>:<div className="mt-5 space-y-4">{reviews.map(r=><article key={r._id} className="rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{r.productId?.brand} · {r.productId?.name}</p><p className="mt-1 text-xs text-stone-500">By {r.userId?.fullName||r.userId?.email||"Customer"} · {new Date(r.createdAt).toLocaleDateString("en-IN")}</p></div><span className="text-sm text-[#9a7440]">{"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</span></div>
      <h2 className="mt-4 font-semibold">{r.title}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-stone-600">{r.comment}</p>
      {r.photos?.length ? <div className="mt-3"><p className="mb-2 text-xs font-medium text-stone-500">Customer-submitted photos ({r.photos.length})</p><div className="grid max-w-sm grid-cols-2 gap-3 sm:grid-cols-4">{r.photos.map((photo,index)=><div key={photo} className="min-w-0"><button type="button" onClick={()=>setPhotoPreview({url:photo,reviewTitle:r.title})} className="block w-full overflow-hidden rounded focus:outline-none focus:ring-2 focus:ring-amber-600" aria-label={`Preview customer photo ${index+1}`}><img src={photo} alt={`Customer review photo ${index+1}`} className="aspect-square w-full object-cover" loading="lazy"/></button><button type="button" disabled={photoMutation.isPending} onClick={()=>{const reason=window.prompt("Why should this photo be removed? (3–500 characters)");if(reason===null)return;const clean=reason.trim();if(clean.length<3||clean.length>500){window.alert("Please enter a reason between 3 and 500 characters.");return;}if(window.confirm("Remove this photo from the review and attempt to delete it from Cloudinary?"))photoMutation.mutate({id:r._id,photoUrl:photo,reason:clean});}} className="mt-2 w-full rounded border border-red-200 px-2 py-1.5 text-[11px] text-red-700 hover:bg-red-50 disabled:opacity-50">Remove photo</button></div>)}</div></div> : <p className="mt-3 text-xs text-stone-400">No customer photos attached.</p>}
      {r.photoModerationHistory?.length ? <details className="mt-3 border-t pt-3"><summary className="cursor-pointer text-xs font-semibold text-stone-600">Photo moderation history ({r.photoModerationHistory.length})</summary><ol className="mt-3 space-y-2">{[...r.photoModerationHistory].reverse().map((entry,index)=><li key={`${entry.changedAt}-${index}`} className="text-xs text-stone-500"><strong className="text-stone-700">Photo removed</strong> · {new Date(entry.changedAt).toLocaleString("en-IN")} · {entry.changedBy?.fullName||entry.changedBy?.email||"Admin"} · Cloudinary: {entry.cloudinaryDeletionStatus ?? "pending"}<p className="mt-1">Reason: {entry.reason}</p></li>)}</ol></details> : null}
      <label className="mt-4 block text-xs font-medium text-stone-600">Internal moderation note<textarea value={notes[r._id] ?? ""} onChange={e=>setNotes(v=>({...v,[r._id]:e.target.value}))} maxLength={500} rows={2} placeholder="Optional note for audit history" className="mt-1 w-full rounded-lg border p-2 text-sm"/></label>
      <div className="mt-3 flex flex-wrap gap-2">{r.status!=="approved"&&action(r,"approved","Approve / restore","bg-green-700 text-white")}{r.status!=="rejected"&&action(r,"rejected","Reject","border border-red-200 text-red-700")}{r.status==="approved"&&action(r,"hidden","Hide from storefront","border text-stone-700")}</div>
      {r.status === "approved" && <section className="mt-5 rounded-lg border border-stone-200 bg-stone-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Public store response</h3><span className="text-xs text-stone-500">Visible to customers on the product page</span></div>
        {r.storeReply && <div className="mt-3 border-l-2 border-[#b58b4a] bg-white p-3"><p className="whitespace-pre-wrap text-sm text-stone-700">{r.storeReply.message}</p><p className="mt-2 text-[11px] text-stone-500">Last updated {new Date(r.storeReply.repliedAt).toLocaleString("en-IN")}</p></div>}
        <label className="mt-3 block text-xs font-medium text-stone-600">Response<textarea value={replyDrafts[r._id] ?? r.storeReply?.message ?? ""} onChange={e=>setReplyDrafts(v=>({...v,[r._id]:e.target.value}))} maxLength={1000} rows={3} placeholder="Thank the customer or clarify a product detail…" className="mt-1 w-full rounded-lg border bg-white p-3 text-sm"/></label>
        <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={replyMutation.isPending || (replyDrafts[r._id] ?? r.storeReply?.message ?? "").trim().length < 3} onClick={()=>replyMutation.mutate({id:r._id,action:"save",message:(replyDrafts[r._id] ?? r.storeReply?.message ?? "").trim()})} className="rounded bg-stone-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-40">{r.storeReply ? "Update response" : "Publish response"}</button>{r.storeReply && <button type="button" disabled={replyMutation.isPending} onClick={()=>{if(window.confirm("Remove the public response from this review?"))replyMutation.mutate({id:r._id,action:"remove"});}} className="rounded border border-red-200 px-4 py-2 text-xs text-red-700 disabled:opacity-40">Remove response</button>}<span className="text-[11px] text-stone-500">{(replyDrafts[r._id] ?? r.storeReply?.message ?? "").length}/1000</span></div>
        {r.replyHistory?.length ? <details className="mt-3 border-t pt-3"><summary className="cursor-pointer text-xs font-semibold text-stone-600">Response history ({r.replyHistory.length})</summary><ol className="mt-3 space-y-2">{[...r.replyHistory].reverse().map((entry,index)=><li key={`${entry.changedAt}-${index}`} className="text-xs text-stone-500"><strong className="capitalize text-stone-700">{entry.action}</strong> · {new Date(entry.changedAt).toLocaleString("en-IN")} · {entry.changedBy?.fullName||entry.changedBy?.email||"Admin"}{entry.message?` — ${entry.message}`:""}</li>)}</ol></details>:null}
      </section>}
      {r.moderationHistory?.length ? <details className="mt-4 border-t pt-3"><summary className="cursor-pointer text-xs font-semibold text-stone-600">Moderation history ({r.moderationHistory.length})</summary><ol className="mt-3 space-y-2">{[...r.moderationHistory].reverse().map((h,i)=><li key={`${h.changedAt}-${i}`} className="text-xs text-stone-500"><strong className="capitalize text-stone-700">{h.status}</strong> · {new Date(h.changedAt).toLocaleString("en-IN")} · {h.changedBy?.fullName||h.changedBy?.email||"Admin"}{h.note?` — ${h.note}`:""}</li>)}</ol></details>:null}
    </article>)}{!reviews.length&&<div className="rounded-xl border bg-white p-8 text-center text-sm text-stone-500">No reviews match these filters.</div>}</div>}
    {mutation.isError&&<p role="alert" className="mt-3 text-sm text-red-600">{(mutation.error as Error).message}</p>}
    {replyMutation.isError&&<p role="alert" className="mt-3 text-sm text-red-600">{(replyMutation.error as Error).message}</p>}
    {photoMutation.isError&&<p role="alert" className="mt-3 text-sm text-red-600">{(photoMutation.error as Error).message}</p>}
    {photoMutation.isSuccess&&!photoMutation.data.data.cloudinaryDeleted&&<p role="status" className="mt-3 text-sm text-amber-700">The photo was removed from the review, but Cloudinary deletion needs attention: {photoMutation.data.data.warning ?? "Deletion was not confirmed."}</p>}
    <div className="mt-5 flex items-center justify-between text-sm"><span className="text-stone-500">{q.data?.data.pagination.total ?? 0} reviews</span><div className="flex gap-2"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="rounded border bg-white px-3 py-2 disabled:opacity-40">Previous</button><span className="px-2 py-2">Page {q.data?.data.pagination.page ?? page} / {Math.max(1,q.data?.data.pagination.pages ?? 1)}</span><button disabled={page>=(q.data?.data.pagination.pages ?? 1)} onClick={()=>setPage(p=>p+1)} className="rounded border bg-white px-3 py-2 disabled:opacity-40">Next</button></div></div>
    {photoPreview && <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/90 p-5" role="dialog" aria-modal="true" aria-label="Review photo preview" onClick={()=>setPhotoPreview(null)}><button type="button" onClick={()=>setPhotoPreview(null)} className="absolute right-6 top-6 text-sm text-white underline">Close</button><img src={photoPreview.url} alt={`Review photo for ${photoPreview.reviewTitle}`} className="max-h-[82vh] max-w-full object-contain" onClick={event=>event.stopPropagation()}/><p className="text-center text-sm text-white">{photoPreview.reviewTitle}</p></div>}
  </div>;
}
