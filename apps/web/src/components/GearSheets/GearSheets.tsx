import { useEffect } from 'react';
import { EditBrewerSheet, NewBrewerSheet } from '@/components/BrewerForm/BrewerSheets';
import { LogSheet } from '@/components/BurrLog/LogSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { EditGrinderSheet, NewGrinderSheet } from '@/components/GrinderForm/GrinderSheets';
import { useBrewers } from '@/lib/brewers';
import { useBrewsWith, useTrashedWith } from '@/lib/brews';
import { closeCellarSheet, type GearSheet } from '@/lib/cellarSheets';
import { trashedWithText } from '@/lib/cellarText';
import { archiveGear, type GearKind, removeGear } from '@/lib/gearActions';
import { useGrinders, useLogEntry } from '@/lib/grinders';
import { useHeld } from '@/lib/useHeld';

/** The forms and questions about grinders, their log and brewers. `CellarSheets` draws them. */
export function GearSheets({ sheet, open }: { sheet: GearSheet; open: boolean }) {
  const { grinders, isLoading: grindersLoading } = useGrinders();
  const { brewers, isLoading: brewersLoading } = useBrewers();
  const asked = 'id' in sheet ? sheet.id : '';
  const { entry: entryNow, isLoading: logLoading } = useLogEntry(asked);
  const isEntry = sheet.kind === 'editLogEntry';
  const grinderNow = grinders.find(({ id }) => id === (isEntry ? entryNow?.grinderId : asked));
  const brewerNow = brewers.find(({ id }) => id === asked);
  // One that its own sheet has just deleted stays until the sheet has slid away.
  const entry = useHeld(entryNow !== undefined, entryNow);
  const grinder = useHeld(grinderNow !== undefined, grinderNow);
  const brewer = useHeld(brewerNow !== undefined, brewerNow);

  // Another device deleted what it is about.
  const gone =
    open &&
    !(grindersLoading || brewersLoading || logLoading) &&
    asked !== '' &&
    !grinderNow &&
    !brewerNow;
  useEffect(() => {
    if (gone) closeCellarSheet();
  }, [gone]);

  const props = { open, onClose: closeCellarSheet };
  switch (sheet.kind) {
    case 'newGrinder':
      return <NewGrinderSheet {...props} restored={sheet.draft} />;
    case 'newBrewer':
      return <NewBrewerSheet {...props} restored={sheet.draft} />;
    case 'editGrinder':
      return grinder && <EditGrinderSheet {...props} grinder={grinder} restored={sheet.kept} />;
    case 'editBrewer':
      return brewer && <EditBrewerSheet {...props} brewer={brewer} restored={sheet.kept} />;
    case 'swapBurrs':
    case 'adjustZero':
      return (
        grinder && (
          <LogSheet
            {...props}
            grinder={grinder}
            eventType={sheet.kind === 'swapBurrs' ? 'swap_burrs' : 'adjust_zero'}
            restored={sheet.draft && { draft: sheet.draft }}
          />
        )
      );
    case 'editLogEntry':
      return (
        grinder &&
        entry && (
          <LogSheet
            {...props}
            grinder={grinder}
            eventType={entry.eventType}
            entry={entry}
            restored={sheet.kept}
          />
        )
      );
    case 'deleteGrinder':
      return grinder && <DeleteQuestion {...props} kind="grinder" row={grinder} />;
    case 'deleteBrewer':
      return brewer && <DeleteQuestion {...props} kind="brewer" row={brewer} />;
  }
}

/** Asks before gear is deleted. One that turns out to have brews can only be archived. */
function DeleteQuestion({
  open,
  onClose,
  kind,
  row: { id, name, archivedAt },
}: {
  open: boolean;
  onClose: () => void;
  kind: GearKind;
  row: { id: string; name: string; archivedAt: string | null };
}) {
  const { brews } = useBrewsWith(kind === 'grinder' ? 'grinderId' : 'brewerId', id);
  // A grinder leaves them in the Trash.
  const trashed = useTrashedWith('brewerId', id);
  // Archiving it must not turn the question into another one on its way out.
  const { isBrewed, isArchived, inTrash } = useHeld(open, {
    isBrewed: brews.length > 0,
    isArchived: archivedAt !== null,
    inTrash: trashed,
  });
  const confirm = { open, onOpenChange: (next: boolean) => !next && onClose() };
  if (isBrewed && isArchived)
    return (
      <ConfirmDialog
        {...confirm}
        title={`${name} has brews`}
        description="It can't be deleted, so it stays archived. Its past brews stay as they are."
        cancel="Close"
        confirm="Keep it"
        onConfirm={() => {}}
      />
    );
  if (isBrewed)
    return (
      <ConfirmDialog
        {...confirm}
        title={`Archive ${name} instead?`}
        description="It has brews, so it can't be deleted. Archived, new brews don't offer it, and its past brews stay as they are."
        confirm={`Archive ${kind}`}
        onConfirm={() => archiveGear(kind, id, true)}
      />
    );
  return (
    <ConfirmDialog
      {...confirm}
      destructive
      title={`Delete ${name}?`}
      description={
        kind === 'grinder'
          ? "No brew was made with it. Its Burr & Zero Log goes with it. This can't be undone."
          : `${trashedWithText(inTrash) || 'No brew was made with it. '}This can't be undone.`
      }
      confirm={`Delete ${kind}`}
      onConfirm={() => removeGear(kind, id)}
    />
  );
}
