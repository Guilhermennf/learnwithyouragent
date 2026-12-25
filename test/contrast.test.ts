// Every text colour can be read on every background it is used on, in light and in dark: at least 4.5 to 1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/web/styles/base.css', import.meta.url), 'utf8'), stage = readFileSync(new URL('../src/web/styles/stage.css', import.meta.url), 'utf8');
type Theme = 'light' | 'dark';
/** The colours written as --name: #hex or --name: light-dark(#hex, #hex) in the first block that starts with this selector. */
const tokens = (text: string, selector: string, theme: Theme) => {
  const from = text.indexOf(`${selector} {`), block = text.slice(from, text.indexOf('}', from)), out: Record<string, string> = {};
  for (const [, name, light, dark, one] of block.matchAll(/--([\w-]+):\s*(?:light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)|(#[0-9a-f]{6}))/g)) out[name] = one ?? (theme === 'light' ? light : dark);
  return out;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const PAIRS: [text: string, on: string[]][] = [
  ['ink', ['bg', 'surface', 'fill', 'model-soft', 'voice-soft', 'warn-soft', 'thumb']],
  ['muted', ['bg', 'surface', 'fill', 'model-soft', 'voice-soft']],
  ['model', ['bg', 'surface', 'fill', 'model-soft']],
  ['voice', ['bg', 'surface', 'voice-soft']],
  ['good', ['bg', 'surface']],
  ['bg', ['ink']],
];

for (const theme of ['light', 'dark'] as const) for (const place of ['page', 'sheet'] as const) test(`text can be read: ${theme}, ${place}`, () => {
  const c = { ...tokens(css, ':root', theme), ...(place === 'sheet' ? tokens(css, '.sheet', theme) : {}) }, bad: string[] = [];
  for (const [text, places] of PAIRS) for (const on of places) {
    assert.ok(c[text] && c[on], `the colours --${text} and --${on} exist`);
    const ratio = contrast(c[text], c[on]);
    if (ratio < 4.5) bad.push(`--${text} on --${on}: ${ratio.toFixed(2)}`);
  }
  for (const on of ['model-fill', 'voice-fill']) if (contrast('#ffffff', c[on]) < 4.5) bad.push(`white on --${on}: ${contrast('#ffffff', c[on]).toFixed(2)}`);
  assert.deepEqual(bad, []);
});

test('text can be read in a lesson', () => {
  const c = tokens(stage, '.stage, .room', 'light');
  for (const [text, on] of [['#1c1c1e', c.paper], ['#ffffff', c.night], ['#ffffff', c.coach], ['#ffffff', c.you], [c.coach, c.paper]]) assert.ok(contrast(text, on) >= 4.5, `${text} on ${on}: ${contrast(text, on).toFixed(2)}`);
});
