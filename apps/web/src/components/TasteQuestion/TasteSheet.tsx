import { needsAnswer, withValue } from '@dial/shared/engine/guided';
import { type ReactNode, useEffect, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { EachOpening } from '@/components/EachOpening/EachOpening';
import { ButtonRow } from '@/components/FormParts/FormParts';
import { Button } from '@/components/ui/button';
import { answerAdvice, setTaste } from '@/lib/brewAdvice';
import { hasJustLeft } from '@/lib/brewPage';
import { useBrew } from '@/lib/brews';
import { useGrinders } from '@/lib/grinders';
import { adviceText, hasNextShot } from '@/lib/guidedPlan';
import { haptics } from '@/lib/haptics';
import { brewLogs } from '@/lib/synced/brewLogs';
import { closeTaste, tasteQuestion } from '@/lib/tasteQuestion';
import { useOnce } from '@/lib/useOnce';
import { useMode } from '@/lib/userSettings';
import { useTouchGuard } from '@/lib/useTouchGuard';
import { cn } from '@/lib/utils';
import { Advice } from './Advice';
import { NextShot } from './NextShot';
import { TasteQuestion } from './TasteQuestion';

/**
 * Asks how the brew that was just saved tasted, over the page the logger led back to. The shell
 * renders it once. One tap answers it. Then Guided gives its advice in the question's place, after an
 * espresso, and in Streamlined the grind for the next shot can be set.
 */
export function TasteSheet() {
  return (
    <EachOpening sheet={tasteQuestion.use()}>
      {({ id }, open) => <Asked id={id} open={open} />}
    </EachOpening>
  );
}

function Asked({ id, open }: { id: string; open: boolean }) {
  const { brew, isLoading } = useBrew(id);
  const { grinders } = useGrinders();
  const streamlined = useMode() === 'streamlined';
  const [isRetasting, setIsRetasting] = useState(false);
  /** What the user moved the advice to, until they take it. */
  const [moved, setMoved] = useState<number | null>(null);
  // The advice stands where the taste was tapped.
  const { isGuarded, guard } = useTouchGuard();
  const once = useOnce(() => closeTaste(id));
  const isGone = open && !isLoading && brew?.deletedAt !== null;
  useEffect(() => {
    // Undone, here or on another device.
    if (isGone) closeTaste(id);
  }, [isGone, id]);
  if (!brew) return null;

  const grinder = grinders.find((each) => each.id === brew.grinderId) ?? null;
  // A second touch on Save lands on what has just opened over it.
  const close = () => {
    if (!hasJustLeft()) closeTaste(id);
  };
  const { tasteBucket, guidedRecommendation: given } = brew;
  // Once a shot has followed it, the advice is history.
  const advice =
    !streamlined && given && !isRetasting && !hasNextShot(id, brewLogs.values()) ? given : null;

  let title = 'How did it taste?';
  let content: ReactNode;
  let footer: ReactNode;
  if (advice) {
    const value = moved ?? advice.value;
    const shown = value === null ? advice : withValue(advice, value, grinder);
    const { headline, why } = adviceText(shown, grinder);
    const answer = (taken: { value: number | null } | null) => {
      if (hasJustLeft()) return;
      if (taken) haptics.success();
      else haptics.toggle();
      once(() => answerAdvice(id, taken));
    };
    title = headline;
    content = (
      <Advice
        brew={brew}
        recommendation={advice}
        why={why}
        grinder={grinder}
        value={value}
        onChange={(next) => !hasJustLeft() && setMoved(next)}
        onRetaste={() => {
          if (hasJustLeft()) return;
          haptics.toggle();
          setIsRetasting(true);
        }}
      />
    );
    footer = needsAnswer(advice) ? (
      <>
        <FooterButton variant="secondary" onPress={() => answer(null)}>
          Not now
        </FooterButton>
        <FooterButton onPress={() => answer({ value })}>Apply to next shot</FooterButton>
      </>
    ) : (
      <FooterButton onPress={close}>Done</FooterButton>
    );
  } else {
    content = (
      <>
        <TasteQuestion
          value={tasteBucket}
          onAnswer={(taste) => {
            if (hasJustLeft()) return;
            setTaste(id, taste);
            const after = brewLogs.get(id);
            if (
              streamlined
                ? !grinder
                : !after?.guidedRecommendation || hasNextShot(id, brewLogs.values())
            )
              closeTaste(id);
            else if (!streamlined) {
              setMoved(null);
              setIsRetasting(false);
              guard();
            }
          }}
        />
        {streamlined && grinder && tasteBucket && <NextShot brew={brew} grinder={grinder} />}
      </>
    );
    footer = (
      <FooterButton variant={tasteBucket ? 'default' : 'secondary'} onPress={close}>
        {tasteBucket ? 'Done' : 'Skip'}
      </FooterButton>
    );
  }
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={title}
      footer={
        <ButtonRow className={cn('*:flex-auto', isGuarded && 'pointer-events-none')}>
          {footer}
        </ButtonRow>
      }
    >
      <div className={cn(isGuarded && 'pointer-events-none')}>{content}</div>
    </BottomSheet>
  );
}

function FooterButton({
  variant = 'default',
  onPress,
  children,
}: {
  variant?: 'default' | 'secondary';
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant={variant} className="rounded-xl px-4" onClick={onPress}>
      {children}
    </Button>
  );
}
