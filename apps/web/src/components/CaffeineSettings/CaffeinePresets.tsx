import { CAFFEINE_PRESETS_MAX, type CaffeinePreset } from '@dial/shared';
import { ArrowDown, ArrowUp, Ellipsis, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { IconButton } from '@/components/IconButton/IconButton';
import { ReorderList, type RowPlace } from '@/components/ReorderList/ReorderList';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  moveCaffeinePreset,
  removeCaffeinePreset,
  restoreDefaultPresets,
  type UndoPresets,
  useCaffeinePresets,
} from '@/lib/caffeinePresets';
import { haptics } from '@/lib/haptics';
import { useUserSettings } from '@/lib/userSettings';
import { PresetSheet } from './PresetSheet';

/** One toast for the list, so that an Undo is always of the last change. */
const undoToast = (message: string, undo: UndoPresets) =>
  toast(message, {
    id: 'caffeine-presets',
    duration: 8000,
    action: {
      label: 'Undo',
      onClick: () => {
        const left = undo().map((preset) => preset.label);
        if (left.length)
          toast.error(`No room for ${left.join(', ')}: ${CAFFEINE_PRESETS_MAX} is the most.`);
      },
    },
  });

/** The quick amounts of the caffeine page: added, edited, put in order and removed. */
export function CaffeinePresets() {
  const presets = useCaffeinePresets();
  const isChanged = useUserSettings().caffeinePresets !== null;
  const [editing, setEditing] = useState<CaffeinePreset | 'new' | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const isFull = presets.length >= CAFFEINE_PRESETS_MAX;

  function remove(preset: CaffeinePreset) {
    haptics.warning();
    undoToast(`${preset.label} removed`, removeCaffeinePreset(preset.id));
  }

  return (
    <SettingsSection
      title="Presets"
      description={`Each logs its caffeine with one tap in Insights.${isFull ? ` ${CAFFEINE_PRESETS_MAX} is the most.` : ''}`}
      action={
        !isFull && (
          <IconButton
            label="Add preset"
            onClick={() => {
              haptics.toggle();
              setEditing('new');
            }}
          >
            <Plus />
          </IconButton>
        )
      }
    >
      <div ref={card} tabIndex={-1} className="outline-none">
        {presets.length > 0 ? (
          <ReorderList
            label="Presets"
            items={presets.map((preset) => ({ ...preset, name: preset.label }))}
            move={(id, before, after) =>
              moveCaffeinePreset(id, before?.id ?? null, after?.id ?? null)
            }
          >
            {({ name: _name, ...preset }, place) => (
              <>
                <p className="wrap-anywhere min-w-0 flex-1 font-medium">{preset.label}</p>
                <p className="shrink-0 text-muted-foreground text-sm tabular-nums">
                  {preset.caffeineMg} mg
                </p>
                <PresetMenu
                  preset={preset}
                  place={place}
                  onEdit={() => setEditing(preset)}
                  onRemove={() => remove(preset)}
                  // Its button is gone with the row.
                  onRemoved={() => card.current?.focus({ preventScroll: true })}
                />
              </>
            )}
          </ReorderList>
        ) : (
          <SettingsRow label="No presets" />
        )}
      </div>
      {isChanged && (
        <div className="px-1 py-1">
          <Button
            variant="ghost"
            onClick={() => {
              haptics.toggle();
              undoToast('Default presets restored', restoreDefaultPresets());
              card.current?.focus({ preventScroll: true });
            }}
          >
            <RotateCcw aria-hidden /> Restore defaults
          </Button>
        </div>
      )}
      <PresetSheet preset={editing} onClose={() => setEditing(null)} />
    </SettingsSection>
  );
}

function PresetMenu({
  preset,
  place,
  onEdit,
  onRemove,
  onRemoved,
}: {
  preset: CaffeinePreset;
  place: RowPlace;
  onEdit: () => void;
  onRemove: () => void;
  onRemoved: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <IconButton ref={button} label={`Change ${preset.label}`} className="-mr-3 shrink-0">
          <Ellipsis />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (button.current?.isConnected) return;
          event.preventDefault();
          onRemoved();
        }}
      >
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem disabled={place.first} onSelect={() => place.step(-1)}>
          <ArrowUp />
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={place.last} onSelect={() => place.step(1)}>
          <ArrowDown />
          Move down
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          <Trash2 />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
