import { useEffect, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { Button } from '@/components/ui/button';
import { setTaste } from '@/lib/brewAdvice';
import { hasJustLeft } from '@/lib/brewPage';
import { useBrew } from '@/lib/brews';
import { useGrinders } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { closeTaste, tasteQuestion } from '@/lib/tasteQuestion';
import { useMode } from '@/lib/userSettings';
import { NextShot } from './NextShot';
import { TasteQuestion } from './TasteQuestion';

/**
 * Asks how the brew that was just saved tasted, over the page the logger led back to. The shell
 * renders it once. One tap answers it, and in Streamlined the grind for the next shot can be set then.
 */
export function TasteSheet() {
  const asked = tasteQuestion.use();
  // The last one stays drawn while the sheet slides away.
  const [held, setHeld] = useState(asked);
  if (asked && asked.id !== held?.id) setHeld(asked);
  return held && <Asked key={held.id} id={held.id} open={asked?.id === held.id} />;
}

function Asked({ id, open }: { id: string; open: boolean }) {
  // It has to be there before it opens, to slide in.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { brew, isLoading } = useBrew(id);
  const { grinders } = useGrinders();
  const streamlined = useMode() === 'streamlined';
  const isGone = open && !isLoading && brew?.deletedAt !== null;
  useEffect(() => {
    // Undone, here or on another device.
    if (isGone) closeTaste(id);
  }, [isGone, id]);
  if (!brew) return null;

  const grinder = grinders.find((each) => each.id === brew.grinderId);
  const close = () => {
    // A second touch on Save lands on what has just opened over it.
    if (!hasJustLeft()) closeTaste(id);
  };
  return (
    <BottomSheet
      open={open && ready}
      onOpenChange={(next) => !next && close()}
      title="How did it taste?"
      footer={
        <Button
          variant={brew.tasteBucket ? 'default' : 'secondary'}
          className="h-14 w-full rounded-2xl text-base"
          onClick={() => {
            haptics.selection();
            close();
          }}
        >
          {brew.tasteBucket ? 'Done' : 'Skip'}
        </Button>
      }
    >
      <TasteQuestion
        value={brew.tasteBucket}
        onAnswer={(taste) => {
          if (hasJustLeft()) return;
          setTaste(id, taste);
          // DIA-23: in Guided the advice after an espresso takes the question's place here.
          if (!streamlined || !grinder) closeTaste(id);
        }}
      />
      {streamlined && grinder && brew.tasteBucket && <NextShot brew={brew} grinder={grinder} />}
    </BottomSheet>
  );
}
