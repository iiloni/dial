import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAFFEINE_PRESETS,
  DEFAULT_USER_SETTINGS,
  updateUserSettingsSchema,
  userSettingsSchema,
} from './userSettings';

const preset = (changes: Record<string, unknown> = {}) => ({
  id: 'latte',
  label: 'Latte',
  caffeineMg: 126,
  ...changes,
});

describe('user settings', () => {
  it('take any one field, or several', () => {
    expect(updateUserSettingsSchema.parse({ sound: false })).toEqual({ sound: false });
    const several = {
      mode: 'guided',
      tempUnit: 'f',
      currency: 'EUR',
      caffeineDailyLimitMg: 0,
      caffeineHalfLifeHours: 24,
      bedtime: '00:00',
      bedtimeCutoffMg: 1000,
      caffeinePresets: [],
    };
    expect(updateUserSettingsSchema.parse(several)).toEqual(several);
    expect(updateUserSettingsSchema.parse({ caffeinePresets: null })).toEqual({
      caffeinePresets: null,
    });
  });

  it('round the half-life to one decimal and trim the labels', () => {
    expect(updateUserSettingsSchema.parse({ caffeineHalfLifeHours: 5.25 })).toEqual({
      caffeineHalfLifeHours: 5.3,
    });
    expect(
      updateUserSettingsSchema.parse({
        caffeinePresets: [preset({ label: ' Flat\u0000 white ' })],
      }),
    ).toEqual({ caffeinePresets: [preset({ label: 'Flat white' })] });
  });

  it.each([
    {},
    { mode: null },
    { mode: 'expert' },
    { tempUnit: 'k' },
    { currency: 'usd' },
    { currency: 'EURO' },
    { caffeineDailyLimitMg: -1 },
    { caffeineDailyLimitMg: 2001 },
    { caffeineDailyLimitMg: 0.5 },
    { caffeineDailyLimitMg: '400' },
    { caffeineHalfLifeHours: 0.9 },
    { caffeineHalfLifeHours: 24.1 },
    { bedtime: '24:00' },
    { bedtime: '9:30' },
    { bedtimeCutoffMg: 1001 },
    { caffeinePresets: [preset(), preset({ label: 'Again' })] },
    { caffeinePresets: [preset({ label: ' ' })] },
    { caffeinePresets: [preset({ id: 'x'.repeat(41) })] },
    { caffeinePresets: [preset({ label: 'x'.repeat(61) })] },
    { caffeinePresets: [preset({ caffeineMg: 2001 })] },
    { caffeinePresets: [preset({ color: 'red' })] },
    { caffeinePresets: Array.from({ length: 13 }, (_, i) => preset({ id: `p${i}` })) },
    { sound: null },
    { userId: 'someone-else' },
    { barId: '0190b4f4-7a3e-7cc0-8a59-1b2c3d4e5f60' },
    { theme: 'dark' },
  ])('refuse %j', (changes) => {
    expect(updateUserSettingsSchema.safeParse(changes).success).toBe(false);
  });

  it('offer presets that can be saved as they are', () => {
    const changes = { caffeinePresets: [...DEFAULT_CAFFEINE_PRESETS] };
    expect(updateUserSettingsSchema.parse(changes)).toEqual(changes);
  });

  it('read a synced row', () => {
    const row = {
      userId: 'ada',
      ...DEFAULT_USER_SETTINGS,
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-01T09:00:00.000Z',
    };
    expect(userSettingsSchema.parse(row)).toEqual(row);
  });
});
