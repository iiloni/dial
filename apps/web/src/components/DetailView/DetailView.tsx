import { ChevronLeft, Trash2, X } from 'lucide-react';
import { createContext, type ReactNode, use } from 'react';
import { SHEET_TITLE } from '@/components/BottomSheet/BottomSheet';
import { IconButton } from '@/components/IconButton/IconButton';
import { ScrollBox } from '@/components/ui/scroll-area';
import { closeDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

/** Where the open view stands: the pane beside the page, or the sheet over it. */
export type DetailPlacement = 'pane' | 'sheet';
export const DetailPlacementContext = createContext<DetailPlacement>('sheet');

/** The open view's name, which the pane and the sheet around it take as theirs. */
export const DETAIL_TITLE_ID = 'detail-title';

/**
 * The frame of an open bag, coffee, grinder, brewer or brew: its name, what can be done with it at
 * the top, Close, its content, which scrolls, and a footer that stays in reach under it. It is the
 * same view in the pane and in the sheet, so write the content for a column of 300 px or more;
 * `@container` tells it how wide it is.
 *
 * A fold turns one into the other around the content, which stays mounted: keep `children`,
 * `actions` and `footer` where they are in the tree whatever the placement.
 */
export function DetailView({
  title,
  subtitle,
  actions,
  footer,
  children,
}: {
  title: string;
  /** A line under the title, such as a bag's roaster. */
  subtitle?: ReactNode;
  /**
   * Icon buttons in the top right corner: `DeleteButton`, then the pencil. What is used most belongs in
   * the content, with words.
   */
  actions?: ReactNode;
  /** What finishes the view, such as Save. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const pane = use(DetailPlacementContext) === 'pane';
  return (
    <div data-detail-view="" className="flex min-h-0 flex-auto flex-col">
      <div
        className={cn(
          'flex shrink-0 items-center gap-1',
          pane
            ? 'justify-between pb-3'
            : // With large text the name would be left a few letters a line: the buttons then go above it.
              ['flex-wrap-reverse pt-3 pr-3 pl-5', subtitle ? 'pb-1' : 'pb-3'],
        )}
      >
        {pane && (
          <div className="glass flex rounded-[var(--dock-radius)] p-0.5">
            <CloseButton pane />
          </div>
        )}
        {!pane && (
          <h2 id={DETAIL_TITLE_ID} className={cn(SHEET_TITLE, 'basis-[min(5rlh,100%)]')}>
            {title}
          </h2>
        )}
        <div className="ml-auto flex shrink-0 gap-1">
          <div
            className={cn(
              'flex',
              !actions && 'hidden',
              pane && 'glass rounded-[var(--dock-radius)] p-0.5',
            )}
          >
            {actions}
          </div>
          {!pane && <CloseButton />}
        </div>
      </div>
      <div
        className={cn(
          'flex min-h-0 flex-auto flex-col',
          pane &&
            'overflow-hidden rounded-3xl border border-border/70 bg-background shadow-[0_1px_2px_oklch(0_0_0/0.06),0_12px_32px_-16px_oklch(0_0_0/0.18)]',
        )}
      >
        <ScrollBox
          className={cn('[--scrollbar-inset:0.25rem]', pane && 'flex-1')}
          viewportClassName="px-5"
        >
          <div className={cn('@container flex flex-col gap-5', pane ? 'pt-5 pb-8' : 'pb-2')}>
            {(pane || subtitle) && (
              <div className="flex flex-col gap-1">
                {pane && (
                  <h2
                    id={DETAIL_TITLE_ID}
                    className="text-balance font-display font-semibold text-3xl leading-tight tracking-[-0.015em]"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && <p className="text-muted-foreground text-sm">{subtitle}</p>}
              </div>
            )}
            {children}
          </div>
        </ScrollBox>
        <div className={cn('shrink-0 px-5', !footer && 'hidden', pane ? 'pt-3 pb-5' : 'pt-3')}>
          {footer}
        </div>
      </div>
    </div>
  );
}

/**
 * The red bin of an open view, first among its `actions`: away from Close, and with some room before
 * the pencil, which stays in its place when there is nothing to delete.
 */
export function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <IconButton
      label={label}
      className="mr-2 text-destructive hover:text-destructive"
      onClick={onDelete}
    >
      <Trash2 />
    </IconButton>
  );
}

function CloseButton({ pane = false }: { pane?: boolean }) {
  return (
    <IconButton
      label="Close"
      tooltipSide={pane ? 'bottom' : undefined}
      // The other placement's Close takes the focus over (`lib/keepFocus.ts`).
      data-focus-key="detail-close"
      className={pane ? 'rounded-[calc(var(--dock-radius)-0.125rem)] [&_svg]:size-6' : undefined}
      onClick={() => {
        haptics.selection();
        closeDetail();
      }}
    >
      {pane ? <ChevronLeft /> : <X />}
    </IconButton>
  );
}
