import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Search, ChevronLeft, ChevronRight, ExternalLink, RefreshCw, Download } from "lucide-react";
import { adminService } from "../services/adminService";

const typeLabels: Record<string, string> = {
  all: "All activity", moderation: "Review moderation", response: "Store responses",
  photo: "Photo moderation", report: "Abuse reports",
};
const typeStyles: Record<string, string> = {
  moderation: "bg-blue-50 text-blue-700",
  response: "bg-emerald-50 text-emerald-700",
  photo: "bg-amber-50 text-amber-800",
  report: "bg-violet-50 text-violet-700",
};
const dateLabel = (value: string) => new Date(value).toLocaleString("en-IN", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function AdminReviewActivityPage() {
  const [range, setRange] = useState<"30" | "90" | "365" | "all">("30");
  const [type, setType] = useState<"all" | "moderation" | "response" | "photo" | "report">("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportNotice, setExportNotice] = useState("");
  const query = useQuery({
    queryKey: ["admin", "review-activity", range, type, search, page],
    queryFn: () => adminService.reviewActivity({ range, type, search, page, limit: 20 }),
  });
  const data = query.data?.data;
  const applySearch = () => { setPage(1); setSearch(searchInput.trim()); };
  const resetFilters = () => { setRange("30"); setType("all"); setSearchInput(""); setSearch(""); setPage(1); };
  const exportCsv = async () => {
    setExporting(true); setExportError(""); setExportNotice("");
    try {
      const result = await adminService.exportReviewActivity({ range, type, search });
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `scentnsillage-review-activity-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      if (result.sourceLimitReached) setExportNotice("The export reached the 3,000-document source limit for reviews or reports. Narrow the date range if you need older activity.");
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Unable to export review activity.");
    } finally { setExporting(false); }
  };

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><ClipboardList className="text-stone-500" size={22}/><h1 className="font-serif text-3xl">Review activity log</h1></div>
        <p className="mt-2 max-w-2xl text-sm text-stone-500">A read-only timeline of review moderation, store responses, customer photo removals and abuse-report decisions.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void exportCsv()} disabled={exporting} className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-3 py-2 text-sm text-white hover:bg-stone-700 disabled:cursor-wait disabled:opacity-60">
          <Download size={15}/>{exporting ? "Preparing CSV…" : "Export filtered CSV"}
        </button>
        <button type="button" onClick={() => void query.refetch()} className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
          <RefreshCw size={15}/> Refresh
        </button>
      </div>
    </div>

    <section className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto] md:items-end">
        <label className="block text-xs font-medium text-stone-600">Date range
          <select value={range} onChange={event => { setRange(event.target.value as typeof range); setPage(1); }} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800">
            <option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="all">All time</option>
          </select>
        </label>
        <label className="block text-xs font-medium text-stone-600">Activity type
          <select value={type} onChange={event => { setType(event.target.value as typeof type); setPage(1); }} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800">
            {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-stone-600">Search review title or product
          <div className="mt-1 flex rounded-lg border border-stone-300 bg-white focus-within:ring-2 focus-within:ring-stone-400">
            <input value={searchInput} onChange={event => setSearchInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter") applySearch(); }} placeholder="Search activity…" maxLength={100} className="min-w-0 flex-1 rounded-l-lg px-3 py-2 text-sm text-stone-800 outline-none"/>
            <button type="button" onClick={applySearch} aria-label="Search activity" className="px-3 text-stone-600 hover:text-stone-900"><Search size={17}/></button>
          </div>
        </label>
        <button type="button" onClick={resetFilters} className="rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-600 hover:bg-stone-50">Clear</button>
      </div>
    </section>
    {exportError ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{exportError}</div> : null}
    {exportNotice ? <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{exportNotice}</div> : null}

    {query.isLoading ? <div className="rounded-xl border bg-white p-10 text-center text-sm text-stone-500">Loading review activity…</div> : null}
    {query.isError ? <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-700">{(query.error as Error).message}</div> : null}

    {data ? <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-500">
        <p><span className="font-semibold text-stone-800">{data.pagination.total.toLocaleString("en-IN")}</span> activity records</p>
        <p>Showing page {data.pagination.page} of {data.pagination.pages}</p>
      </div>
      {data.sourceLimitReached ? <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">The selected range contains a very large activity history. This view is limited to the most recent source records; narrow the date range for a more complete result.</div> : null}
      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        {data.events.length ? <div className="divide-y divide-stone-100">
          {data.events.map(event => <article key={event.id} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_190px] md:items-start">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${typeStyles[event.type] ?? "bg-stone-100 text-stone-700"}`}>{event.type}</span>
                <h2 className="text-sm font-semibold text-stone-900">{event.action}</h2>
                {typeof event.rating === "number" ? <span className="text-xs text-amber-700">{event.rating} ★</span> : null}
              </div>
              <p className="mt-2 truncate text-sm text-stone-800">{event.reviewTitle}</p>
              <p className="mt-0.5 text-xs text-stone-500">{event.productName}</p>
              <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-stone-600">{event.detail}</p>
              {event.reviewId ? <Link to="/admin/reviews" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-stone-700 underline underline-offset-2 hover:text-black">Open review management <ExternalLink size={12}/></Link> : null}
            </div>
            <div className="text-xs text-stone-500 md:text-right">
              <p className="font-medium text-stone-700">{event.adminName}</p>
              <p className="mt-1">{dateLabel(event.occurredAt)}</p>
            </div>
          </article>)}
        </div> : <div className="p-10 text-center"><ClipboardList className="mx-auto text-stone-300" size={30}/><p className="mt-3 text-sm font-medium text-stone-700">No activity found</p><p className="mt-1 text-xs text-stone-500">Try another date range or clear the search filters.</p></div>}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-stone-500">Updated {dateLabel(data.generatedAt)}</p>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-700 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={15}/> Previous</button>
          <button type="button" disabled={page >= data.pagination.pages} onClick={() => setPage(value => Math.min(data.pagination.pages, value + 1))} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-700 disabled:cursor-not-allowed disabled:opacity-40">Next <ChevronRight size={15}/></button>
        </div>
      </div>
    </> : null}
  </div>;
}
