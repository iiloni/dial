import type { ReactNode } from 'react';
import { Page } from '@/components/Page/Page';
import { Button } from '@/components/ui/button';
import { type BrewAction, useBrewAction } from '@/lib/brewPage';
import { useLayoutMode } from '@/lib/layout';
import { cn } from '@/lib/utils';

/**
 * The brew logger's page. A phone held upright shows the timer over the fields, where it stays while
 * they scroll under it if the page is tall enough for both, and puts `action`, Save, in the dock,
 * where Brew was. Where the dock is at the left, on a desktop or a phone on its
 * side, the timer stands beside the fields with Save under it, and both stay in view while the
 * fields scroll. A phone on its side has no room for that at a very large font (under 28rem), and
 * shows them one after the other. Folding changes only classes, so a running timer and typed text stay.
 */
export function BrewFrame({
  title = 'Brew',
  timer,
  action = null,
  children,
}: {
  title?: string;
  timer?: ReactNode;
  /** Keep it the same object between renders, with `useMemo`: the dock follows it. */
  action?: BrewAction | null;
  children: ReactNode;
}) {
  const { side } = useLayoutMode();
  useBrewAction(action);
  const aside = Boolean(timer || (side && action));
  return (
    <Page title={title} wide={aside}>
      <div
        className={
          aside
            ? 'grid items-start gap-3 side:gap-6 side:min-[28rem]:grid-cols-[minmax(0,1fr)_minmax(11rem,38%)] md:side:gap-8'
            : undefined
        }
      >
        {aside && (
          <div
            data-brew-aside=""
            className={cn(
              // Over the header's blur, which would fade the digits.
              'flex flex-col gap-4 side:min-[28rem]:sticky side:min-[28rem]:top-[calc(var(--safe-top)+var(--header-height)+0.5rem)] side:min-[28rem]:z-30 side:min-[28rem]:col-start-2 side:min-[28rem]:row-start-1',
              // `styles.css` makes it stay on an upright phone, and hides what scrolls under it.
              'not-side:-mx-(--gutter) not-side:px-(--gutter) not-side:pb-3',
            )}
          >
            {timer}
            {side && action && (
              <Button
                data-focus-key="brew-save"
                className="h-14 rounded-2xl text-base"
                disabled={action.disabled}
                onClick={action.onPress}
              >
                {action.label}
              </Button>
            )}
          </div>
        )}
        <div
          className={cn(
            'flex min-w-0 flex-col gap-6 side:min-[28rem]:col-start-1 side:min-[28rem]:row-start-1',
            // What takes the focus stops below the timer.
            timer && 'not-side:[&_:is(button,input)]:scroll-mt-60',
          )}
        >
          {children}
        </div>
      </div>
    </Page>
  );
}
