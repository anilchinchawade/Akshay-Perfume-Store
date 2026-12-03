import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Container } from "@/components/common/Container";
import { Button } from "@/components/common/Button";
import { accountService } from "@/features/account/services/accountService";

const date = (value: string) => new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function NotificationsPage() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["my-notifications"], queryFn: accountService.notifications });
  const markOne = useMutation({ mutationFn: accountService.markNotificationRead, onSuccess: () => qc.invalidateQueries({ queryKey: ["my-notifications"] }) });
  const markAll = useMutation({ mutationFn: accountService.markAllNotificationsRead, onSuccess: () => qc.invalidateQueries({ queryKey: ["my-notifications"] }) });
  const notifications = query.data?.data.notifications ?? [];

  return <Container><div className="py-12 sm:py-16">
    <Link to="/account" className="text-xs underline">← My account</Link>
    <div className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Stay in the loop</p><h1 className="mt-3 font-display text-4xl">Notifications</h1><p className="mt-2 text-sm text-muted">Order updates, review reminders, store responses, and return or exchange updates.</p></div>
      {Boolean(query.data?.data.unreadCount) && <Button variant="secondary" onClick={() => markAll.mutate()} disabled={markAll.isPending}><CheckCheck size={15}/> Mark all as read</Button>}
    </div>
    {query.isLoading && <p className="mt-10 animate-pulse text-sm text-muted">Loading notifications…</p>}
    {query.isError && <p role="alert" className="mt-8 text-sm text-red-700">{(query.error as Error).message}</p>}
    {!query.isLoading && !query.isError && notifications.length === 0 && <div className="mt-10 border border-ink/10 p-10 text-center"><Bell className="mx-auto"/><h2 className="mt-4 font-display text-2xl">You're all caught up</h2><p className="mt-2 text-sm text-muted">New order updates will appear here.</p></div>}
    <div className="mt-8 space-y-3">{notifications.map(item => <article key={item._id} className={`border p-5 sm:p-6 ${item.readAt ? "border-ink/10" : "border-gold/50 bg-beige/30"}`}>
      <div className="flex items-start gap-4"><div className="mt-1 rounded-full border border-ink/10 p-2"><Bell size={17}/></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{item.title}</h2>{!item.readAt && <span className="h-2 w-2 rounded-full bg-gold" aria-label="Unread"/>}</div><p className="mt-2 text-sm text-muted">{item.message}</p><p className="mt-2 text-xs text-muted">{date(item.createdAt)}</p><div className="mt-4 flex flex-wrap gap-4"><Link to={item.link} onClick={() => { if (!item.readAt) markOne.mutate(item._id); }} className="text-xs font-semibold uppercase tracking-wider underline underline-offset-4">{item.type === "review_response" ? "View review response →" : item.type.startsWith("return_") ? "View return update →" : item.type.startsWith("review_") ? "View review →" : "View order →"}</Link>{!item.readAt && <button onClick={() => markOne.mutate(item._id)} disabled={markOne.isPending} className="text-xs underline underline-offset-4 disabled:opacity-50">Mark as read</button>}</div></div></div>
    </article>)}</div>
  </div></Container>;
}
