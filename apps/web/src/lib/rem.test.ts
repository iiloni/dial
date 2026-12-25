import { afterEach, describe, expect, it } from 'vitest';
import { remInPixels, textZoom } from './rem';

const { style } = document.documentElement;
afterEach(() => {
  style.fontSize = '';
  style.removeProperty('--rem');
});

describe('one rem, and how much larger text is drawn', () => {
  it('follows a browser’s own font size, which enlarges everything', () => {
    style.fontSize = '20px';
    style.setProperty('--rem', '20px');
    expect(remInPixels(2)).toBe(40);
    expect(textZoom()).toBe(1);
  });

  it('tells Android’s text zoom apart, which enlarges text alone', () => {
    style.fontSize = '20.8px';
    style.setProperty('--rem', '16px');
    expect(remInPixels(2)).toBe(32);
    expect(textZoom()).toBe(1.3);
  });

  it('does without the styles until they are there', () => {
    style.fontSize = '20px';
    expect(remInPixels(1)).toBe(20);
    expect(textZoom()).toBe(1);
  });
});
