import { roundTo } from '@dial/shared/engine/rounding';

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

/** "188 mg", in whole ones. */
export const mgText = (mg: number) => `${whole.format(roundTo(mg, 0))} mg`;
