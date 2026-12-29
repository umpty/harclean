import { describe, expect, test } from 'vitest';
import { looksSecret } from '../../src/secret.ts';
import { roundUp } from '../../src/sizes.ts';
import { first, type OutEntry, parsed, run } from './har.ts';

function entries(...list: object[]): string {
  return JSON.stringify({ log: { entries: list } });
}

function entry(extra: object = {}, response: object = {}, request: object = {}): object {
  return {
    startedDateTime: '2026-12-01T10:00:00.000Z',
    request: { method: 'GET', url: 'https://example.com/', headers: [], ...request },
    response: {
      status: 200,
      headers: [],
      content: { size: 1, mimeType: 'text/html' },
      ...response,
    },
    ...extra,
  };
}

describe('sizes are rounded', () => {
  test('to powers of two, at least 8, and 0 and unknown stay', () => {
    expect([0, -1, 1, 8, 9, 45, 1000, 1024, 1025].map(roundUp)).toEqual([
      0, -1, 8, 8, 16, 64, 1024, 1024, 2048,
    ]);
    expect([roundUp(roundUp(45)), roundUp(roundUp(1025))]).toEqual([64, 2048]);
  });

  test('in every field that holds a size, also the header of the length', async () => {
    const { text } = await run(
      entries(
        entry(
          {},
          {
            headersSize: 201,
            bodySize: 14,
            _transferSize: 333,
            headers: [{ name: 'Content-Length', value: '15' }],
            content: { size: 45, mimeType: 'application/json', compression: 100 },
          },
          { headersSize: 301, bodySize: 45 },
        ),
      ),
    );
    const out = first(text);
    expect(out.request).toMatchObject({ headersSize: 512, bodySize: 64 });
    expect(out.response).toMatchObject({ headersSize: 256, bodySize: 16, _transferSize: 512 });
    expect(out.response.content).toMatchObject({ size: 64, compression: 128 });
    expect(out.response.headers).toEqual([{ name: 'content-length', value: '16' }]);
  });

  test('the page says so', async () => {
    const { summary } = await run(entries(entry()));
    expect(summary.failures).toBe(0);
  });
});

describe('dates', () => {
  test('a first date that cannot be read gives no real date to the others', async () => {
    const { text } = await run(
      entries(
        entry({ startedDateTime: 'not a date' }),
        entry({ startedDateTime: '2026-12-01T10:00:00Z' }),
        entry({ startedDateTime: '2026-12-01T10:00:02Z' }),
      ),
    );
    const dates = parsed(text).log.entries.map((item) => item.startedDateTime);
    expect(dates).toEqual([
      '2000-01-01T00:00:00.000Z',
      '2000-01-01T00:00:00.000Z',
      '2000-01-01T00:00:02.000Z',
    ]);
    expect(text).not.toContain('2026');
  });

  test('a missing date and a date far outside the range are no fault', async () => {
    const { text } = await run(
      entries(
        entry({ startedDateTime: undefined }),
        entry({ startedDateTime: '2026-12-01T10:00:00Z' }),
        entry({ startedDateTime: '+275760-09-13T00:00:00.000Z' }),
      ),
    );
    expect(text).not.toContain('2026');
    expect(parsed(text).log.entries).toHaveLength(3);
  });

  test('real times, when chosen, never throw on a bad date either', async () => {
    const { text } = await run(entries(entry({ startedDateTime: 'x' })), {
      choices: { keepHeaders: [], keepQuery: [], realTimes: true },
    });
    expect(first(text).startedDateTime).toBe('2000-01-01T00:00:00.000Z');
  });
});

describe('requests that failed or were blocked', () => {
  const failed = async (response: object): Promise<OutEntry['response']> => {
    const { text } = await run(entries(entry({}, response)));
    return first(text).response;
  };

  test('keep a known error text', async () => {
    expect(await failed({ status: 0, _error: 'net::ERR_BLOCKED_BY_CSP' })).toMatchObject({
      status: 0,
      _error: 'net::ERR_BLOCKED_BY_CSP',
    });
    expect(await failed({ status: 0, _error: 'net::ERR_UNSAFE_PORT' })).toMatchObject({
      _error: 'net::ERR_UNSAFE_PORT',
    });
  });

  test('write a general text for any other, and for a request without an answer', async () => {
    expect(await failed({ status: 0, _error: 'net::ERR_jan@example.com' })).toMatchObject({
      _error: 'net::ERR_FAILED',
    });
    expect(await failed({ status: 0, _error: 'something else' })).toMatchObject({
      _error: 'net::ERR_FAILED',
    });
    expect(await failed({ status: 0, _error: 'something else' })).toMatchObject({
      statusText: 'net::ERR_FAILED',
    });
  });

  test('add nothing to a request that was answered', async () => {
    expect(await failed({ status: 200 })).not.toHaveProperty('_error');
  });

  test('the second reading refuses a text that is not on the list', async () => {
    const input = entries(entry({}, { status: 0, _error: 'net::ERR_FAILED' }));
    const { clean } = await import('../../src/run.ts');
    await expect(
      clean(new Blob([input]).stream(), {
        tamper: (text) => text.replace('net::ERR_FAILED', 'net::ERR_jan'),
      }),
    ).rejects.toThrow('own check');
  });
});

describe('an address that is too long', () => {
  test('is hidden and does not stop the file', async () => {
    const big = 'a'.repeat(17 * 1024 * 1024);
    const input = `{"log":{"entries":[{"request":{"method":"GET","url":"data:${big}","headers":[]},"response":{"status":200,"headers":[],"content":{"size":1,"mimeType":"text/html"}}}]}}`;
    const { text, summary } = await run(input);
    expect(summary.entries).toBe(1);
    expect(first(text).request.url).toMatch(/^data:\{v\d+\}$/);
  });
});

describe('a file that is cut off', () => {
  test('is called cut off', async () => {
    await expect(run('{"log":{"entries":[{"request":')).rejects.toThrow('cut off');
  });
});

describe('what would be kept is offered first', () => {
  const input = entries(
    entry(
      {},
      { headers: [{ name: 'X-Token', value: 'abc123def456ghi789jkl' }] },
      {
        url: 'https://example.com/a?next=https%3A%2F%2Fexample.com%2Fcb%3Ftoken%3Dxyz',
        headers: [
          { name: 'Authorization', value: 'Bearer abc.def' },
          { name: 'X-Token', value: 'one' },
        ],
      },
    ),
    entry(
      {},
      {},
      {
        headers: [
          { name: 'Authorization', value: 'Bearer abc.def' },
          { name: 'authorization', value: 'Basic zzz' },
        ],
      },
    ),
  );

  test('every distinct value of a header with where it stands and in how many requests', async () => {
    const { summary } = await run(input, { collect: { kind: 'header', name: 'authorization' } });
    expect(summary.collected).toEqual([
      { value: 'Bearer abc.def', where: 'request header', requests: 2, length: 14, whole: true },
      { value: 'Basic zzz', where: 'request header', requests: 1, length: 9, whole: true },
    ]);
  });

  test('the same name in a request and in an answer is two places', async () => {
    const { summary } = await run(input, { collect: { kind: 'header', name: 'x-token' } });
    expect(summary.collected.map(({ value, where }) => `${where}: ${value}`).sort()).toEqual([
      'request header: one',
      'response header: abc123def456ghi789jkl',
    ]);
  });

  test('a value of a query, also one that holds an address', async () => {
    const { summary } = await run(input, { collect: { kind: 'query', name: 'next' } });
    expect(summary.collected).toEqual([
      {
        value: 'https://example.com/cb?token=xyz',
        where: 'request address',
        requests: 1,
        length: 32,
        whole: true,
      },
    ]);
  });

  test('nothing is collected unless it is asked', async () => {
    expect((await run(input)).summary.collected).toEqual([]);
  });

  test('a header with an underscore can be kept', async () => {
    const { text } = await run(
      entries(entry({}, {}, { headers: [{ name: 'X_Api_Key', value: 'kept' }] })),
      {
        choices: {
          keepHeaders: [{ name: 'x_api_key', values: ['kept'] }],
          keepQuery: [],
          realTimes: false,
        },
      },
    );
    expect(first(text).request.headers).toEqual([{ name: 'x_api_key', value: 'kept' }]);
  });
});

describe('what looks like a secret', () => {
  test.each([
    ['authorization', 'Bearer abc.def', true],
    ['x-trace', 'eyJhbGciOi.eyJzdWIiOi.sig', true],
    ['x-trace', 'jan@example.com', true],
    ['x-trace', 'a1b2c3d4e5f6g7h8i9j0k1', true],
    ['token', 'ab12cd', true],
    ['x-trace', 'abc-123', false],
    ['accept', 'text', false],
    ['next', '', false],
  ] as const)('%s %s', (name, value, expected) => {
    expect(looksSecret(name, value)).toBe(expected);
  });
});

describe('the reason of a request without an answer', () => {
  const answer = async (response: object): Promise<OutEntry['response']> => {
    const { text } = await run(entries(entry({}, response)));
    return first(text).response;
  };

  test('is also the status text, from the same list', async () => {
    expect(await answer({ status: 0, _error: 'net::ERR_UNSAFE_PORT' })).toMatchObject({
      statusText: 'net::ERR_UNSAFE_PORT',
      _error: 'net::ERR_UNSAFE_PORT',
    });
    expect(await answer({ status: 0, _error: 'net::ERR_jan@example.com' })).toMatchObject({
      statusText: 'net::ERR_FAILED',
      _error: 'net::ERR_FAILED',
    });
  });

  test('says that no answer was recorded when no reason was, and does not guess one', async () => {
    const response = await answer({ status: 0, _error: '' });
    expect(response.statusText).toBe('no answer recorded');
    expect(response).not.toHaveProperty('_error');
    expect((await answer({ status: 0 })).statusText).toBe('no answer recorded');
  });

  test('keeps the usual text of an answer that came', async () => {
    expect((await answer({ status: 404, _error: 'net::ERR_FAILED' })).statusText).toBe('Not Found');
  });

  test('the second reading refuses a text that is not the reason', async () => {
    const { clean } = await import('../../src/run.ts');
    const input = entries(entry({}, { status: 0, _error: 'net::ERR_FAILED' }));
    await expect(
      clean(new Blob([input]).stream(), {
        tamper: (text) => text.replace('"statusText":"net::ERR_FAILED"', '"statusText":"jan"'),
      }),
    ).rejects.toThrow('own check');
  });
});

describe('what a name offers is all of it, and keeping is by value', () => {
  const many = (count: number, length = 10): string =>
    entries(
      ...Array.from({ length: count }, (_, index) =>
        entry(
          {},
          {},
          { headers: [{ name: 'X-Api-Key', value: `${String(index).padStart(length, 'k')}` }] },
        ),
      ),
    );

  test('counts every different value, also those that are not stored', async () => {
    const { summary } = await run(many(6000), { collect: { kind: 'header', name: 'x-api-key' } });
    expect(summary.collectedTotal).toBe(6000);
    expect(summary.collected).toHaveLength(5000);
    expect(summary.collectedFor).toEqual({ kind: 'header', name: 'x-api-key' });
  });

  test('a few hundred are all there', async () => {
    const { summary } = await run(many(250), { collect: { kind: 'header', name: 'x-api-key' } });
    expect(summary.collectedTotal).toBe(250);
    expect(summary.collected).toHaveLength(250);
    expect(summary.collected.every((item) => item.whole)).toBe(true);
  });

  test('a long value is whole up to a limit, and above it is only a start and its length', async () => {
    const long = `${'a'.repeat(2999)}END`;
    const huge = 'b'.repeat(30_000);
    const input = entries(
      entry(
        {},
        {},
        {
          headers: [
            { name: 'X-Long', value: long },
            { name: 'X-Huge', value: huge },
          ],
        },
      ),
    );
    const one = await run(input, { collect: { kind: 'header', name: 'x-long' } });
    expect(one.summary.collected).toEqual([
      { value: long, where: 'request header', requests: 1, length: 3002, whole: true },
    ]);
    const two = await run(input, { collect: { kind: 'header', name: 'x-huge' } });
    expect(two.summary.collected[0]).toMatchObject({ length: 30_000, whole: false });
    expect(two.summary.collected[0]?.value).toHaveLength(200);
  });

  test('keeps only the values that were chosen, not the others of the same name', async () => {
    const input = many(3);
    const { text } = await run(input, {
      choices: {
        keepHeaders: [{ name: 'x-api-key', values: ['kkkkkkkkk1'] }],
        keepQuery: [],
        realTimes: false,
      },
    });
    const values = parsed(text).log.entries.map((item) => item.request.headers[0]?.value);
    expect(values[1]).toBe('kkkkkkkkk1');
    expect(values[0]).toMatch(/^<v\d+>$/);
    expect(values[2]).toMatch(/^<v\d+>$/);
  });

  test('a query value is kept only when it is one of the chosen', async () => {
    const input = entries(
      entry({}, {}, { url: 'https://example.com/item?id=77' }),
      entry({}, {}, { url: 'https://example.com/item?id=78' }),
    );
    const { text } = await run(input, {
      choices: { keepHeaders: [], keepQuery: [{ name: 'id', values: ['78'] }], realTimes: false },
    });
    expect(parsed(text).log.entries.map((item) => item.request.url)).toEqual([
      'https://example.com/item?id={v1}',
      'https://example.com/item?id=78',
    ]);
  });

  test('says where an address stands that is inside a header', async () => {
    const input = entries(
      entry({}, {}, { headers: [{ name: 'Referer', value: 'https://example.com/a?next=abc' }] }),
    );
    const { summary } = await run(input, { collect: { kind: 'query', name: 'next' } });
    expect(summary.collected[0]?.where).toBe('address in a request header');
  });
});
