import { useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { CaffeineQuickAdd } from '@/components/CaffeineQuickAdd/CaffeineQuickAdd';
import { useSearchCellar } from '@/lib/cellarSearch';
import { useOpenTab } from '@/lib/openTab';
import { SHORTCUTS, shortcutsHelp, useShortcut } from '@/lib/shortcuts';
import { useStartBrew } from '@/lib/startBrew';

/** The keyboard shortcuts that work on every page, and the list of them. `DetailHost` has Escape. */
export function KeyboardShortcuts() {
  const openTab = useOpenTab();
  const [isAdding, setIsAdding] = useState(false);
  useShortcut('1', () => openTab('/'));
  useShortcut('2', () => openTab('/cellar'));
  useShortcut('3', () => openTab('/insights'));
  useShortcut('b', useStartBrew());
  useShortcut('c', () => setIsAdding(true));
  useShortcut('/', useSearchCellar());
  useShortcut('?', () => shortcutsHelp.set(true));
  return (
    <>
      <CaffeineQuickAdd open={isAdding} onClose={() => setIsAdding(false)} />
      <BottomSheet
        open={shortcutsHelp.use()}
        onOpenChange={shortcutsHelp.set}
        title="Keyboard shortcuts"
      >
        <dl className="divide-y divide-foreground/[0.06] rounded-2xl bg-foreground/[0.05]">
          {SHORTCUTS.map(({ keys, label }) => (
            <div
              key={label}
              className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
            >
              <dt className="min-w-0 flex-1 basis-[5.3rlh]">{label}</dt>
              <dd className="flex shrink-0 gap-1">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className="flex h-7 min-w-7 items-center justify-center rounded-md border bg-card px-1.5 font-medium font-sans text-sm"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </BottomSheet>
    </>
  );
}
