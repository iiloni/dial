import { Link } from '@tanstack/react-router';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { haptics } from '@/lib/haptics';
import { springs } from '@/lib/motion';
import { type SettingsPage, settingsSectionsFor } from '@/lib/settings';
import { cn } from '@/lib/utils';

type Props = {
  /** The open page. */
  current: SettingsPage | null;
  /** Lists the pages beside the open one; otherwise the phone's dock picks between them. */
  wide: boolean;
  admin: boolean;
  children: ReactNode;
};

/**
 * Settings' frame around its open page, the siblings'. Wide, the pages are listed in a
 * column beside it, under their sections, and the open one is named over it. Narrow, the page
 * fills the screen under its own title, and the dock picks between the pages
 * (`SettingsTabPicker`). The page keeps its place in the tree either way, so a form half filled in
 * survives a phone being folded.
 */
export function SettingsLayout({ current, wide, admin, children }: Props) {
  return (
    <div className="@container">
      <div
        className={cn(
          // A large font leaves no room beside the list: the page goes under it.
          wide && 'grid gap-6 [--nav:9rem] md:gap-8 md:[--nav:12rem]',
          wide &&
            (current?.section === 'Admin'
              ? '@min-[17.3rlh]:grid-cols-[var(--nav)_minmax(0,48rem)]'
              : '@min-[17.3rlh]:grid-cols-[var(--nav)_minmax(0,42rem)]'),
        )}
      >
        {wide && <SettingsNav current={current} admin={admin} />}
        <div data-settings-page="" className="flex min-w-0 flex-col gap-4">
          {wide && current && (
            <h2 className="px-1 font-display font-bold text-2xl tracking-[-0.02em]">
              {current.label}
            </h2>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Settings' pages as a column of tabs, whose selection slides between them. */
function SettingsNav({ current, admin }: { current: SettingsPage | null; admin: boolean }) {
  return (
    <nav
      aria-label="Settings pages"
      className="@min-[17.3rlh]:sticky top-[calc(var(--safe-top)+var(--header-height)+1rem)] flex flex-col gap-6 self-start"
    >
      {settingsSectionsFor(admin).map((section) => (
        <section key={section.label} aria-label={section.label} className="flex flex-col gap-1">
          <h3 className="px-3 pb-1 font-medium text-muted-foreground text-sm">{section.label}</h3>
          {section.pages.map((page) => {
            const Icon = page.icon;
            const selected = current?.path === page.path;
            return (
              <Link
                key={page.path}
                to={page.path}
                // Switching pages replaces history, so Back leaves Settings in one step.
                replace
                aria-current={selected ? 'page' : undefined}
                data-focus-key={selected ? 'settings-pages' : undefined}
                // Selection is drawn from the open page, which the router agrees with only for
                // this exact location.
                activeOptions={{ exact: true }}
                onClick={() => {
                  if (!selected) haptics.selection();
                }}
                className={cn(
                  'relative z-0 flex h-11 items-center gap-3 rounded-xl px-3 font-medium outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/70',
                  selected
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
                )}
              >
                {selected && (
                  <motion.span
                    layoutId="settings-nav"
                    aria-hidden
                    className="-z-10 absolute inset-0 rounded-xl bg-foreground/[0.08]"
                    transition={springs.snappy}
                  />
                )}
                <Icon className="size-5" aria-hidden />
                {page.label}
              </Link>
            );
          })}
        </section>
      ))}
    </nav>
  );
}
