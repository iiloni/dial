import type { Mode } from '@dial/shared';

/** The two ways to use Dial, in the spec's words. */
export const MODES = [
  {
    value: 'guided',
    label: 'Guided',
    description: 'One change at a time, with plain advice after each shot.',
  },
  {
    value: 'streamlined',
    label: 'Streamlined',
    description: 'Every control and chart, straight away.',
  },
] as const satisfies ReadonlyArray<{ value: Mode; label: string; description: string }>;
