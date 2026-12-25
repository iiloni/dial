import { describe, expect, it } from 'vitest';
import { timeZoneOffset } from './zones';

describe('the offset of a zone', () => {
  it('reads as people write it, with daylight saving', () => {
    expect(timeZoneOffset('Asia/Kathmandu', new Date('2026-01-15T12:00:00Z'))).toBe('GMT+5:45');
    expect(timeZoneOffset('America/New_York', new Date('2026-01-15T12:00:00Z'))).toBe('GMT-5');
    expect(timeZoneOffset('America/New_York', new Date('2026-07-15T12:00:00Z'))).toBe('GMT-4');
    expect(timeZoneOffset('UTC', 0)).toBe('GMT');
  });

  it('is empty for a zone this runtime does not know', () => {
    expect(timeZoneOffset('Mars/Olympus', 0)).toBe('');
  });
});
