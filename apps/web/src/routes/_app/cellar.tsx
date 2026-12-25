import { createFileRoute } from '@tanstack/react-router';
import { validateMainSearch } from '@/lib/pageView';

// Drawn by MainPagePager.
export const Route = createFileRoute('/_app/cellar')({
  validateSearch: validateMainSearch('/cellar'),
  staticData: { holdsLaunchScreen: true },
  component: () => null,
});
