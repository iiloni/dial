import type { ReactNode } from 'react';
import { SectionCard } from '@/components/SectionCard/SectionCard';

/**
 * Facts about what is open, as names with their values in one card: "Roasted" and "Dec 1". A fact
 * without a value is left out, and so is a card without facts.
 */
export function DetailRows({
  title,
  rows,
}: {
  title: string;
  rows: readonly (readonly [name: string, value: ReactNode])[];
}) {
  const known = rows.filter(([, value]) => value === 0 || Boolean(value));
  if (known.length === 0) return null;
  return (
    <SectionCard title={title} flush>
      <dl className="divide-y">
        {known.map(([name, value], index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Values a user named can share a name.
          <div key={index} className="flex min-h-11 flex-wrap items-baseline gap-x-4 px-4 py-2.5">
            <dt className="text-muted-foreground text-sm">{name}</dt>
            <dd className="wrap-anywhere min-w-0 flex-1 text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}

/** What someone wrote, with the lines as they broke them. */
export function NotesCard({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <SectionCard title="Notes">
      <p className="wrap-anywhere whitespace-pre-wrap">{children}</p>
    </SectionCard>
  );
}
