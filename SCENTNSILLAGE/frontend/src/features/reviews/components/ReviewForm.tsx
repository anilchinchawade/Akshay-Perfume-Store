import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/common/Button";
import { reviewService } from "@/features/reviews/services/reviewService";
import { useAppSelector } from "@/store/hooks";
import { Link } from "react-router-dom";

const schema = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(3, "Add a short review title").max(80),
  comment: z.string().trim().min(20, "Please write at least 20 characters").max(1200),
});

export function ReviewForm({ productId }: { productId: string }) {
  const status = useAppSelector(state => state.auth.status);
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("");

  const eligibilityQuery = useQuery({
    queryKey: ["review-eligibility", productId],
    queryFn: () => reviewService.eligibility(productId),
    enabled: status === "authenticated" && Boolean(productId),
    retry: false,
  });

  const mutation = useMutation({
    mutationFn: () => {
      const payload = schema.parse({ rating, title, comment });
      return reviewService.create({ productId, ...payload });
    },
    onSuccess: async () => {
      setMessage("Thank you. Your review has been submitted for moderation.");
      setTitle("");
      setComment("");
      setRating(5);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["review-eligibility", productId] }),
      ]);
    },
  });

  if (status !== "authenticated") {
    return (
      <div className="border border-ink/10 p-5">
        <p className="text-sm">Sign in to check your review eligibility and share your experience after delivery.</p>
        <Link to="/login" className="mt-2 inline-block text-sm underline">Sign in</Link>
      </div>
    );
  }

  if (eligibilityQuery.isLoading) {
    return <div className="border border-ink/10 p-5 text-sm text-muted">Checking purchase eligibility…</div>;
  }

  if (eligibilityQuery.isError) {
    return (
      <div className="border border-ink/10 p-5">
        <p role="alert" className="text-sm text-red-700">{eligibilityQuery.error.message}</p>
        <button type="button" onClick={() => void eligibilityQuery.refetch()} className="mt-3 text-sm underline">Try again</button>
      </div>
    );
  }

  const eligibility = eligibilityQuery.data?.data;

  if (eligibility?.alreadyReviewed) {
    const statusText = eligibility.reviewStatus === "approved"
      ? "Your review has been approved and is visible to customers."
      : eligibility.reviewStatus === "rejected"
        ? "A review has already been submitted for this fragrance."
        : "Your review has been submitted and is awaiting moderation.";

    return <div className="border border-ink/10 p-5"><p className="text-sm">{statusText}</p><Link to="/account/reviews" className="mt-3 inline-block text-sm underline">View your reviews</Link></div>;
  }

  if (!eligibility?.eligible) {
    return (
      <div className="border border-ink/10 p-5">
        <p className="eyebrow">Verified purchase reviews</p>
        <h3 className="mt-2 font-display text-2xl">Review after delivery</h3>
        <p className="mt-3 text-sm leading-6 text-muted">
          You can submit a review after an order containing this fragrance has been marked delivered and its payment has been completed. COD orders become eligible after collection is recorded.
        </p>
        <Link to="/account/orders" className="mt-3 inline-block text-sm underline">View your orders</Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        setMessage("");
        mutation.mutate();
      }}
      className="border border-ink/10 p-5 sm:p-7"
    >
      <p className="eyebrow">Verified purchase</p>
      <h3 className="mt-2 font-display text-2xl">Write a review</h3>
      <div className="mt-5">
        <span className="text-xs uppercase tracking-wider">Your rating</span>
        <div className="mt-2 flex gap-2">
          {Array.from({ length: 5 }, (_, index) => (
            <button type="button" key={index} onClick={() => setRating(index + 1)} aria-label={`${index + 1} stars`} aria-pressed={rating === index + 1}>
              <Star size={23} className={index < rating ? "fill-gold text-gold" : "text-ink/20"} />
            </button>
          ))}
        </div>
      </div>
      <label className="mt-5 block">
        <span className="mb-2 block text-xs uppercase tracking-wider">Review title</span>
        <input value={title} onChange={event => setTitle(event.target.value)} maxLength={80} required minLength={3} className="w-full border border-ink/20 px-3 py-3 text-sm" />
      </label>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs uppercase tracking-wider">Your comments</span>
        <textarea value={comment} onChange={event => setComment(event.target.value)} rows={4} maxLength={1200} required minLength={20} className="w-full border border-ink/20 px-3 py-3 text-sm" />
      </label>
      {mutation.isError && <p role="alert" className="mt-3 text-sm text-red-700">{mutation.error.message}</p>}
      {message && <p className="mt-3 text-sm text-sage">{message}</p>}
      <Button type="submit" className="mt-5" disabled={mutation.isPending}>
        {mutation.isPending ? "Submitting…" : "Submit review"}
      </Button>
    </form>
  );
}
