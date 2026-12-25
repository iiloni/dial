import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { CaffeineQuickAdd } from '@/components/CaffeineQuickAdd/CaffeineQuickAdd';
import { IconButton } from '@/components/IconButton/IconButton';
import { mgText } from '@/lib/caffeineText';
import { haptics } from '@/lib/haptics';
import { useCaffeinePresets } from '@/lib/caffeinePresets';
import { useCaffeineToday } from '@/lib/useCaffeineToday';
import { cn } from '@/lib/utils';

/** Today's caffeine in one line, which opens Insights, and a + that adds a drink from outside. */
export function CaffeineChip() {
  const { totalMg, state, isAwaited } = useCaffeineToday();
  const presets = useCaffeinePresets();
  const [adding, setAdding] = useState(false);
  const isOver = state === 'over';
  return (
    <div className="flex">
      <div
        className={cn(
          'flex min-w-0 items-center rounded-full border bg-card text-card-foreground',
          // Its place is kept, so nothing below it moves as the drinks arrive.
          isAwaited && 'invisible',
        )}
      >
        <Link
          to="/insights"
          className={cn(
            'flex min-h-11 items-center rounded-full pl-4 text-sm tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60',
            presets.length > 0 ? 'pr-1.5' : 'pr-4',
            isOver && 'text-caffeine-over',
          )}
        >
          <span>
            <span className="font-semibold">{mgText(totalMg)}</span>
            {isOver ? ' today · over' : ' today'}
          </span>
          <span className="sr-only">. Open caffeine</span>
        </Link>
        {presets.length > 0 && (
          <IconButton
            label="Add caffeine"
            className="text-brand"
            onClick={() => {
              haptics.toggle();
              setAdding(true);
            }}
          >
            <Plus className="size-5" />
          </IconButton>
        )}
      </div>
      <CaffeineQuickAdd open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
