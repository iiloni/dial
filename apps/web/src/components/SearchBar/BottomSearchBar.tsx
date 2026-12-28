import { motion, useIsPresent, useTransform } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageColumnLayer } from '@/components/PageColumnLayer/PageColumnLayer';
import { dockScrollProgress, dockYields } from '@/lib/dockScroll';
import { useKeyboardUp } from '@/lib/keyboard';
import { usePageSurface } from '@/lib/pageSurface';
import { FilterButton, SearchField, type SearchProps } from './SearchBar';

/**
 * The search of a main page and the button of its filters in reach of a thumb, above the dock:
 * Bounce's. It drops into the dock's place as that slides away: with a scroll, and while a keyboard
 * is up to type in it.
 * For a page with its dock along the bottom; elsewhere `SearchBar` stands over the list.
 *
 * It is drawn beside the page's header, outside what the pager moves, and follows the page by
 * itself. `--bottom-search` is the room that it takes, which the page leaves under its content.
 */
export function BottomSearchBar({ filters, onFilters, filterRef, ...search }: SearchProps) {
  const surface = usePageSurface();
  // The tab it belongs to fades away when another is opened, and this is not inside it.
  const present = useIsPresent();
  const y = useTransform(() => {
    const progress = dockScrollProgress.get();
    return progress === 0 ? 0 : `calc(${progress} * (var(--dock-height) + 0.5rem))`;
  });
  const [typing, setTyping] = useState(false);
  const yields = useKeyboardUp() && typing && present;
  useEffect(() => {
    dockYields.set(yields);
    return () => dockYields.set(false);
  }, [yields]);
  if (!present) return null;
  const bar = (
    // Over the blur at the page's foot, which comes later in the document.
    <PageColumnLayer className="z-[31]">
      <motion.div
        data-bottom-search=""
        style={{ x: surface?.x, y }}
        className="absolute inset-x-0 bottom-[calc(var(--dock-bottom)+var(--dock-height)+0.5rem)] flex justify-center pr-[max(0.75rem,var(--page-safe-right))] pl-[max(0.75rem,var(--page-safe-left))]"
      >
        <search
          onFocus={({ target }) => setTyping(target instanceof HTMLInputElement)}
          onBlur={() => setTyping(false)}
          className="pointer-events-auto flex w-full max-w-md gap-2"
        >
          <SearchField {...search} floating className="flex-1" />
          <FilterButton floating filters={filters} onPress={onFilters} buttonRef={filterRef} />
        </search>
      </motion.div>
    </PageColumnLayer>
  );
  if (!surface) return bar;
  return surface.headerHost && createPortal(bar, surface.headerHost);
}
