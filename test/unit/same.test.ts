import { expect, test } from 'vitest';
import { parsed, run, session } from './har.ts';

function isomorphic(seed: number): unknown {
  const table = new Map<string, string>();
  let state = seed;
  const random = (): number => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 1013904223;
    return (state >>> 0) / 2 ** 32;
  };
  return session((original) => {
    const known = table.get(original);
    if (known !== undefined) {
      return known;
    }
    let value = 'k';
    while (value.length < original.length) {
      value += Math.floor(random() * 36 ** 6)
        .toString(36)
        .padStart(6, 'q');
    }
    const result = value.slice(0, original.length);
    table.set(original, result);
    return result;
  });
}

test('two files with other secrets and the same shape give the same bytes', async () => {
  const a = await run(JSON.stringify(isomorphic(1)));
  const b = await run(JSON.stringify(isomorphic(99)));
  expect(a.text).toBe(b.text);
  expect(a.text.length).toBeGreaterThan(500);
});

test('equal values share a label, others do not, and labels count in order of appearance', async () => {
  const input = {
    log: {
      entries: ['one', 'two', 'one'].map((value) => ({
        request: {
          method: 'GET',
          url: `http://example.com/item?${'q'}=${value}zzz`,
          headers: [{ name: 'Authorization', value: `Basic ${value}` }],
        },
        response: { status: 200, headers: [], content: { size: 0, mimeType: 'text/html' } },
      })),
    },
  };
  const { text, summary } = await run(JSON.stringify(input));
  const urls: string[] = parsed(text).log.entries.map(
    (entry: { request: { url: string } }) => entry.request.url,
  );
  expect(urls[0]).toBe(urls[2]);
  expect(urls[0]).not.toBe(urls[1]);
  expect(urls[0]).toContain('{v1}');
  expect(summary.commonest).toEqual({ label: 1, requests: 3 });
});
