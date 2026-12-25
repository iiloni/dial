import { createFileRoute } from '@tanstack/react-router';
import { validateMainSearch } from '@/lib/pageView';

// Drawn by MainPagePager.
export const Route = createFileRoute('/_app/insights')({
  validateSearch: validateMainSearch('/insights'),
  staticData: { holdsLaunchScreen: true },
  component: () => null,
});
