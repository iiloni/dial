import { motion, useMotionValue } from 'motion/react';
import { type ReactNode, useLayoutEffect } from 'react';
import { GUTTER } from '@/lib/layout';
import { paneReveal } from '@/lib/splitView';

/**
 * The pane beside the page where the screen splits (Catch's list-detail layout,
 * `lib/splitView.ts`): it slides in from the right as `paneReveal` grows, and out as it falls,
 * when what it holds is no longer `open`. The page stays usable beside it.
 */
export function DetailPane({
  open,
  width,
  children,
}: {
  open: boolean;
  width: number;
  children: ReactNode;
}) {
  const x = useMotionValue((1 - paneReveal.get()) * width);
  // Followed here rather than with `useTransform`, which waits a frame: the reveal jumps in the
  // commit that mounts the pane when a phone unfolds, and the pane must be drawn in place then.
  useLayoutEffect(() => {
    const update = () => x.set((1 - paneReveal.get()) * width);
    update();
    return paneReveal.on('change', update);
  }, [x, width]);
  return (
    <motion.div
      data-detail-pane=""
      className="fixed top-0 right-0 bottom-0 z-30 flex flex-col pt-[calc(var(--safe-top)+0.75rem)] pr-[max(0.75rem,var(--safe-right))] pb-[calc(var(--safe-bottom)+0.75rem)]"
      style={{ width, paddingLeft: GUTTER / 2, x }}
      inert={!open}
    >
      <div className="relative isolate min-h-0 flex-1">{children}</div>
    </motion.div>
  );
}
