import { expect, test } from 'vitest';
import { type Change, forms, parsed, plain, planted, run, slots } from './har.ts';

const marker = 'HCmark7Zq9xT4w';
const changes: readonly Change[] = ['replace', 'prefix', 'suffix', 'inside'];

test('the plain session is cleaned and read again without a fault', async () => {
  const { text, summary } = await run(JSON.stringify(plain()));
  expect(summary.failures).toBe(0);
  expect(summary.entries).toBe(2);
  expect(parsed(text).log.entries).toHaveLength(2);
});

test('no marker survives in any place of the file, in any form', async () => {
  const places = slots();
  expect(places.length).toBeGreaterThan(80);
  const found: string[] = [];
  for (let index = 0; index < places.length; index += 1) {
    for (const change of changes) {
      const { text } = await run(JSON.stringify(planted(index, marker, change)));
      for (const form of forms(marker)) {
        if (text.includes(form)) {
          found.push(`${places[index]} ${change} ${form}`);
        }
      }
    }
  }
  expect(found).toEqual([]);
});
