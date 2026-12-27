import { Component, createRef, type ReactNode } from 'react';
import { lookBefore, slideFrom } from '@/lib/slide';
import { cn } from '@/lib/utils';

type SlidingListProps = {
  /** What the list is made from. Nothing moves while it stays the same. */
  of: unknown;
  className?: string;
  children: ReactNode;
};

/**
 * Around a list whose rows slide to their new places when the user adds, deletes or brings back one,
 * with everything that scrolls with it. What sync, a filter or a search changes shows at once, as
 * all of it does with reduced motion.
 *
 * Each row and each group of rows has a `data-slide` that is unique in the list: for a row the id
 * of what it shows, which tells whose change it was. On an element around the row rather than on the row,
 * whose own size changes under a finger. The card of a group has `data-slide-card` (`SectionCard`
 * brings it), and changes its height with them.
 *
 * A class for `getSnapshotBeforeUpdate` alone, which sees the page before React changes it.
 */
export class SlidingList extends Component<SlidingListProps> {
  private readonly root = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(before: SlidingListProps) {
    return before.of === this.props.of ? null : lookBefore(this.root.current);
  }

  override componentDidUpdate(
    _props: SlidingListProps,
    _state: unknown,
    was: ReturnType<typeof lookBefore>,
  ) {
    const root = this.root.current;
    // Still before the browser paints, but after a long list has measured its new rows in a
    // microtask of its own and placed the others after them.
    if (was && root) queueMicrotask(() => queueMicrotask(() => slideFrom(root, was)));
  }

  override render() {
    const { className, children } = this.props;
    return (
      <div ref={this.root} className={cn('relative min-w-0', className)}>
        {children}
      </div>
    );
  }
}
