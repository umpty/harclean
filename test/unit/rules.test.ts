import { describe, expect, test } from 'vitest';
import { first, type OutEntry, parsed, run } from './har.ts';

type Header = { name: string; value: string };

async function one(parts: {
  readonly url?: string;
  readonly headers?: readonly Header[];
  readonly reply?: readonly Header[];
  readonly body?: { readonly mimeType: string; readonly text: string };
  readonly content?: {
    readonly mimeType: string;
    readonly text: string;
    readonly encoding?: string;
  };
  readonly redirect?: string;
}): Promise<OutEntry> {
  const input = {
    log: {
      entries: [
        {
          startedDateTime: '2026-12-01T10:00:00.000Z',
          request: {
            method: 'POST',
            url: parts.url ?? 'https://example.com/',
            headers: parts.headers ?? [],
            ...(parts.body && { postData: parts.body }),
          },
          response: {
            status: 200,
            headers: parts.reply ?? [],
            content: parts.content ?? { size: 0, mimeType: 'text/html' },
            redirectURL: parts.redirect ?? '',
          },
        },
      ],
    },
  };
  const { text, summary } = await run(JSON.stringify(input));
  expect(summary.failures).toBe(0);
  return first(text);
}

async function url(address: string): Promise<string> {
  return (await one({ url: address })).request.url;
}

describe('paths', () => {
  test('keep short lowercase common words without digits', async () => {
    expect(await url('https://example.com/api/v1/users/orders')).toBe(
      'https://example.com/api/v1/users/orders',
    );
  });

  test('hide tokens, names and numbers', async () => {
    expect(await url('https://example.com/reset/9f3a1c77d2e84b0f/jan/42/Admin/user-name-x')).toBe(
      'https://example.com/reset/{v1}/{v2}/{v3}/{v4}/{v5}',
    );
  });

  test('keep the ending of a file and hide its name', async () => {
    expect(await url('https://example.com/static/main.js')).toBe(
      'https://example.com/static/main.js',
    );
    expect(await url('https://example.com/static/9f3a1c.js')).toBe(
      'https://example.com/static/{v1}.js',
    );
    expect(await url('https://example.com/static/a.exe')).toBe('https://example.com/static/{v1}');
  });

  test('hide a name with a matrix parameter, an encoded part or a very long word', async () => {
    expect(await url(`https://example.com/users;jsessionid=abc/%6Aan/${'a'.repeat(30)}`)).toBe(
      'https://example.com/{v1}/{v2}/{v3}',
    );
  });
});

describe('addresses', () => {
  test('drop the fragment and the password, keep the port', async () => {
    expect(await url('https://user:secret@example.com:8443/api#token=abc')).toBe(
      'https://example.com:8443/api',
    );
  });

  test('hide internal names, addresses and unknown endings, keep known words', async () => {
    expect(await url('http://intranet.corp/api')).toBe('http://v1.v2/api');
    expect(await url('http://192.168.1.20:3000/api')).toBe('http://v1:3000/api');
    expect(await url('http://[2001:db8::1]/api')).toBe('http://v1/api');
    expect(await url('https://www.shop-jan.nl/api')).toBe('https://www.v1.nl/api');
    expect(await url('https://cdn.jsdelivr.net/api')).toBe('https://cdn.jsdelivr.net/api');
    expect(await url('http://localhost:8080/api')).toBe('http://localhost:8080/api');
    expect(await url('http://127.0.0.1/api')).toBe('http://127.0.0.1/api');
  });

  test('hide what is in an address that is not a web address', async () => {
    expect(await url('data:text/plain;base64,SGVsbG8=')).toBe('data:{v1}');
    expect(await url('weird://thing/secret')).toBe('unknown://v1');
  });

  test('keep the names of query parameters that look like names in code and hide their values', async () => {
    expect(
      await url('https://example.com/search?q=cats&page=2&sort=asc&jan@example.com=1&limit=true'),
    ).toBe('https://example.com/search?{v1}={v2}&page={v3}&sort=asc&{v4}=1&limit=true');
  });

  test('rebuild the query list from the same labels', async () => {
    const entry = await one({ url: 'https://example.com/item?id=77' });
    expect(entry.request.url).toBe('https://example.com/item?id={v1}');
    expect(entry.request.queryString).toEqual([{ name: 'id', value: '{v1}' }]);
  });
});

describe('headers', () => {
  test('keep known names with values that can be told to be harmless', async () => {
    const entry = await one({
      headers: [
        { name: 'Accept', value: 'text/html, application/json;q=0.9, */*;q=0.8' },
        { name: 'Accept-Encoding', value: 'gzip, deflate, br' },
        { name: 'Cache-Control', value: 'no-cache, max-age=600' },
        { name: 'Content-Length', value: '1234' },
        { name: 'Connection', value: 'keep-alive' },
        { name: 'Sec-Fetch-Mode', value: 'cors' },
        { name: 'Host', value: 'api.example.com:8443' },
        { name: 'Origin', value: 'https://www.example.com' },
        { name: 'Upgrade-Insecure-Requests', value: '1' },
      ],
    });
    expect(entry.request.headers.map(({ value }) => value)).toEqual([
      'text/html, application/json;q=0.9, */*;q=0.8',
      'gzip, deflate, br',
      'no-cache, max-age=600',
      '2048',
      'keep-alive',
      'cors',
      'api.example.com:8443',
      'https://www.example.com',
      '1',
    ]);
  });

  test('hide the value of every other header, also of a known name', async () => {
    const entry = await one({
      headers: [
        { name: 'User-Agent', value: 'Mozilla' },
        { name: 'X-Invented', value: 'Mozilla' },
        { name: 'Accept-Language', value: 'nl-NL' },
        { name: 'Date', value: 'Wed, 21 Oct 2026 07:28:00 GMT' },
        { name: 'ETag', value: '"abc"' },
        { name: 'Content-Length', value: '12abc' },
      ],
    });
    expect(entry.request.headers).toEqual([
      { name: 'user-agent', value: '<v1>' },
      { name: 'x-v2', value: '<v1>' },
      { name: 'accept-language', value: '<v3>' },
      { name: 'date', value: '<v4>' },
      { name: 'etag', value: '<v5>' },
      { name: 'content-length', value: '<v6>' },
    ]);
  });

  test('keep the kind of a login and hide the rest', async () => {
    const entry = await one({
      headers: [
        { name: 'Authorization', value: 'Bearer abc.def.ghi' },
        { name: 'Authorization', value: 'Custom abc' },
      ],
    });
    expect(entry.request.headers.map(({ value }) => value)).toEqual(['bearer <v1>', '<v2>']);
  });

  test('keep the names and flags of cookies, never their values', async () => {
    const entry = await one({
      headers: [{ name: 'Cookie', value: 'session_id=abc123; theme=dark; jan=1' }],
      reply: [
        {
          name: 'Set-Cookie',
          value:
            'session_id=abc123; Path=/api/jan; Domain=.example.com; Max-Age=60; Expires=Wed, 21 Oct 2026 07:28:00 GMT; HttpOnly; Secure; SameSite=Strict',
        },
      ],
    });
    expect(entry.request.headers[0]?.value).toBe('session_id=<v1>; theme=<v2>; <v3>=<v4>');
    expect(entry.response.headers[0]?.value).toBe(
      'session_id=<v1>; Path=/api/{v3}; Domain=.example.com; Max-Age=60; HttpOnly; Secure; SameSite=Strict',
    );
  });

  test('turn the type of a body into a known type and drop the other parameters', async () => {
    const entry = await one({
      reply: [
        { name: 'Content-Type', value: 'multipart/form-data; boundary=----abc; charset=UTF-8' },
      ],
      content: { mimeType: 'application/vnd.shop-jan.v1+json; foo=bar', text: '' },
    });
    expect(entry.response.headers[0]?.value).toBe('multipart/form-data; charset=utf-8');
    expect(entry.response.content.mimeType).toBe('application/v1+json');
  });

  test('clean the places where an address can stand', async () => {
    const entry = await one({
      headers: [{ name: 'Referer', value: 'https://example.com/account/jan?token=abc#x' }],
      reply: [{ name: 'Location', value: '/login?next=/admin/42' }],
      redirect: 'https://example.com/reset/aaa111bbb',
    });
    expect(entry.request.headers[0]?.value).toBe('https://example.com/account/{v1}?token={v2}');
    expect(entry.response.headers[0]?.value).toBe('/login?next={v3}');
    expect(entry.response.redirectURL).toBe('https://example.com/reset/{v4}');
  });
});

describe('bodies', () => {
  const shape = async (mimeType: string, text: string): Promise<string | undefined> =>
    (await one({ body: { mimeType, text } })).request.postData?.text;

  test('show the shape of JSON and nothing of its values', async () => {
    expect(
      await shape(
        'application/json',
        '{"user":{"id":7,"email":"jan.smith.long@example.com","ok":true,"tags":["a","b"],"none":null}}',
      ),
    ).toBe(
      '{"user":{"id":"number","email":"string(<=32)","ok":"boolean","tags":["string(<=8)"],"none":null}}',
    );
  });

  test('round the length of a text so that its exact length is not known', async () => {
    const a = await shape('application/json', `{"s":"${'x'.repeat(17)}"}`);
    const b = await shape('application/json', `{"s":"${'y'.repeat(32)}"}`);
    const c = await shape('application/json', `{"s":"${'y'.repeat(33)}"}`);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  test('hide keys that are not names in code, such as mail addresses in a map', async () => {
    const text = await shape(
      'application/json',
      '{"jan@example.com":1,"piet@example.com":2,"userId":3,"Z9x":4}',
    );
    expect(text).toBe('{"<v1>":"number","<v2>":"number","userId":"number","<v3>":"number"}');
  });

  test('merge the shapes of the items of a list', async () => {
    expect(await shape('application/json', '[1,2,3,"a"]')).toBe('["number","string(<=8)"]');
  });

  test('read JSON in a text/plain body and in base64', async () => {
    expect(await shape('text/plain', '{"item":1}')).toBe('{"item":"number"}');
    const entry = await one({
      content: {
        mimeType: 'application/json',
        encoding: 'base64',
        text: btoa('{"pietJansen":"v"}'),
      },
    });
    expect(entry.response.content.text).toBe('{"<v1>":"string(<=8)"}');
  });

  test('shape a form and a multipart form', async () => {
    expect(
      await shape(
        'application/x-www-form-urlencoded',
        'name=jan&age=42&flag=true&password=hunter2',
      ),
    ).toBe('name=string(<=8)&age=number&flag=boolean&password=string(<=8)');
    const multipart =
      '--XyZ\r\nContent-Disposition: form-data; name="title"\r\n\r\nhello\r\n--XyZ\r\nContent-Disposition: form-data; name="avatar"; filename="me.png"\r\nContent-Type: image/png\r\n\r\nPNGDATA\r\n--XyZ--\r\n';
    expect(await shape('multipart/form-data; boundary=XyZ', multipart)).toBe(
      '{"title":"string(<=8)","avatar":"file(<=8)"}',
    );
  });

  test('leave out the body of any other kind and of something that is not JSON', async () => {
    expect(await shape('text/html', '<p>jan</p>')).toBeUndefined();
    expect(await shape('application/json', '{not json')).toBeUndefined();
    const entry = await one({ content: { mimeType: 'text/html', text: '<p>jan</p>' } });
    expect(entry.response.content.text).toBeUndefined();
  });

  test('a body that is not valid JSON inside a string is shaped as a string', async () => {
    expect(await shape('application/json', '{"name":"{\\"password\\":\\"x\\"}"}')).toBe(
      '{"name":"string(<=16)"}',
    );
  });
});

describe('times and choices', () => {
  test('are relative and carry no time zone', async () => {
    const entry = await one({});
    expect(entry.request.url).toBe('https://example.com/');
    const { text } = await run(
      JSON.stringify({
        log: {
          entries: [
            {
              startedDateTime: '2026-12-01T10:00:00.250+05:30',
              request: { url: 'http://a.test/' },
              response: {},
            },
            {
              startedDateTime: '2026-12-01T10:00:02.000+05:30',
              request: { url: 'http://a.test/' },
              response: {},
            },
          ],
        },
      }),
    );
    const entries = parsed(text).log.entries;
    expect(entries.map((item: { startedDateTime: string }) => item.startedDateTime)).toEqual([
      '2000-01-01T00:00:00.000Z',
      '2000-01-01T00:00:01.750Z',
    ]);
  });

  test('a header kept by choice is kept as it is and listed', async () => {
    const input = JSON.stringify({
      log: {
        entries: [
          {
            request: {
              url: 'https://example.com/item?id=77&other=9',
              headers: [{ name: 'X-Trace', value: 'abc-123' }],
            },
            response: {},
          },
        ],
      },
    });
    const plainRun = await run(input);
    expect(plainRun.text).not.toContain('abc-123');
    const chosen = await run(input, {
      choices: {
        keepHeaders: [{ name: 'x-trace', values: ['abc-123'] }],
        keepQuery: [{ name: 'id', values: ['77'] }],
        realTimes: false,
      },
    });
    const entry = first(chosen.text);
    expect(entry.request.headers).toEqual([{ name: 'x-trace', value: 'abc-123' }]);
    expect(entry.request.url).toBe('https://example.com/item?id=77&other={v1}');
    expect(chosen.summary.choices).toEqual([
      ['header values', 1],
      ['query values', 1],
    ]);
  });

  test('real times are a choice and then listed', async () => {
    const input = JSON.stringify({
      log: {
        entries: [
          {
            startedDateTime: '2026-12-01T10:00:00.250+01:00',
            request: { url: 'http://a.test/' },
            response: {},
          },
        ],
      },
    });
    const { text, summary } = await run(input, {
      choices: { keepHeaders: [], keepQuery: [], realTimes: true },
    });
    expect(first(text).startedDateTime).toBe('2026-12-01T09:00:00.250Z');
    expect(summary.choices).toEqual([['real times', 1]]);
  });

  test('a hidden value can be shown by its number, and the numbers do not change', async () => {
    const input = JSON.stringify({
      log: { entries: [{ request: { url: 'https://example.com/item?id=77' }, response: {} }] },
    });
    const { revealed } = await run(input, { reveal: [1] });
    expect([...revealed]).toEqual([[1, '77']]);
  });
});
