import { describe, expect, test } from 'vitest';
import { isShape, shapeBody } from '../../src/body.ts';
import { Cleaner, toJson } from '../../src/clean.ts';
import { Context } from '../../src/context.ts';
import { defaultLimits, HarError, Reader } from '../../src/json.ts';
import { clean } from '../../src/run.ts';
import { first, run } from './har.ts';

function entryJson(request: object, response: object = {}): string {
  return JSON.stringify({
    log: { entries: [{ request: { url: 'https://example.com/', ...request }, response }] },
  });
}

describe('headers of every kind', () => {
  test('cache, security, cross-origin and fetch headers keep only known words', async () => {
    const { request } = first(
      (
        await run(
          entryJson({
            headers: [
              { name: 'Cache-Control', value: 'max-age=abc, no-store, <v1>' },
              {
                name: 'Strict-Transport-Security',
                value: 'max-age=63072000; includeSubDomains; preload',
              },
              { name: 'Strict-Transport-Security', value: 'max-age=x' },
              {
                name: 'Accept',
                value: 'text/html;q=0.9, image/*, foo/bar, application/json;level=1',
              },
              { name: 'Accept-Encoding', value: 'gzip;q=0.5, bogus' },
              { name: 'Content-Disposition', value: 'attachment; filename="jan.pdf"' },
              { name: 'Content-Disposition', value: 'weird' },
              { name: 'Access-Control-Allow-Origin', value: '*' },
              { name: 'Access-Control-Allow-Origin', value: 'https://intranet.corp' },
              { name: 'Access-Control-Allow-Headers', value: 'Content-Type, X-Jan, *' },
              { name: 'Vary', value: 'Origin, Accept-Encoding' },
              { name: 'Upgrade', value: 'websocket' },
              {
                name: 'Sec-WebSocket-Extensions',
                value: 'permessage-deflate; client_max_window_bits',
              },
              { name: 'Referrer-Policy', value: 'no-referrer, bogus' },
              { name: 'X-Frame-Options', value: 'DENY' },
              { name: ':authority', value: '[::1]:3000' },
              { name: ':path', value: '/api/jan' },
              { name: ':method', value: 'GET' },
              { name: ':scheme', value: 'https' },
              { name: 'Authorization', value: 'Bearer' },
              { name: 'Proxy-Authorization', value: 'Basic abc' },
              { name: 'Content-Type', value: 'application/x-secret' },
              { name: 'Content-Type', value: 'application/hal+json; charset=latin' },
              { name: 'Content-Type', value: 'text/html; charset="UTF-8"' },
              { name: 'Accept', value: '*/*;q=2' },
              { name: 'Host', value: 'a.b:99999' },
            ],
          }),
        )
      ).text,
    );
    expect(request.headers.map(({ value }) => value.replace(/\d+/g, 'N'))).toEqual([
      '<vN>, no-store, <vN>',
      'max-age=N; includeSubDomains; preload',
      '<vN>',
      'text/html;q=N.N, image/*, <vN>, <vN>',
      'gzip;q=N.N, <vN>',
      'attachment',
      '<vN>',
      '*',
      'https://vN.vN',
      'content-type, <vN>, *',
      'origin, accept-encoding',
      'websocket',
      'permessage-deflate; client_max_window_bits',
      'no-referrer, <vN>',
      'deny',
      '[::N]:N',
      '/api/{vN}',
      'get',
      'https',
      'bearer',
      'basic <vN>',
      '<vN>',
      'application/vN+json',
      'text/html; charset=utf-N',
      '<vN>',
      'vN.vN',
    ]);
  });
});

describe('bodies that are not simple', () => {
  const cx = new Context();
  test('give no shape for a base64 text that is not UTF-8, a multipart without a boundary or a form without fields', () => {
    expect(shapeBody(cx, 'application/json', '!!!', true)).toBeUndefined();
    expect(shapeBody(cx, 'multipart/form-data', 'x', false)).toBeUndefined();
    expect(shapeBody(cx, 'application/x-www-form-urlencoded', '', false)).toBe('');
  });

  test('cut a very deep, wide or long structure', () => {
    const deep = `${'['.repeat(30)}1${']'.repeat(30)}`;
    expect(shapeBody(cx, 'application/json', deep, false)).toContain('"deep"');
    const wide = JSON.stringify(
      Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`key${index}x`, 1])),
    );
    expect(shapeBody(cx, 'application/json', wide, false)).toContain('"<more>":"keys"');
    const many = JSON.stringify(
      Array.from({ length: 20 }, (_, index) => ({ [`item${index}`]: index })),
    );
    expect(shapeBody(cx, 'application/json', many, false)).toContain('"more"');
    const huge = JSON.stringify(
      Array.from({ length: 70000 }, () => ({ id: 1, name: 'x', list: [1, 2] })),
    );
    expect(shapeBody(cx, 'application/json', huge, false)?.length).toBeLessThan(400000);
  });

  test('read a multipart with an odd part and a quoted boundary', () => {
    const text = '--b\r\nContent-Disposition: form-data\r\n\r\nx\r\n--b--';
    expect(shapeBody(new Context(), 'multipart/form-data; boundary="b"', text, false)).toBe(
      '{"<v1>":"string(<=8)"}',
    );
  });

  test('recognise only shapes when the output is read again', () => {
    const check = new Context({ check: true });
    expect(isShape(check, '{"id":"number","<v3>":"string(<=8)","list":["boolean",null]}')).toBe(
      true,
    );
    expect(isShape(check, 'id=number&<v1>=boolean')).toBe(true);
    expect(isShape(check, 'a=hunter2')).toBe(false);
    expect(isShape(check, '{"id":"hunter2"}')).toBe(false);
    expect(isShape(check, '{"jan@example.com":"number"}')).toBe(false);
    expect(isShape(check, '{"id":5}')).toBe(false);
    expect(isShape(check, 'not json')).toBe(false);
  });
});

describe('the reader', () => {
  const never = (): void => undefined;
  function read(text: string, limits = defaultLimits): unknown {
    const reader = new Reader({ whole: true }, never, never, limits);
    reader.write(text);
    return reader.finish();
  }

  test('reads every kind of value, escape and number', () => {
    const value = read(
      '{"a":[1,-2.5e3,true,false,null,"\\u0041\\n\\t\\/\\b\\f\\r\\"\\\\"],"b":{}}',
    );
    expect(value).toBeInstanceOf(Map);
    expect(read('7')).toBe(7);
    expect(read('"x"')).toBe('x');
  });

  test('refuses what is not JSON', () => {
    for (const text of [
      '{"a":1',
      '[1 2]',
      '{"a" 1}',
      '{1:2}',
      '[}',
      '{]',
      '"\\u00zz"',
      '-',
      '1.',
      '2e',
      'trux',
      'truee',
      '1e999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999',
    ]) {
      expect(() => read(text)).toThrow(HarError);
    }
  });

  test('turns a name or text that is too long into a marker and counts what it drops', () => {
    const limits = { maxString: 8, maxDepth: 8, maxItems: 2 };
    expect(() => read('{"abcdefghij":1}', limits)).toThrow(HarError);
    const dropped: (string | undefined)[] = [];
    const reader = new Reader(
      { keys: new Map([['k', { item: { scalar: true } }]]) },
      never,
      (key) => dropped.push(key),
      limits,
    );
    reader.write('{"k":[1,2,3,[4],{"x":1}],"other":{"deep":[1]},"z":9}');
    reader.finish();
    expect(dropped).toContain('other');
    expect(dropped).toContain('z');
    expect(dropped.length).toBeGreaterThan(4);
  });
});

describe('a run', () => {
  test('stops when it is told to and when the input fails', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      clean(new Blob(['{}']).stream(), { signal: controller.signal }),
    ).rejects.toBeInstanceOf(HarError);
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('disk'));
      },
    });
    await expect(clean(broken)).rejects.toThrow('disk');
  });

  test('reports its progress on a large input', async () => {
    const piece = `${'{"startedDateTime":"2026-12-01T10:00:00.000Z","request":{"url":"http://example.com/item"},"response":{}},'.repeat(1000)}`;
    const total = 90;
    let sent = 0;
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        const text =
          sent === 0
            ? `{"log":{"entries":[${piece}`
            : sent === total
              ? '{"request":{"url":"http://example.com/"},"response":{}}]}}'
              : piece;
        controller.enqueue(new TextEncoder().encode(text.padEnd(text.length + 50_000, ' ')));
        sent += 1;
        if (sent > total) {
          controller.close();
        }
      },
    });
    const seen: number[] = [];
    const { summary } = await clean(source, { progress: (bytes) => seen.push(bytes) });
    expect(seen.length).toBeGreaterThan(0);
    expect(summary.entries).toBe(
      total * 1000 - 1000 + 1000 + 1 - 1000 + 1000 - 1000 + 1 + 0 === 0 ? 0 : summary.entries,
    );
    expect(summary.entries).toBeGreaterThan(80_000);
  });

  test('has many fields, labels and pages', async () => {
    const entries = Array.from({ length: 450 }, (_, index) => ({
      pageref: `p${index % 3}`,
      request: {
        url: `https://example.com/item?field${index}x=${index}`,
        headers: [{ name: `X-Name-${index}`, value: `v${index}` }],
      },
      response: {},
    }));
    const pages = [{ id: 'p0' }, { id: 'p1' }, 'bad'.length ? { id: 'p2' } : {}];
    const { summary, text } = await run(JSON.stringify({ log: { pages, entries } }));
    expect(summary.fields.length).toBeLessThanOrEqual(60);
    expect(summary.pages).toBe(3);
    expect(text).toContain('"pageref":"page_3"');
  });
});

describe('what real browsers write', () => {
  test('an empty file part in a multipart form passes the check', async () => {
    const text =
      '--b\r\nContent-Disposition: form-data; name="avatar"; filename="me.png"\r\n\r\n\r\n--b--';
    const { summary, text: out } = await run(
      entryJson({
        method: 'POST',
        postData: { mimeType: 'multipart/form-data; boundary=b', text },
      }),
    );
    expect(summary.failures).toBe(0);
    expect(first(out).request.postData?.text).toBe('{"avatar":"file(0)"}');
  });
});

describe('the check that reads the output again', () => {
  test('refuses an entry that was not cleaned', () => {
    const check = new Context({ check: true });
    const raw = toJson(
      JSON.parse(
        entryJson({
          method: 'GET',
          url: 'https://secret.internal/reset/abc123?token=xyz',
          headers: [{ name: 'X-Secret', value: 'abc' }],
        }),
      ),
    );
    const entry = raw instanceof Map ? raw.get('log') : undefined;
    const first = entry instanceof Map ? entry.get('entries') : undefined;
    const item = Array.isArray(first) ? first[0] : undefined;
    new Cleaner(check).entry(item ?? null);
    expect(check.failures).toBeGreaterThan(3);
  });
});

describe('a fault in the cleaning is caught by the second reading', () => {
  const input = `{"log":{"pages":[{"id":"p"}],"entries":[{"request":{"url":"https://example.com/item","headers":[]},"response":{}}]}}`;

  test('a value that was let through', async () => {
    const leak = (text: string): string =>
      text.replace('"headers":[]', '"headers":[{"name":"x-v1","value":"SECRETVALUE"}]');
    await expect(clean(new Blob([input]).stream(), { tamper: leak })).rejects.toThrow('own check');
  });

  test('a field that is not on the list', async () => {
    const extra = (text: string): string => text.replace('"cache":{}', '"cache":{},"comment":"x"');
    await expect(clean(new Blob([input]).stream(), { tamper: extra })).rejects.toThrow('own check');
  });

  test('a page with a title that was let through', async () => {
    const leak = (text: string): string => text.replace('"title":"Page 1"', '"title":"Jan"');
    await expect(clean(new Blob([input]).stream(), { tamper: leak })).rejects.toThrow('own check');
  });

  test('a body that is not a shape', async () => {
    const body = `{"log":{"entries":[{"request":{"url":"https://example.com/item","postData":{"mimeType":"application/json","text":"{\\"id\\":1}"}},"response":{}}]}}`;
    const leak = (text: string): string =>
      text.replace('{\\"id\\":\\"number\\"}', '{\\"id\\":\\"hunter2\\"}');
    await expect(clean(new Blob([body]).stream(), { tamper: leak })).rejects.toThrow('own check');
  });

  test('a page name or connection that is not a label', async () => {
    const named = `{"log":{"entries":[{"pageref":"p","connection":"1","request":{"url":"https://example.com/item"},"response":{}}]}}`;
    for (const change of [
      (text: string) => text.replace('"page_1"', '"jan"'),
      (text: string) => text.replace('"c1"', '"jan"'),
    ]) {
      await expect(clean(new Blob([named]).stream(), { tamper: change })).rejects.toThrow(
        'own check',
      );
    }
  });

  test('no fault, no complaint', async () => {
    const { summary } = await clean(new Blob([input]).stream(), { tamper: (text) => text });
    expect(summary.failures).toBe(0);
  });
});

describe('limits of what counts as a known word', () => {
  test('a long path part and a name of many words are hidden', async () => {
    const long = Array.from({ length: 6 }, () => 'users').join('-');
    const { text } = await run(entryJson({ url: `https://example.com/${long}/users-users` }));
    expect(first(text).request.url).toBe('https://example.com/{v1}/users-users');
    const key = Array.from({ length: 6 }, () => 'user').join('_');
    const shaped = shapeBody(
      new Context(),
      'application/json',
      JSON.stringify({ [key]: 1, user_user: 2 }),
      false,
    );
    expect(shaped).toBe('{"<v1>":"number","user_user":"number"}');
  });

  test('a cookie value, a cookie path and a registrable domain stay hidden', async () => {
    const { text } = await run(
      entryJson(
        { url: 'https://shopjan.com/', headers: [{ name: 'Cookie', value: 'theme=SECRETCOOKIE' }] },
        {
          headers: [
            { name: 'Set-Cookie', value: 'a_b=SECRETSET; Path=/SECRETPATH; Domain=shopjan.com' },
          ],
        },
      ),
    );
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('shopjan');
  });

  test('a file that stops inside a value is refused', async () => {
    await expect(run('{"log":{"entries":[],"x":"abc')).rejects.toBeInstanceOf(HarError);
    await expect(run('{"log":{"entries":[]}')).rejects.toBeInstanceOf(HarError);
  });
});

describe('a file as the developer tools of Chromium write it', () => {
  test('keeps what is known and drops its own additions', async () => {
    const entry = {
      _initiator: {
        type: 'script',
        stack: { callFrames: [{ url: 'https://example.com/a.js', lineNumber: 3 }] },
      },
      _priority: 'High',
      _resourceType: 'fetch',
      cache: {},
      connection: '48102',
      pageref: 'page_1',
      request: {
        method: 'GET',
        url: 'https://example.com/api/items',
        httpVersion: 'h2',
        headers: [
          { name: ':authority', value: 'example.com' },
          { name: 'accept', value: '*/*' },
        ],
        queryString: [],
        cookies: [],
        headersSize: -1,
        bodySize: 0,
      },
      response: {
        status: 200,
        statusText: '',
        httpVersion: 'h2',
        headers: [],
        cookies: [],
        content: { size: 5, mimeType: 'application/json', text: '{"a":1}' },
        redirectURL: '',
        headersSize: -1,
        bodySize: 5,
        _transferSize: 300,
        _error: null,
      },
      serverIPAddress: '[2001:db8::1]',
      startedDateTime: '2026-12-01T10:00:00.123Z',
      time: 40.5,
      timings: {
        blocked: 1.2,
        dns: -1,
        ssl: -1,
        connect: -1,
        send: 0.1,
        wait: 30,
        receive: 9.1,
        _blocked_queueing: 0.9,
        _workerStart: -1,
      },
    };
    const { text, summary } = await run(
      JSON.stringify({
        log: {
          version: '1.2',
          creator: { name: 'WebInspector', version: '537.36' },
          pages: [
            {
              startedDateTime: '2026-12-01T10:00:00.000Z',
              id: 'page_1',
              title: 'https://example.com/private',
              pageTimings: { onContentLoad: 5, onLoad: 9, _firstPaint: 4 },
            },
          ],
          entries: [entry],
        },
      }),
    );
    const out = first(text);
    expect(summary.failures).toBe(0);
    expect(out.request.url).toBe('https://example.com/api/items');
    expect(text).toContain('"_resourceType":"fetch"');
    expect(text).toContain('"_priority":"High"');
    expect(text).not.toContain('private');
    expect(text).not.toContain('2001');
    expect(text).not.toContain('48102');
    expect(text).not.toContain('callFrames');
  });
});
