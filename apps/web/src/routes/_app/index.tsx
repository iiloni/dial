import { createFileRoute } from '@tanstack/react-router';
import { validateMainSearch } from '@/lib/pageView';

// MainPagePager draws the main pages, and keeps the incoming one mounted when a swipe commits.
export const Route = createFileRoute('/_app/')({
  validateSearch: validateMainSearch('/'),
  staticData: { holdsLaunchScreen: true },
  component: () => null,
});
