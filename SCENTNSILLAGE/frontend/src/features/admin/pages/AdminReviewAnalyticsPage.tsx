import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star, MessageSquare, ThumbsUp, TrendingUp, Flag, Camera, MessageCircle, AlertTriangle, Download } from "lucide-react";
import { adminService, type ReviewAnalytics } from "../services/adminService";

const reasonLabels: Record<string, string> = {
  spam: "Spam", offensive: "Offensive language", fake: "Fake / misleading",
  irrelevant: "Irrelevant", conflict_of_interest: "Conflict of interest", other: "Other"
};
const monthLabel = (year: number, month: number) => new Date(year, month - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

function csvCell(value: string | number | null | undefined) {
  let text = value == null ? "" : String(value);
  // Prevent spreadsheet formula execution from text fields such as product names.
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadReviewAnalyticsCsv(data: ReviewAnalytics, range: string) {
  const rows: (string | number | null | undefined)[][] = [
    ["Section", "Metric", "Value", "Details"],
    ["Report", "Date range", range === "all" ? "All time" : range === "365" ? "Last 12 months" : `Last ${range} days`, "Current dashboard filter"],
    ["Report", "Generated at", data.generatedAt, "ISO timestamp"],
    ["Summary", "Total reviews", data.summary.totalReviews, "All moderation statuses"],
    ["Summary", "Approved reviews", data.summary.approvedReviews, "Customer-visible reviews"],
    ["Summary", "Pending reviews", data.summary.pendingReviews, "Awaiting moderation"],
    ["Summary", "Average rating", data.summary.averageRating, "Approved reviews only"],
    ["Summary", "Approval rate (%)", data.summary.approvalRate, "Of moderated reviews"],
    ["Summary", "Helpful votes", data.summary.helpfulVotes, "Approved reviews"],
  ];

  Object.entries(data.statusCounts).forEach(([status, count]) => rows.push(["Review status", status, count]));
  Object.entries(data.ratingBreakdown).sort(([a], [b]) => Number(a) - Number(b)).forEach(([rating, count]) => rows.push(["Rating distribution", `${rating} stars`, count, "Approved reviews only"]));
  data.monthlyTrend.forEach(item => rows.push(["Monthly submissions", `${item.year}-${String(item.month).padStart(2, "0")}`, item.submitted, `Average rating: ${item.averageRating}`]));

  rows.push(
    ["Review quality", "Average comment length (words)", data.quality.averageCommentWords],
    ["Review quality", "Detailed reviews (30+ words)", data.quality.detailedReviews],
    ["Review quality", "Detailed review rate (%)", data.quality.detailedReviewRate],
    ["Sentiment", "Positive (4–5 stars)", data.quality.sentiment.positive],
    ["Sentiment", "Neutral (3 stars)", data.quality.sentiment.neutral],
    ["Sentiment", "Negative (1–2 stars)", data.quality.sentiment.negative],
  );
  data.monthlyRatingTrend.forEach(item => rows.push(["Monthly rating trend", `${item.year}-${String(item.month).padStart(2, "0")}`, item.averageRating, `${item.reviews} approved reviews`]));

  rows.push(
    ["Photo engagement", "Approved customer photos", data.photoInsights.approvedPhotos],
    ["Photo engagement", "Approved reviews with photos", data.photoInsights.reviewsWithPhotos],
  );
  Object.entries(data.photoInsights.removalOutcomes).forEach(([status, count]) => rows.push(["Photo moderation", status, count]));
  data.photoInsights.monthlyTrend.forEach(item => rows.push(["Monthly photo submissions", `${item.year}-${String(item.month).padStart(2, "0")}`, item.photos, `${item.photoReviews} photo reviews`]));

  data.topProducts.forEach(product => rows.push(["Most-reviewed products", product.name ?? "Product", product.reviewCount, `Brand: ${product.brand ?? ""}; Average rating: ${product.averageRating}`]));
  data.photoInsights.topProducts.forEach(product => rows.push(["Photo participation by product", product.name ?? "Product", product.photoParticipationRate, `${product.photoReviewCount}/${product.reviewCount} reviews; Brand: ${product.brand ?? ""}`]));
  data.negativeFeedbackProducts.forEach(product => rows.push(["Negative feedback by product", product.name ?? "Product", product.negativeReviews, `Average rating: ${product.averageRating}; Brand: ${product.brand ?? ""}`]));
  Object.entries(data.reportBreakdown).forEach(([reason, statuses]) => Object.entries(statuses).forEach(([status, count]) => rows.push(["Review reports", reason, count, `Outcome: ${status}`])));

  const csv = `\uFEFF${rows.map(row => row.map(csvCell).join(",")).join("\r\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  anchor.href = url;
  anchor.download = `scentnsillage-review-analytics-${range === "all" ? "all-time" : range === "365" ? "12-months" : `${range}-days`}-${stamp}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
function Metric({ label, value, detail, icon: Icon }: { label: string; value: string | number; detail: string; icon: typeof Star }) {
  return <div className="rounded-xl border border-stone-200 bg-white p-4"><div className="flex items-center justify-between text-stone-500"><span className="text-xs">{label}</span><Icon size={17}/></div><p className="mt-3 text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-stone-500">{detail}</p></div>;
}
export function AdminReviewAnalyticsPage() {
  const [range, setRange] = useState<"30" | "90" | "365" | "all">("30");
  const query = useQuery({ queryKey: ["admin", "review-analytics", range], queryFn: () => adminService.reviewAnalytics(range) });
  const data = query.data?.data;
  const maxMonthly = Math.max(1, ...(data?.monthlyTrend.map(x => x.submitted) ?? []));
  const maxRating = Math.max(1, ...Object.values(data?.ratingBreakdown ?? {}));
  const reportTotal = Object.values(data?.reportBreakdown ?? {}).reduce((sum, statuses) => sum + Object.values(statuses).reduce((a, b) => a + b, 0), 0);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="font-serif text-3xl">Review analytics & insights</h1><p className="mt-2 text-sm text-stone-500">Understand customer feedback, review quality and moderation trends.</p></div><div className="flex flex-wrap items-end gap-3"><label className="text-xs text-stone-500">Date range<select value={range} onChange={e => setRange(e.target.value as typeof range)} className="ml-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800"><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="all">All time</option></select></label><button type="button" onClick={() => data && downloadReviewAnalyticsCsv(data, range)} disabled={!data || query.isLoading || query.isError} className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16}/>Export CSV</button></div></div>
    {query.isLoading ? <div className="rounded-xl border bg-white p-10 text-center text-sm text-stone-500">Loading review analytics…</div> : query.isError ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-700">{(query.error as Error).message}</div> : data ? <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total reviews" value={data.summary.totalReviews} detail={`${data.summary.approvedReviews} approved`} icon={MessageSquare}/>
        <Metric label="Average rating" value={`${data.summary.averageRating.toFixed(2)} / 5`} detail="Approved reviews only" icon={Star}/>
        <Metric label="Approval rate" value={`${data.summary.approvalRate}%`} detail="Of moderated reviews" icon={TrendingUp}/>
        <Metric label="Helpful votes" value={data.summary.helpfulVotes} detail="Votes on approved reviews in range" icon={ThumbsUp}/>
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Review status</h2><p className="mt-1 text-xs text-stone-500">Submissions created in the selected period</p><div className="mt-5 space-y-3">{(["approved", "pending", "rejected", "hidden"] as const).map(status => { const count = data.statusCounts[status] ?? 0; const pct = data.summary.totalReviews ? count / data.summary.totalReviews * 100 : 0; return <div key={status}><div className="mb-1 flex justify-between text-sm"><span className="capitalize">{status}</span><span className="tabular-nums text-stone-500">{count}</span></div><div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-stone-700" style={{ width: `${pct}%` }}/></div></div>; })}</div></div>
        <div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Rating distribution</h2><p className="mt-1 text-xs text-stone-500">Approved reviews only</p><div className="mt-5 space-y-3">{[5,4,3,2,1].map(rating => { const count = data.ratingBreakdown[rating] ?? 0; return <div key={rating} className="flex items-center gap-3 text-sm"><span className="w-10 text-stone-600">{rating} ★</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-amber-500" style={{ width: `${count / maxRating * 100}%` }}/></div><span className="w-8 text-right tabular-nums text-stone-500">{count}</span></div>; })}</div></div>
      </section>
      <section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Review submission trend</h2><p className="mt-1 text-xs text-stone-500">Monthly review submissions (up to 36 months for all time)</p>{data.monthlyTrend.length ? <div className="mt-5 flex min-h-48 items-end gap-2 overflow-x-auto pb-2">{data.monthlyTrend.map(item => <div key={`${item.year}-${item.month}`} className="flex min-w-9 flex-1 flex-col items-center gap-2"><span className="text-[10px] tabular-nums text-stone-500">{item.submitted}</span><div className="flex h-32 w-full items-end"><div title={`${item.submitted} reviews`} className="w-full rounded-t bg-stone-700" style={{ height: `${Math.max(3, item.submitted / maxMonthly * 100)}%` }}/></div><span className="whitespace-nowrap text-[10px] text-stone-500">{monthLabel(item.year, item.month)}</span></div>)}</div> : <p className="py-10 text-center text-sm text-stone-500">No reviews in this period.</p>}</section>
      <section className="space-y-4">
        <div><h2 className="font-serif text-2xl">Review quality & sentiment</h2><p className="mt-1 text-xs text-stone-500">Calculated from approved reviews only; detailed means a comment of at least 30 words.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Average comment length" value={`${data.quality.averageCommentWords} words`} detail="Per approved review" icon={MessageCircle}/>
          <Metric label="Detailed reviews" value={data.quality.detailedReviews} detail={`${data.quality.detailedReviewRate}% of approved reviews`} icon={MessageSquare}/>
          <Metric label="Positive feedback" value={data.quality.sentiment.positive} detail="4–5 star reviews" icon={TrendingUp}/>
          <Metric label="Negative feedback" value={data.quality.sentiment.negative} detail="1–2 star reviews" icon={AlertTriangle}/>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Feedback sentiment</h3><p className="mt-1 text-xs text-stone-500">Distribution of approved reviews</p><div className="mt-5 space-y-3">{([{ label: "Positive · 4–5 stars", count: data.quality.sentiment.positive }, { label: "Neutral · 3 stars", count: data.quality.sentiment.neutral }, { label: "Negative · 1–2 stars", count: data.quality.sentiment.negative }]).map(item => { const total = data.quality.sentiment.positive + data.quality.sentiment.neutral + data.quality.sentiment.negative; return <div key={item.label}><div className="mb-1 flex justify-between text-sm"><span>{item.label}</span><span className="tabular-nums text-stone-500">{item.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-stone-700" style={{ width: `${total ? item.count / total * 100 : 0}%` }}/></div></div>; })}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Monthly average rating</h3><p className="mt-1 text-xs text-stone-500">Approved reviews only</p>{data.monthlyRatingTrend.length ? <div className="mt-4 space-y-3">{data.monthlyRatingTrend.map(item => <div key={`${item.year}-${item.month}`} className="flex items-center gap-3 text-sm"><span className="w-20 shrink-0 text-xs text-stone-500">{monthLabel(item.year, item.month)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-amber-500" style={{ width: `${item.averageRating / 5 * 100}%` }}/></div><span className="w-12 text-right tabular-nums">{item.averageRating.toFixed(2)} ★</span><span className="w-12 text-right text-xs text-stone-400">{item.reviews}</span></div>)}</div> : <p className="py-8 text-center text-sm text-stone-500">No approved ratings in this period.</p>}</div>
        </div>
      </section>
      <section className="space-y-4">
        <div><h2 className="font-serif text-2xl">Customer photo engagement</h2><p className="mt-1 text-xs text-stone-500">Approved customer photos and photo moderation outcomes.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Approved customer photos" value={data.photoInsights.approvedPhotos} detail="Photos currently on approved reviews" icon={Camera}/>
          <Metric label="Reviews with photos" value={data.photoInsights.reviewsWithPhotos} detail="Approved reviews containing at least one photo" icon={MessageSquare}/>
          <Metric label="Photo removals" value={Object.values(data.photoInsights.removalOutcomes).reduce((a,b) => a+b, 0)} detail="Moderation actions in selected period" icon={Flag}/>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Photo moderation outcomes</h3><div className="mt-4 space-y-3">{Object.entries(data.photoInsights.removalOutcomes).length ? Object.entries(data.photoInsights.removalOutcomes).map(([status,count]) => <div key={status} className="flex items-center justify-between text-sm"><span className="capitalize">{status.replaceAll("_", " ")}</span><span className="font-medium tabular-nums">{count}</span></div>) : <p className="py-6 text-sm text-stone-500">No photo removals in this period.</p>}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Monthly photo submissions</h3>{data.photoInsights.monthlyTrend.length ? <div className="mt-4 space-y-3">{data.photoInsights.monthlyTrend.map(item => <div key={`${item.year}-${item.month}`} className="flex items-center justify-between gap-3 text-sm"><span className="text-xs text-stone-500">{monthLabel(item.year,item.month)}</span><span>{item.photoReviews} photo reviews</span><span className="font-medium tabular-nums">{item.photos} photos</span></div>)}</div> : <p className="py-6 text-sm text-stone-500">No photo submissions in this period.</p>}</div>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Products with strongest photo participation</h3><div className="mt-3 divide-y">{data.photoInsights.topProducts.length ? data.photoInsights.topProducts.map(product => <div key={product.productId} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{product.name ?? "Product"}</p><p className="text-xs text-stone-500">{product.brand ?? ""}</p></div><div className="text-right text-xs"><p className="font-semibold">{product.photoParticipationRate}%</p><p className="text-stone-500">{product.photoReviewCount}/{product.reviewCount} reviews</p></div></div>) : <p className="py-6 text-sm text-stone-500">No approved photo reviews in this period.</p>}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Products needing feedback attention</h3><p className="mt-1 text-xs text-stone-500">Products with the most 1–2 star approved reviews.</p><div className="mt-3 divide-y">{data.negativeFeedbackProducts.length ? data.negativeFeedbackProducts.map(product => <div key={product.productId} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{product.name ?? "Product"}</p><p className="text-xs text-stone-500">{product.brand ?? ""}</p></div><div className="text-right text-xs"><p className="font-semibold">{product.negativeReviews} negative reviews</p><p className="text-stone-500">Avg. {product.averageRating.toFixed(2)} ★</p></div></div>) : <p className="py-6 text-sm text-stone-500">No negative reviews in this period.</p>}</div></div>
        </div>
      </section>
      <section className="space-y-4">
        <div><h2 className="font-serif text-2xl">Review quality & sentiment</h2><p className="mt-1 text-xs text-stone-500">Calculated from approved reviews only; detailed means a comment of at least 30 words.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Average comment length" value={`${data.quality.averageCommentWords} words`} detail="Per approved review" icon={MessageCircle}/>
          <Metric label="Detailed reviews" value={data.quality.detailedReviews} detail={`${data.quality.detailedReviewRate}% of approved reviews`} icon={MessageSquare}/>
          <Metric label="Positive feedback" value={data.quality.sentiment.positive} detail="4–5 star reviews" icon={TrendingUp}/>
          <Metric label="Negative feedback" value={data.quality.sentiment.negative} detail="1–2 star reviews" icon={AlertTriangle}/>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Feedback sentiment</h3><p className="mt-1 text-xs text-stone-500">Distribution of approved reviews</p><div className="mt-5 space-y-3">{([{ label: "Positive · 4–5 stars", count: data.quality.sentiment.positive }, { label: "Neutral · 3 stars", count: data.quality.sentiment.neutral }, { label: "Negative · 1–2 stars", count: data.quality.sentiment.negative }]).map(item => { const total = data.quality.sentiment.positive + data.quality.sentiment.neutral + data.quality.sentiment.negative; return <div key={item.label}><div className="mb-1 flex justify-between text-sm"><span>{item.label}</span><span className="tabular-nums text-stone-500">{item.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-stone-700" style={{ width: `${total ? item.count / total * 100 : 0}%` }}/></div></div>; })}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Monthly average rating</h3><p className="mt-1 text-xs text-stone-500">Approved reviews only</p>{data.monthlyRatingTrend.length ? <div className="mt-4 space-y-3">{data.monthlyRatingTrend.map(item => <div key={`${item.year}-${item.month}`} className="flex items-center gap-3 text-sm"><span className="w-20 shrink-0 text-xs text-stone-500">{monthLabel(item.year, item.month)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-amber-500" style={{ width: `${item.averageRating / 5 * 100}%` }}/></div><span className="w-12 text-right tabular-nums">{item.averageRating.toFixed(2)} ★</span><span className="w-12 text-right text-xs text-stone-400">{item.reviews}</span></div>)}</div> : <p className="py-8 text-center text-sm text-stone-500">No approved ratings in this period.</p>}</div>
        </div>
      </section>
      <section className="space-y-4">
        <div><h2 className="font-serif text-2xl">Customer photo engagement</h2><p className="mt-1 text-xs text-stone-500">Approved customer photos and photo moderation outcomes.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Approved customer photos" value={data.photoInsights.approvedPhotos} detail="Photos currently on approved reviews" icon={Camera}/>
          <Metric label="Reviews with photos" value={data.photoInsights.reviewsWithPhotos} detail="Approved reviews containing at least one photo" icon={MessageSquare}/>
          <Metric label="Photo removals" value={Object.values(data.photoInsights.removalOutcomes).reduce((a,b) => a+b, 0)} detail="Moderation actions in selected period" icon={Flag}/>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Photo moderation outcomes</h3><div className="mt-4 space-y-3">{Object.entries(data.photoInsights.removalOutcomes).length ? Object.entries(data.photoInsights.removalOutcomes).map(([status,count]) => <div key={status} className="flex items-center justify-between text-sm"><span className="capitalize">{status.replaceAll("_", " ")}</span><span className="font-medium tabular-nums">{count}</span></div>) : <p className="py-6 text-sm text-stone-500">No photo removals in this period.</p>}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Monthly photo submissions</h3>{data.photoInsights.monthlyTrend.length ? <div className="mt-4 space-y-3">{data.photoInsights.monthlyTrend.map(item => <div key={`${item.year}-${item.month}`} className="flex items-center justify-between gap-3 text-sm"><span className="text-xs text-stone-500">{monthLabel(item.year,item.month)}</span><span>{item.photoReviews} photo reviews</span><span className="font-medium tabular-nums">{item.photos} photos</span></div>)}</div> : <p className="py-6 text-sm text-stone-500">No photo submissions in this period.</p>}</div>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Products with strongest photo participation</h3><div className="mt-3 divide-y">{data.photoInsights.topProducts.length ? data.photoInsights.topProducts.map(product => <div key={product.productId} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{product.name ?? "Product"}</p><p className="text-xs text-stone-500">{product.brand ?? ""}</p></div><div className="text-right text-xs"><p className="font-semibold">{product.photoParticipationRate}%</p><p className="text-stone-500">{product.photoReviewCount}/{product.reviewCount} reviews</p></div></div>) : <p className="py-6 text-sm text-stone-500">No approved photo reviews in this period.</p>}</div></div>
          <div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Products needing feedback attention</h3><p className="mt-1 text-xs text-stone-500">Products with the most 1–2 star approved reviews.</p><div className="mt-3 divide-y">{data.negativeFeedbackProducts.length ? data.negativeFeedbackProducts.map(product => <div key={product.productId} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{product.name ?? "Product"}</p><p className="text-xs text-stone-500">{product.brand ?? ""}</p></div><div className="text-right text-xs"><p className="font-semibold">{product.negativeReviews} negative reviews</p><p className="text-stone-500">Avg. {product.averageRating.toFixed(2)} ★</p></div></div>) : <p className="py-6 text-sm text-stone-500">No negative reviews in this period.</p>}</div></div>
        </div>
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Most-reviewed products</h2><div className="mt-4 divide-y">{data.topProducts.length ? data.topProducts.map(product => <div key={product.productId} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{product.name ?? "Product"}</p><p className="text-xs text-stone-500">{product.brand ?? ""}</p></div><div className="shrink-0 text-right"><p className="text-sm font-semibold">{product.reviewCount} reviews</p><p className="text-xs text-stone-500">★ {product.averageRating.toFixed(2)}</p></div></div>) : <p className="py-8 text-sm text-stone-500">No approved product reviews in this period.</p>}</div></div>
        <div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Most helpful reviews</h2><div className="mt-4 divide-y">{data.helpfulReviews.length ? data.helpfulReviews.map(review => <div key={review._id} className="py-3"><div className="flex justify-between gap-3"><p className="text-sm font-medium">{review.title}</p><span className="shrink-0 text-xs text-stone-500">👍 {review.helpfulCount}</span></div><p className="mt-1 line-clamp-2 text-xs leading-5 text-stone-500">{review.comment}</p><p className="mt-1 text-[11px] text-stone-400">{review.productId?.brand} · {review.productId?.name}</p></div>) : <p className="py-8 text-sm text-stone-500">No helpful votes recorded in this period.</p>}</div></div>
      </section>
      <section className="rounded-xl border bg-white p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Review report insights</h2><p className="mt-1 text-xs text-stone-500">Customer abuse reports by reason and outcome</p></div><Flag size={18} className="text-stone-500"/></div>{reportTotal ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[480px] text-left text-sm"><thead className="text-xs text-stone-500"><tr><th className="pb-2">Reason</th><th className="pb-2 text-right">Pending</th><th className="pb-2 text-right">Under review</th><th className="pb-2 text-right">Dismissed</th><th className="pb-2 text-right">Actioned</th></tr></thead><tbody className="divide-y">{Object.entries(data.reportBreakdown).map(([reason, statuses]) => <tr key={reason}><td className="py-2">{reasonLabels[reason] ?? reason}</td>{["pending", "under_review", "dismissed", "actioned"].map(status => <td key={status} className="py-2 text-right tabular-nums">{statuses[status] ?? 0}</td>)}</tr>)}</tbody></table></div> : <p className="py-8 text-center text-sm text-stone-500">No customer reports in this period.</p>}</section>
      <p className="text-right text-[11px] text-stone-400">Updated {new Date(data.generatedAt).toLocaleString("en-IN")}</p>
    </> : null}
  </div>;
}
