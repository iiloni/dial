import { caffeineCurve } from '@dial/shared/engine/caffeine';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CLOCK_KEY } from '@/lib/clock';
import { removePreference, writePreference } from '@/lib/storage';
import { CaffeineCurve } from './CaffeineCurve';

const ZONE = 'America/New_York';
const at = (time: string) => `2026-12-16T${time}:00.000-05:00`;
const drinks = [
  { consumedAt: at('08:00'), caffeineMg: 188, servings: 1, deletedAt: null },
  { consumedAt: at('13:00'), caffeineMg: 202, servings: 0.5, deletedAt: null },
];

function show(now = at('15:00'), entries = drinks) {
  const curve = caffeineCurve({ entries, now, zone: ZONE, bedtime: '22:30', halfLifeHours: 5 });
  const { container } = render(
    <CaffeineCurve curve={curve} cutoffMg={50} isOver zone={ZONE} today="2026-12-16" />,
  );
  const part = (name: string) => container.querySelector(`[data-part=${name}]`) as SVGElement;
  const number = (name: string, attribute: string) => Number(part(name).getAttribute(attribute));
  return { container, part, number };
}
const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

afterEach(() => removePreference(CLOCK_KEY));

it('follows the time format in its axis, its name, its table and what it reads', () => {
  writePreference(CLOCK_KEY, '12');
  const { container } = show();
  const slider = screen.getByRole('slider', { name: 'Active caffeine by time' });
  const words = () => ({
    axis: [...container.querySelectorAll('svg text')].map(({ textContent }) => plain(textContent)),
    name: plain(container.querySelector('svg title')?.textContent ?? ''),
    table: plain(screen.getByRole('table').textContent),
    read: plain(slider.getAttribute('aria-valuetext')),
  });
  fireEvent.keyDown(slider, { key: 'ArrowRight' });
  expect(words().axis).toEqual(expect.arrayContaining(['12 AM', '6 PM']));
  expect(words().name).toContain('10:30 PM');
  expect(words().table).toContain('Now, 3:00 PM');
  expect(words().read).toBe('143 mg, 3:15 PM');
  // While the chart is open, such as in another tab.
  act(() => writePreference(CLOCK_KEY, '24'));
  expect(words().axis).toEqual(expect.arrayContaining(['00:00', '18:00']));
  expect(words().name).toContain('at bedtime, 22:30');
  expect(words().table).toContain('Now, 15:00');
  expect(words().read).toBe('143 mg, 15:15');
  expect(Object.values(words()).join(' ')).not.toMatch(/\d [AP]M/);
});

it('is an image named with what it shows', () => {
  show();
  expect(plain(screen.getByRole('img').querySelector('title')?.textContent ?? '')).toBe(
    'Active caffeine today: 148 mg now, 52 mg at bedtime, 10:30 PM',
  );
});

it('is dashed from now on, and marks now, bedtime and the cutoff', () => {
  const { container, part, number } = show();
  const ahead = part('ahead').getAttribute('d') ?? '';
  expect(part('ahead')).toHaveAttribute('stroke-dasharray');
  // The part ahead starts where the line for now stands.
  expect(Number(/^M([\d.]+)/.exec(ahead)?.[1])).toBeCloseTo(number('now', 'x1'), 0);
  expect(number('now', 'x1')).toBeLessThan(number('bedtime', 'x1'));
  expect(number('cutoff', 'y1')).toBe(number('cutoff', 'y2'));
  const words = [...container.querySelectorAll('svg text')].map(({ textContent }) => textContent);
  expect(words).toEqual(expect.arrayContaining(['Now', 'Bedtime', 'Cutoff 50 mg']));
});

it('keeps the labels of now and bedtime apart late in the evening', () => {
  const { container, number } = show(at('22:15'));
  const [now, bedtime] = ['Now', 'Bedtime'].map((word) =>
    [...container.querySelectorAll('svg text')].find(({ textContent }) => textContent === word),
  );
  expect(now?.getAttribute('y')).not.toBe(bedtime?.getAttribute('y'));
  expect(Number(now?.getAttribute('x'))).toBeLessThan(number('bedtime', 'x1'));
});

it('keeps the name of the cutoff clear of the line going up at a drink', () => {
  const early = [{ consumedAt: at('06:30'), caffeineMg: 188, servings: 1, deletedAt: null }];
  const { container, part } = show(at('15:00'), early);
  const points = [...(part('past').getAttribute('d') ?? '').matchAll(/[ML]([\d.]+) ([\d.]+)/g)];
  const xs = points.map(([, x]) => Number(x));
  // Two points at one place: before the drink and after it.
  const rise = xs.find((x, index) => index > 0 && x === xs[index - 1]) ?? Number.NaN;
  const label = [...container.querySelectorAll('svg text')].find(({ textContent }) =>
    textContent?.startsWith('Cutoff'),
  );
  const from = Number(label?.getAttribute('x'));
  const width = 12 * 16 * 0.6875 * 0.58;
  expect(rise).toBeGreaterThan(50);
  expect(rise < from || rise > from + width).toBe(true);
});

it('is read with the arrow keys, from now on', () => {
  const { container } = show();
  const slider = screen.getByRole('slider', { name: 'Active caffeine by time' });
  const press = (key: string) => {
    fireEvent.keyDown(slider, { key });
    return plain(slider.getAttribute('aria-valuetext'));
  };
  expect(press('ArrowRight')).toBe('143 mg, 3:15 PM');
  expect(press('ArrowLeft')).toBe('148 mg, 3:00 PM');
  expect(press('PageDown')).toMatch(/2:00 PM$/);
  expect(press('Home')).toBe('0 mg, 12:00 AM');
  expect(press('ArrowLeft')).toBe('0 mg, 12:00 AM');
  expect(press('End')).toBe('40 mg, 12:30 AM tomorrow');
  const readout = container.querySelector('[data-part=readout]');
  expect(plain(readout?.textContent ?? '')).toBe('40 mg 12:30 AM tomorrow');
  expect(press('Escape')).toBe('Use the arrow keys to read each time');
  expect(readout?.textContent).toBe('');
});

it('reads any time under the mouse, and a tap, but not a finger that scrolls', () => {
  const { container } = show();
  const readout = container.querySelector('[data-part=readout]') as HTMLElement;
  // Unmeasured, the chart is 320 px wide and starts at the left edge of the page.
  fireEvent.pointerMove(readout, { clientX: 0, pointerType: 'mouse' });
  expect(plain(readout.textContent)).toBe('0 mg 12:00 AM');
  fireEvent.pointerMove(readout, { clientX: 319, pointerType: 'mouse' });
  expect(plain(readout.textContent)).toBe('40 mg 12:30 AM tomorrow');
  fireEvent.pointerLeave(readout, { pointerType: 'mouse' });
  expect(readout.textContent).toBe('');
  fireEvent.pointerMove(readout, { clientX: 100, pointerType: 'touch' });
  expect(readout.textContent).toBe('');
  fireEvent.click(readout, { clientX: 0 });
  expect(readout.textContent).not.toBe('');
  fireEvent.pointerDown(document.body);
  expect(readout.textContent).toBe('');
});
