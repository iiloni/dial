import { createFileRoute } from '@tanstack/react-router';
import { BarSettings } from '@/components/BarSettings/BarSettings';

export const Route = createFileRoute('/_app/settings/bar')({ component: BarSettings });
