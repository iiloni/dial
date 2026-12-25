import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { curves } from '@/lib/motion';

/**
 * A calm stand-in for a page, a tab or a list with nothing to show yet: an icon, a title, a line
 * and what to do about it. Catch's and Bounce's, with room for an action.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  /** One line under the title. */
  children?: ReactNode;
  /** The button that fills the page, such as New bag. Left out while there is none to offer. */
  action?: ReactNode;
}) {
  return (
    <motion.div
      // The content entry's settle, which reduced motion turns into a fade.
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={curves.enter}
      className="flex flex-col items-center gap-3 px-6 pt-14 text-center short:pt-6"
    >
      <span className="flex size-16 items-center justify-center rounded-3xl bg-foreground/[0.06] text-muted-foreground">
        <Icon className="size-7" aria-hidden />
      </span>
      <h2 className="text-balance font-display font-semibold text-xl tracking-[-0.01em]">
        {title}
      </h2>
      {children && (
        <p className="max-w-xs text-balance text-muted-foreground text-sm">{children}</p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </motion.div>
  );
}
