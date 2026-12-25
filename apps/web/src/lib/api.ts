import { healthSchema } from '@dial/shared';

export const api = {
  health: async (signal?: AbortSignal) => {
    const response = await fetch('/api/health', { cache: 'no-store', signal });
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return healthSchema.parse(await response.json());
  },
};
