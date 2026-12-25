import type { BrewLog } from '@dial/shared';
import { type BurrEvent, burrHistory } from '@dial/shared/engine/burrs';
import { expect, it } from 'vitest';
import { changesText, shotChanges } from './sessionText';

const shot = (day: number, values: Partial<BrewLog> = {}) =>
  ({
    brewedAt: `2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`,
    grinderId: 'niche',
    snapshotGrinderName: 'Niche',
    grindSetting: 4.3,
    doseGrams: 18,
    yieldGrams: 36,
    brewTimeSeconds: 28,
    steepTimeSeconds: null,
    waterWeightGrams: null,
    iceWeightGrams: null,
    waterTempC: 93,
    brewerId: 'machine',
    snapshotBrewerName: 'Machine',
    bagId: 'bag',
    temperatureMode: 'hot',
    dilutionWaterGrams: null,
    preInfusionSeconds: null,
    pressureNote: null,
    extractionParams: null,
    groundFrozen: false,
    slowFed: false,
    ...values,
  }) as BrewLog;

const said = (
  from: BrewLog,
  to: BrewLog,
  events: BurrEvent[] = [],
  tempUnit: 'c' | 'f' = 'c',
  scaleDirection: 'lower_is_finer' | 'higher_is_finer' = 'lower_is_finer',
) =>
  changesText(
    shotChanges(from, to, {
      grinders: [
        { id: 'niche', scaleDirection },
        { id: 'other', scaleDirection },
      ],
      burrs: (id) => burrHistory(id, events),
      tempUnit,
    }),
  );
const event = (day: number, zeroOffsetDelta: number | null): BurrEvent => ({
  grinderId: 'niche',
  eventType: zeroOffsetDelta === null ? 'swap_burrs' : 'adjust_zero',
  occurredAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`,
  zeroOffsetDelta,
});

it('says what was changed and what came of it', () => {
  expect(said(shot(1), shot(2, { grindSetting: 4.1, brewTimeSeconds: 31 }))).toBe(
    '0.2 finer, 3 s longer',
  );
  expect(said(shot(1), shot(2, { grindSetting: 4.4, yieldGrams: 41, brewTimeSeconds: 24 }))).toBe(
    '0.1 coarser, 5 g more in the cup, 4 s shorter',
  );
  expect(said(shot(1), shot(2, { doseGrams: 17.5, groundFrozen: true, slowFed: true }))).toBe(
    'From frozen, slow-fed, 0.5 g less coffee',
  );
  expect(said(shot(1), shot(2, { grindSetting: 4.5 }), [], 'c', 'higher_is_finer')).toBe(
    '0.2 finer',
  );
  expect(said(shot(1), shot(2))).toBe('No change');
});

it('never says no change when something else was', () => {
  expect(said(shot(1), shot(2, { preInfusionSeconds: 8 }))).toBe('8 s more pre-infusion');
  expect(said(shot(1), shot(2, { dilutionWaterGrams: 100, temperatureMode: 'iced' }))).toBe(
    'Iced, 100 g more dilution water',
  );
  expect(said(shot(1), shot(2, { brewerId: 'v60', snapshotBrewerName: 'V60', bagId: 'b' }))).toBe(
    'On V60, another bag',
  );
  const flow = (value: string) => ({ extractionParams: [{ name: 'Flow', value }] });
  expect(said(shot(1, flow('2 ml/s')), shot(2, flow('3 ml/s')))).toBe('Flow 3 ml/s');
  expect(said(shot(1, flow('2 ml/s')), shot(2))).toBe('No Flow');
  expect(said(shot(1, { pressureNote: '9 bar' }), shot(2, { pressureNote: '6 bar' }))).toBe(
    '6 bar',
  );
});

it('compares grinds on one zero, and not across burrs or grinders', () => {
  expect(said(shot(1), shot(3, { grindSetting: 4.8 }), [event(2, 0.5)])).toBe(
    'Same grind on the new zero',
  );
  expect(said(shot(1), shot(3, { grindSetting: 4.6 }), [event(2, 0.5)])).toBe(
    '0.2 finer on the new zero',
  );
  expect(said(shot(1), shot(3, { grindSetting: 7 }), [event(2, null)])).toBe('New burrs');
  expect(said(shot(1), shot(2, { grinderId: 'other', snapshotGrinderName: 'Comandante' }))).toBe(
    'On Comandante',
  );
});

it('takes the difference of what is shown, and leaves out what was not noted', () => {
  expect(said(shot(1, { brewTimeSeconds: 28.4 }), shot(2, { brewTimeSeconds: 31.6 }))).toBe(
    '4 s longer',
  );
  expect(said(shot(1, { brewTimeSeconds: 28.1 }), shot(2, { brewTimeSeconds: 28.4 }))).toBe(
    'No change',
  );
  expect(said(shot(1), shot(2, { brewTimeSeconds: null, yieldGrams: null }))).toBe(
    'The same, as far as noted',
  );
  expect(said(shot(1), shot(2, { waterTempC: 94 }), [], 'f')).toBe('2° hotter');
});
