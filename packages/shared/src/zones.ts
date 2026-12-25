const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * How far a zone's clocks are from UTC at an instant, as people read it (`GMT+5:45`, `GMT`), or
 * an empty string for a zone this runtime does not know. It changes with daylight saving.
 */
export function timeZoneOffset(timeZone: string, at: Date | number): string {
  try {
    let format = offsetFormats.get(timeZone);
    if (!format) {
      format = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' });
      offsetFormats.set(timeZone, format);
    }
    const offset = format.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value;
    // Runtimes differ on how they name no offset at all.
    return offset === 'GMT+0' ? 'GMT' : (offset ?? '');
  } catch {
    return '';
  }
}
