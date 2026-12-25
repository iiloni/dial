import { Archive, ArchiveRestore, Star, Trash2 } from 'lucide-react';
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
    <Button variant="secondary" className="h-12 rounded-xl" onClick={onMake}>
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
      <Button className="h-12 rounded-xl" onClick={() => archiveGear(kind, id, false)}>
        <ArchiveRestore aria-hidden />
        Bring it back
      </Button>
    </div>
  );
}

/** At the end of the view: Archive, and Delete for one that no brew was made with. */
export function PutAway({
  kind,
  id,
  archived,
  canDelete,
}: {
  kind: GearKind;
  id: string;
  archived: boolean;
  canDelete: boolean;
}) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {!archived && (
        <Button
          variant="ghost"
          className="text-muted-foreground"
          onClick={() => archiveGear(kind, id, true)}
        >
          <Archive aria-hidden />
          {`Archive ${kind}`}
        </Button>
      )}
      {canDelete && (
        <Button
          variant="ghost"
          className="text-muted-foreground"
          onClick={() =>
            openCellarSheet({ kind: kind === 'grinder' ? 'deleteGrinder' : 'deleteBrewer', id })
          }
        >
          <Trash2 aria-hidden />
          {`Delete ${kind}`}
        </Button>
      )}
    </div>
  );
}
