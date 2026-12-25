import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';
import { PageHeader } from '@/components/PageHeader/PageHeader';
import { centeredBox, pageGlideAt, paneReveal, usePaneGeometry } from '@/lib/splitView';
import { cn } from '@/lib/utils';

/**
 * A page of the app: its header, with the title, Settings and the account, and its content in one
 * column. A `wide` page has room on a desktop for two columns or a chart.
 */
export function Page({
  title,
  wide = false,
  children,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const page = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  usePaneGlide(page, content);
  return (
    <div
      ref={page}
      className={cn(
        'mx-auto flex w-full max-w-2xl flex-col',
        wide ? 'md:max-w-5xl' : 'md:max-w-3xl',
      )}
    >
      <PageHeader title={title} />
      <div
        ref={content}
        data-page-body=""
        className="flex flex-col gap-6 pt-4 short:pt-2 pr-[max(var(--gutter),var(--page-safe-right))] pl-[max(var(--gutter),var(--page-safe-left))] [--gutter:1rem] md:[--gutter:2rem]"
      >
        {children}
      </div>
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
