import { motion } from 'motion/react';
import { type ReactNode, type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import { PageHeader } from '@/components/PageHeader/PageHeader';
import { settingsDragY, useSettingsSwipeY } from '@/lib/settingsSwipe';
import { centeredBox, pageGlideAt, paneReveal, usePaneGeometry } from '@/lib/splitView';
import { useSwipeToDismiss } from '@/lib/useSwipeToDismiss';
import { cn } from '@/lib/utils';

/**
 * A page of the app: its header, with the title, Settings and the account, and its content in one
 * column. A `wide` page has room on a desktop for two columns or a chart. One that `onPull` closes, as
 * Settings on a phone, leaves by a pull down at its top, Bounce's: its title, its content and the dock
 * move with the finger (`lib/settingsSwipe.ts`).
 */
export function Page({
  title,
  wide = false,
  onPull,
  children,
}: {
  title: string;
  wide?: boolean;
  /** Leaves the page when it is pulled away. Without it the page does not pull. */
  onPull?: () => void;
  children: ReactNode;
}) {
  const pulls = onPull !== undefined;
  const pullY = useSettingsSwipeY();
  const pullRef = useSwipeToDismiss({
    dragY: settingsDragY,
    onDismiss: () => onPull?.(),
    enabled: pulls,
    scrollElement: document.scrollingElement ?? document.documentElement,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Turning to another page ends the pull as well as leaving.
  useLayoutEffect(() => {
    if (!pulls) return;
    const reset = () => settingsDragY.jump(0);
    reset();
    return reset;
  }, [pulls, title]);

  const page = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  usePaneGlide(page, content);
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      page.current = element;
      pullRef(element);
    },
    [pullRef],
  );
  return (
    <div
      ref={attach}
      className={cn(
        'mx-auto flex w-full max-w-2xl flex-col',
        wide ? 'md:max-w-5xl' : 'md:max-w-3xl',
        // The whole screen above the dock takes the pull, however short the page.
        pulls && 'flex-1',
      )}
    >
      <PageHeader title={title} offsetY={pulls ? pullY : undefined} />
      {/* The content moves and not the page, whose header is fixed. */}
      <motion.div
        ref={content}
        data-page-body=""
        className="flex flex-col gap-6 pt-4 short:pt-2 pr-[max(var(--gutter),var(--page-safe-right))] pl-[max(var(--gutter),var(--page-safe-left))] [--gutter:1rem] md:[--gutter:2rem]"
        style={pulls ? { y: pullY } : undefined}
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Brings the page's content to its place beside the detail pane with the pane, rather than in the
 * one step its column takes (`pageGlideAt`), its rows reflowing as it narrows. Bounce's.
 *
 * Written to the element directly, in the same commit as the column's new width, so nothing is
 * ever drawn where the page has not been. It is gone at rest.
 */
function usePaneGlide(
  page: RefObject<HTMLDivElement | null>,
  content: RefObject<HTMLDivElement | null>,
) {
  const geometry = usePaneGeometry();
  useLayoutEffect(() => {
    const outer = page.current;
    const element = content.current;
    if (!geometry || !outer || !element) return;
    const maxWidth = Number.parseFloat(getComputedStyle(outer).maxWidth);
    const box = centeredBox(Number.isFinite(maxWidth) ? maxWidth : Number.POSITIVE_INFINITY);
    const update = () => {
      const glide = pageGlideAt(geometry, box, paneReveal.get());
      element.style.translate = glide ? `${glide.x}px 0` : '';
      element.style.width = glide ? `${glide.width}px` : '';
    };
    update();
    const stop = paneReveal.on('change', update);
    return () => {
      stop();
      element.style.translate = '';
      element.style.width = '';
    };
  }, [geometry, page, content]);
}
