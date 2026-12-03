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
  comment: z.string().trim().min(2, "Please write at least 2 characters").max(1200),
});

export function ReviewForm({ productId }: { productId: string }) {
  const status = useAppSelector(state => state.auth.status);
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const eligibilityQuery = useQuery({
    queryKey: ["review-eligibility", productId],
    queryFn: () => reviewService.eligibility(productId),
    enabled: status === "authenticated" && Boolean(productId),
    retry: false,
  });

  const mutation = useMutation({
    mutationFn: () => {
      const payload = schema.parse({ rating, title, comment });
      return reviewService.create({ productId, ...payload, photos });
    },
    onSuccess: async () => {
      setMessage("Thank you. Your review has been submitted for moderation.");
      setTitle("");
      setComment("");
      setRating(5);
      setPhotos([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["review-eligibility", productId] }),
      ]);
    },
  });


  async function uploadReviewPhotos(files: FileList | null) {
    if (!files?.length) return;
    setPhotoError("");
    const chosen = Array.from(files);
    if (photos.length + chosen.length > 4) { setPhotoError("You can attach up to four photos to a review."); return; }
    if (chosen.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setPhotoError("Use JPG, PNG or WEBP photos up to 5 MB each."); return;
    }
    setUploadingPhotos(true);
    try {
      const signature = (await reviewService.uploadSignature()).data;
      const uploaded: string[] = [];
      for (const file of chosen) {
        const body = new FormData();
        body.append("file", file);
        body.append("api_key", signature.apiKey);
        body.append("timestamp", String(signature.timestamp));
        body.append("folder", signature.folder);
        body.append("signature", signature.signature);
        const response = await fetch(`https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`, { method: "POST", body });
        const result = await response.json() as { secure_url?: string; error?: { message?: string } };
        if (!response.ok || !result.secure_url) throw new Error(result.error?.message || "Review photo upload failed.");
        uploaded.push(result.secure_url);
      }
      setPhotos(current => [...current, ...uploaded]);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Review photo upload failed.");
    } finally {
      setUploadingPhotos(false);
    }
  }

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
        <textarea value={comment} onChange={event => setComment(event.target.value)} rows={4} maxLength={1200} required minLength={2} className="w-full border border-ink/20 px-3 py-3 text-sm" />
      </label>
      <div className="mt-5">
        <span className="mb-2 block text-xs uppercase tracking-wider">Add photos (optional)</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploadingPhotos || photos.length >= 4} onChange={event => { void uploadReviewPhotos(event.target.files); event.currentTarget.value = ""; }} className="block w-full text-xs file:mr-3 file:border file:border-ink/20 file:bg-transparent file:px-3 file:py-2" />
        <p className="mt-1 text-[11px] text-muted">Up to 4 JPG, PNG or WEBP photos · 5 MB maximum per photo. Photos appear publicly only if your review is approved.</p>
        {uploadingPhotos && <p className="mt-2 text-xs text-muted">Uploading photos…</p>}
        {photoError && <p role="alert" className="mt-2 text-xs text-red-700">{photoError}</p>}
        {photos.length > 0 && <div className="mt-3 grid grid-cols-4 gap-2">{photos.map((photo, index) => <div key={photo} className="relative"><img src={photo} alt={`Review upload ${index + 1}`} className="aspect-square w-full object-cover"/><button type="button" onClick={() => setPhotos(current => current.filter(item => item !== photo))} aria-label={`Remove photo ${index + 1}`} className="absolute right-1 top-1 bg-white px-2 py-1 text-xs">×</button></div>)}</div>}
      </div>
      {mutation.isError && <p role="alert" className="mt-3 text-sm text-red-700">{mutation.error.message}</p>}
      {message && <p className="mt-3 text-sm text-sage">{message}</p>}
      <Button type="submit" className="mt-5" disabled={mutation.isPending || uploadingPhotos}>
        {mutation.isPending ? "Submitting…" : "Submit review"}
      </Button>
    </form>
  );
}
