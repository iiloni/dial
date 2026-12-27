import { createFileRoute } from '@tanstack/react-router';
import { Trash } from '@/components/Trash/Trash';

export const Route = createFileRoute('/_app/settings/trash')({ component: Trash });
