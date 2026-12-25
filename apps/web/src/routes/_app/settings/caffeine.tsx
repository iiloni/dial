import { createFileRoute } from '@tanstack/react-router';
import { CaffeineSettings } from '@/components/CaffeineSettings/CaffeineSettings';

export const Route = createFileRoute('/_app/settings/caffeine')({ component: CaffeineSettings });
