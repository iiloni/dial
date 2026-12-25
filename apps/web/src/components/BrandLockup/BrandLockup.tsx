import { APP_NAMES, type ReleaseChannel } from '@dial/shared';

/** The mark beside the channel's name, until the lockups of `dial-brand/` are built in. */
export function BrandLockup({
  channel = import.meta.env.DIAL_CHANNEL,
}: {
  channel?: ReleaseChannel;
}) {
  return (
    <h1 className="flex items-center gap-3 font-bold font-display text-4xl tracking-tight">
      <img src="/favicon-mark.svg" alt="" className="size-11" />
      {APP_NAMES[channel]}
    </h1>
  );
}
