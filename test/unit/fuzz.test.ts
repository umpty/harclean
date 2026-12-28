import { expect, test } from 'vitest';
import { HarError } from '../../src/json.ts';
import { forms, plain, run } from './har.ts';

const marker = 'FZmark3Kd8pL2v';
const odd = [
  '',
  ' ',
  '__proto__',
  'constructor',
  '\u0000',
  '\ud800',
  '\u202e',
  'a'.repeat(5000),
  '%',
  '%zz',
  '..',
  '//',
  '\\',
  '"',
  '{',
  `${marker}`,
  `x${marker}y`,
  'http://',
  'https://a:b@c:99999/d?e#f',
  '[::1',
  '1e999',
  '-0',
  'Bearer',
  'a=b=c',
  ';;;',
  '&&&',
  '=&=',
];

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function mutate(value: unknown, random: () => number): unknown {
  if (typeof value === 'string') {
    return random() < 0.25 ? (odd[Math.floor(random() * odd.length)] ?? '') : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => mutate(item, random));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        random() < 0.05 ? (odd[Math.floor(random() * odd.length)] ?? 'x') : key,
        mutate(inner, random),
      ]),
    );
  }
  return random() < 0.1 ? (odd[Math.floor(random() * odd.length)] ?? null) : value;
}

test('whatever the file holds, it is refused or it comes out checked and without the marker', async () => {
  const random = seeded(7);
  let accepted = 0;
  for (let round = 0; round < 400; round += 1) {
    const text = JSON.stringify(mutate(plain(), random));
    const cut = random() < 0.1 ? text.slice(0, Math.floor(random() * text.length)) : text;
    try {
      const { text: out, summary } = await run(cut, { chunk: 1 + Math.floor(random() * 500) });
      accepted += 1;
      expect(summary.failures).toBe(0);
      JSON.parse(out);
      for (const form of forms(marker)) {
        expect(out.includes(form)).toBe(false);
      }
    } catch (error) {
      expect(error).toBeInstanceOf(HarError);
    }
  }
  expect(accepted).toBeGreaterThan(200);
});
