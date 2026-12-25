import { APP_NAMES, type ReleaseChannel } from '@dial/shared';
import { useResolvedTheme } from '@/lib/theme';
import devDark from '../../../../../dial-brand/wordmarks/dev/dial-lockup-horizontal-dev-dark-small.svg?no-inline';
import devLight from '../../../../../dial-brand/wordmarks/dev/dial-lockup-horizontal-dev-light-small.svg?no-inline';
import previewDark from '../../../../../dial-brand/wordmarks/preview/dial-lockup-horizontal-preview-dark-small.svg?no-inline';
import previewLight from '../../../../../dial-brand/wordmarks/preview/dial-lockup-horizontal-preview-light-small.svg?no-inline';
import stableDark from '../../../../../dial-brand/wordmarks/stable/dial-lockup-horizontal-stable-dark-small.svg?no-inline';
import stableLight from '../../../../../dial-brand/wordmarks/stable/dial-lockup-horizontal-stable-light-small.svg?no-inline';

/** The package's small drawings, which are for icons of 25 to 48 px, by the surface under them. */
const LOCKUPS: Record<ReleaseChannel, { light: string; dark: string }> = {
  stable: { light: stableLight, dark: stableDark },
  preview: { light: previewLight, dark: previewDark },
  dev: { light: devLight, dark: devDark },
};
/** The drawing's size, and its icon's in it. */
const CANVAS = { width: 319, height: 112, icon: 112 };

/** The mark beside the wordmark, in the channel's paint. */
export function BrandLockup({
  iconSize,
  channel = import.meta.env.DIAL_CHANNEL,
}: {
  /** The icon's height in CSS pixels, 25 to 48. */
  iconSize: number;
  channel?: ReleaseChannel;
}) {
  const theme = useResolvedTheme();
  const height = (iconSize / CANVAS.icon) * CANVAS.height;
  return (
    <img
      src={LOCKUPS[channel][theme]}
      alt={APP_NAMES[channel]}
      width={(height * CANVAS.width) / CANVAS.height}
      height={height}
      className="block shrink-0"
      draggable={false}
    />
  );
}
