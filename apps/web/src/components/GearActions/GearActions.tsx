import { Archive, ArchiveRestore, Pencil, Star } from 'lucide-react';
import { DeleteButton } from '@/components/DetailView/DetailView';
import { IconButton } from '@/components/IconButton/IconButton';
import { Button } from '@/components/ui/button';
import { openCellarSheet } from '@/lib/cellarSheets';
import { archiveGear, type GearKind } from '@/lib/gearActions';

/** Under the title of an open grinder or brewer: whether new brews start with it. */
export function DefaultMark({
  isDefault,
  hasRivals,
  words,
  onMake,
}: {
  isDefault: boolean;
  /** Without another one to pick there is nothing to say. */
  hasRivals: boolean;
  /** What being the default means, and the button that makes it so. */
  words: { is: string; make: string };
  onMake: () => void;
}) {
  if (!hasRivals) return null;
  return isDefault ? (
    <p className="flex items-center gap-2 text-muted-foreground text-sm">
      <Star className="size-4 shrink-0" aria-hidden />
      {words.is}
    </p>
  ) : (
    <Button variant="secondary" className="rounded-xl" onClick={onMake}>
      <Star aria-hidden />
      {words.make}
    </Button>
  );
}

/** At the top of an archived one. */
export function ArchivedCard({ kind, id }: { kind: GearKind; id: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <p className="text-sm">
        Archived: new brews don't offer it. Its past brews stay as they are.
      </p>
      <Button className="rounded-xl" onClick={() => archiveGear(kind, id, false)}>
        <ArchiveRestore aria-hidden />
        Bring it back
      </Button>
    </div>
  );
}

/** In the top right corner: the bin for one that no brew was made with, and the pencil. */
export function GearTools({
  kind,
  id,
  canDelete,
}: {
  kind: GearKind;
  id: string;
  canDelete: boolean;
}) {
  const isGrinder = kind === 'grinder';
  return (
    <>
      {canDelete && (
        <DeleteButton
          label={`Delete ${kind}`}
          onDelete={() =>
            openCellarSheet({ kind: isGrinder ? 'deleteGrinder' : 'deleteBrewer', id })
          }
        />
      )}
      <IconButton
        label={`Edit ${kind}`}
        onClick={() => openCellarSheet({ kind: isGrinder ? 'editGrinder' : 'editBrewer', id })}
      >
        <Pencil />
      </IconButton>
    </>
  );
}

/** At the end of the view of one in use. */
export function ArchiveButton({ kind, id }: { kind: GearKind; id: string }) {
  return (
    <Button
      variant="ghost"
      className="self-center text-muted-foreground"
      onClick={() => archiveGear(kind, id, true)}
    >
      <Archive aria-hidden />
      {`Archive ${kind}`}
    </Button>
  );
}
