import { TasteMark } from '@/components/TasteMark/TasteMark';
import { Button } from '@/components/ui/button';
import type { BrewerRow } from '@/lib/barView';
import { useOpenBrew } from '@/lib/brewPage';
import { brewVerb, nextText, recipeText } from '@/lib/brewText';
import { haptics } from '@/lib/haptics';

/** What was made last with a brewer, how it tasted, and what to change. */
export function LastBrew({ row }: { row: BrewerRow }) {
  const { last } = row;
  const next = nextText(row);
  return (
    <>
      {last && (
        <span className="flex min-w-0 items-start gap-1.5 text-muted-foreground text-sm tabular-nums">
          <TasteMark
            taste={last.tasteBucket}
            frozen={last.groundFrozen}
            // Beside the first line of a recipe that takes two.
            className="mt-[calc((1lh-0.875rem)/2)] size-3.5"
          />
          <span className="min-w-0">{recipeText(last)}</span>
        </span>
      )}
      {next && (
        <span
          className={
            last
              ? 'font-semibold text-sm tabular-nums'
              : 'text-balance text-muted-foreground text-sm tabular-nums'
          }
        >
          {next}
        </span>
      )}
    </>
  );
}

/** A brewer on a bag's card: the last recipe with it, and the button that makes it again. */
export function BrewerRowItem({
  bagId,
  coffee,
  row,
  main,
}: {
  bagId: string;
  coffee: string;
  row: BrewerRow;
  /** The likeliest on the card, which has the accent. */
  main: boolean;
}) {
  const openBrew = useOpenBrew();
  const { brewer } = row;
  const verb = brewVerb(brewer.archetype);
  return (
    <li className="flex min-h-16 items-center gap-3 py-2 pr-3 pl-4">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="wrap-anywhere line-clamp-2 font-medium leading-snug">{brewer.name}</span>
        <LastBrew row={row} />
      </span>
      <Button
        variant={main ? 'default' : 'secondary'}
        className="h-12 min-w-20 rounded-xl text-base"
        aria-label={`${verb} ${coffee} with ${brewer.name}`}
        onClick={() => {
          haptics.toggle();
          openBrew({ bag: bagId, brewer: brewer.id });
        }}
      >
        {verb}
      </Button>
    </li>
  );
}
