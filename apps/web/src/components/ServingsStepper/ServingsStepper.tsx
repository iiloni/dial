import { Stepper } from '@/components/Stepper/Stepper';
import { nextServings, SERVINGS_MAX } from '@/lib/servings';

/**
 * How much of a brew somebody drank, or how many of a drink (docs/spec.md, "Brew logger"): in
 * quarters up to one, and whole ones from there. A brew can be 0, one made for somebody else.
 */
export function ServingsStepper({
  value,
  onChange,
  min = 0,
  large,
}: {
  value: number;
  onChange: (servings: number) => void;
  min?: number;
  large?: boolean;
}) {
  return (
    <Stepper
      label="Servings"
      value={value}
      onChange={onChange}
      step={0.25}
      next={nextServings}
      min={min}
      max={SERVINGS_MAX}
      digits={2}
      trim
      large={large}
    />
  );
}
