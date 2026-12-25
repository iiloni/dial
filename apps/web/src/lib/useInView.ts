import { type RefObject, useEffect, useState } from 'react';

/** Whether any of an element is on screen, for what need not go on while nobody sees it. */
export function useInView(element: RefObject<Element | null>) {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const target = element.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1);
      if (last) setInView(last.isIntersecting);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return inView;
}
