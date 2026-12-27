import { APP_NAMES, type ReleaseChannel } from '@dial/shared';
import { useResolvedTheme } from '@/lib/theme';
import devDark from '../../../../../dial-brand/wordmarks/dev/dial-lockup-horizontal-dev-dark-small.svg?no-inline';
import devLight from '../../../../../dial-brand/wordmarks/dev/dial-lockup-horizontal-dev-light-small.svg?no-inline';
import devStackedDark from '../../../../../dial-brand/wordmarks/dev/dial-lockup-stacked-dev-dark.svg?no-inline';
import devStackedLight from '../../../../../dial-brand/wordmarks/dev/dial-lockup-stacked-dev-light.svg?no-inline';
import previewDark from '../../../../../dial-brand/wordmarks/preview/dial-lockup-horizontal-preview-dark-small.svg?no-inline';
import previewLight from '../../../../../dial-brand/wordmarks/preview/dial-lockup-horizontal-preview-light-small.svg?no-inline';
import previewStackedDark from '../../../../../dial-brand/wordmarks/preview/dial-lockup-stacked-preview-dark.svg?no-inline';
import previewStackedLight from '../../../../../dial-brand/wordmarks/preview/dial-lockup-stacked-preview-light.svg?no-inline';
import stableDark from '../../../../../dial-brand/wordmarks/stable/dial-lockup-horizontal-stable-dark-small.svg?no-inline';
import stableLight from '../../../../../dial-brand/wordmarks/stable/dial-lockup-horizontal-stable-light-small.svg?no-inline';
import stableStackedDark from '../../../../../dial-brand/wordmarks/stable/dial-lockup-stacked-stable-dark.svg?no-inline';
import stableStackedLight from '../../../../../dial-brand/wordmarks/stable/dial-lockup-stacked-stable-light.svg?no-inline';

type Paints = Record<ReleaseChannel, { light: string; dark: string }>;

/**
 * The package's drawings, by the surface under them, with the size of each and of the icon in it.
 * Beside each other they are the small ones, for icons of 25 to 48 px, and one above the other the full
 * ones, for larger icons.
 */
const LOCKUPS = {
  horizontal: {
    paints: {
      stable: { light: stableLight, dark: stableDark },
      preview: { light: previewLight, dark: previewDark },
      dev: { light: devLight, dark: devDark },
    },
    canvas: { width: 319, height: 112, icon: 112 },
  },
  stacked: {
    paints: {
      stable: { light: stableStackedLight, dark: stableStackedDark },
      preview: { light: previewStackedLight, dark: previewStackedDark },
      dev: { light: devStackedLight, dark: devStackedDark },
    },
    canvas: { width: 240, height: 270, icon: 144 },
  },
} satisfies Record<
  string,
  { paints: Paints; canvas: { width: number; height: number; icon: number } }
>;

/** The mark with the wordmark, in the channel's paint. */
export function BrandLockup({
  orientation = 'horizontal',
  iconSize,
  channel = import.meta.env.DIAL_CHANNEL,
}: {
  orientation?: keyof typeof LOCKUPS;
  /** The icon's height in CSS pixels: 25 to 48, or more than that when `stacked`. */
  iconSize: number;
  channel?: ReleaseChannel;
}) {
  const theme = useResolvedTheme();
  const { paints, canvas } = LOCKUPS[orientation];
  const scale = iconSize / canvas.icon;
  return (
    <img
      src={paints[channel][theme]}
      alt={APP_NAMES[channel]}
      width={canvas.width * scale}
      height={canvas.height * scale}
      className="block shrink-0"
      draggable={false}
    />
  );
}
