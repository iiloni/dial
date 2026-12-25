import { Star } from 'lucide-react';

/** How a brew was rated, from 1 to 5: a star and the number. */
export function Rating({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <Star className="size-3.5 fill-current" aria-hidden />
      <span className="sr-only">Rated </span>
      {rating}
      <span className="sr-only"> of 5</span>
    </span>
  );
}
