import { deviceTimeZone } from '@dial/shared';
import { Button } from '@/components/ui/button';
import { setBarTimeZone, useBar } from '@/lib/bars';
import { haptics } from '@/lib/haptics';

/** The zone the bar's dates are read in, and the device's own when that is another one. */
export function BarTimeZone() {
  const { bar } = useBar();
  if (!bar) return null;
  const here = deviceTimeZone();
  return (
    <section aria-label="Time zone" className="flex flex-col items-center gap-3">
      <p className="text-muted-foreground text-sm">Time zone: {bar.timeZone}</p>
      {here !== null && here !== bar.timeZone && (
        <Button
          variant="secondary"
          onClick={() => {
            haptics.selection();
            setBarTimeZone(bar.id, here);
          }}
        >
          Use {here}
        </Button>
      )}
    </section>
  );
}
