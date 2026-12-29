import { clean, type Options, type Summary } from '../../src/run.ts';

type Slot = (original: string) => string;

export type Template = (slot: Slot) => unknown;

function stream(text: string, size: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
}

export async function run(
  input: string | Uint8Array,
  options: Options & { readonly chunk?: number } = {},
): Promise<{
  readonly text: string;
  readonly summary: Summary;
  readonly revealed: ReadonlyMap<number, string>;
}> {
  const source =
    typeof input === 'string'
      ? stream(input, options.chunk ?? 1 << 20)
      : new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(input);
            controller.close();
          },
        });
  const { output, summary, revealed } = await clean(source, options);
  return { text: await output.text(), summary, revealed };
}

/** A recorded session with a value in every kind of place, made by one function so that a test can change one text at a time. */
export const session: Template = (slot) => ({
  log: {
    version: '1.2',
    creator: { name: slot('Tool'), version: slot('1.0') },
    browser: { name: slot('Browser'), version: slot('2.0') },
    comment: slot('note'),
    [slot('_extra')]: { [slot('inner')]: slot('value') },
    pages: [
      {
        startedDateTime: '2026-12-01T10:00:00.000+01:00',
        id: slot('page_1'),
        title: slot('Some title'),
        comment: slot('page note'),
        pageTimings: { onContentLoad: 100, onLoad: 200, _custom: slot('timing') },
      },
    ],
    entries: [
      {
        pageref: slot('page_1'),
        startedDateTime: '2026-12-01T10:00:01.000+01:00',
        time: 120,
        serverIPAddress: slot('10.1.2.3'),
        connection: slot('443'),
        comment: slot('entry note'),
        _initiator: { type: slot('script'), url: slot('https://secret.internal/a.js') },
        _resourceType: 'xhr',
        _priority: slot('High'),
        _webSocketMessages: [{ type: 'send', time: 1, opcode: 1, data: slot('ws message') }],
        _securityDetails: { subjectName: slot('subject') },
        request: {
          method: 'POST',
          url: `https://${slot('api')}.${slot('shop')}.example.com/${slot('reset')}/${slot('token')}/orders?${slot('name')}=${slot('value')}&page=2#${slot('fragment')}`,
          httpVersion: 'HTTP/1.1',
          cookies: [
            { name: slot('sid'), value: slot('cookie value'), path: slot('/'), comment: slot('c') },
          ],
          headers: [
            { name: 'Host', value: `${slot('api')}.example.com` },
            { name: 'Content-Type', value: 'application/json; charset=utf-8' },
            { name: 'Authorization', value: `Bearer ${slot('token value')}` },
            {
              name: 'Cookie',
              value: `${slot('sid')}=${slot('cookie value')}; theme=${slot('dark')}`,
            },
            { name: slot('X-Invented-Name'), value: slot('invented value') },
            {
              name: 'Referer',
              value: `https://example.com/${slot('page')}?${slot('q')}=${slot('v')}`,
            },
            { name: 'User-Agent', value: slot('agent') },
          ],
          queryString: [{ name: slot('name'), value: slot('value') }],
          postData: {
            mimeType: 'application/json',
            text: JSON.stringify({
              user: { id: 7, [slot('email-key')]: slot('email value'), name: slot('name value') },
              list: [1, 2],
              [slot('map')]: true,
            }),
            params: [{ name: slot('p'), value: slot('pv') }],
            comment: slot('post note'),
          },
          headersSize: 300,
          bodySize: 50,
          comment: slot('request note'),
        },
        response: {
          status: 200,
          statusText: slot('OK'),
          httpVersion: 'HTTP/1.1',
          _error: slot('net::ERR_FAILED'),
          cookies: [{ name: slot('sid'), value: slot('set cookie value') }],
          headers: [
            { name: 'Content-Type', value: 'application/json' },
            {
              name: 'Set-Cookie',
              value: `${slot('sid')}=${slot('session value')}; Path=/${slot('cookie path')}; HttpOnly; Secure; SameSite=${slot('Lax')}; Expires=${slot('Wed, 21 Oct 2026 07:28:00 GMT')}`,
            },
            { name: 'Location', value: `https://${slot('sub')}.example.com/${slot('next')}` },
            { name: 'Cache-Control', value: `no-cache, max-age=60, ${slot('custom-directive')}` },
            { name: 'ETag', value: slot('"etag"') },
            { name: slot('X-Other'), value: slot('other') },
          ],
          content: {
            size: 80,
            mimeType: 'application/json',
            text: JSON.stringify({
              ok: true,
              items: [{ id: 1, [slot('response-key')]: slot('response value') }],
              [slot('mail@example.com')]: 1,
            }),
            comment: slot('content note'),
          },
          redirectURL: `https://example.com/${slot('redirect')}?${slot('rk')}=${slot('rv')}`,
          headersSize: 200,
          bodySize: 80,
          comment: slot('response note'),
        },
        cache: {
          beforeRequest: {
            expires: slot('exp'),
            lastAccess: slot('acc'),
            eTag: slot('etag2'),
            hitCount: 1,
          },
        },
        timings: {
          blocked: 1,
          dns: 2,
          connect: 3,
          send: 1,
          wait: 50,
          receive: 10,
          ssl: 2,
          _extra: slot('t'),
        },
      },
      {
        startedDateTime: '2026-12-01T10:00:03.500+01:00',
        time: 40,
        request: {
          method: slot('PURGE'),
          url: `http://${slot('host')}:${8080}/${slot('file')}.js`,
          httpVersion: slot('HTTP/9'),
          cookies: [],
          headers: [],
          queryString: [],
          headersSize: -1,
          bodySize: 0,
        },
        response: {
          status: 404,
          statusText: slot('Not here'),
          httpVersion: 'h2',
          cookies: [],
          headers: [{ name: 'Content-Type', value: slot('text/x-secret') }],
          content: { size: 0, mimeType: slot('x/y'), text: slot('plain secret text') },
          redirectURL: '',
          headersSize: -1,
          bodySize: 0,
        },
        cache: {},
        timings: { send: 0, wait: 1, receive: 0 },
      },
    ],
  },
});

export function plain(): unknown {
  return session((original) => original);
}

/** Every place where the template asks for a text, in order. */
export function slots(): readonly string[] {
  const found: string[] = [];
  session((original) => {
    found.push(original);
    return original;
  });
  return found;
}

export type Change = 'replace' | 'prefix' | 'suffix' | 'inside';

/** The template with one text changed to carry a marker, in one of four ways. */
export function planted(index: number, marker: string, change: Change): unknown {
  let seen = -1;
  return session((original) => {
    seen += 1;
    if (seen !== index) {
      return original;
    }
    switch (change) {
      case 'replace':
        return marker;
      case 'prefix':
        return `${marker}${original}`;
      case 'suffix':
        return `${original}${marker}`;
      default:
        return `${original.slice(0, Math.ceil(original.length / 2))}${marker}${original.slice(Math.ceil(original.length / 2))}`;
    }
  });
}

/** Every text of a marker as it could be written in a file. */
export function forms(marker: string): readonly string[] {
  const bytes = new TextEncoder().encode(marker);
  const out = new Set<string>([
    marker,
    marker.toLowerCase(),
    marker.toUpperCase(),
    encodeURIComponent(marker),
  ]);
  for (const shift of [0, 1, 2]) {
    const padded = new Uint8Array(shift + bytes.length);
    padded.set(bytes, shift);
    const text = btoa(String.fromCharCode(...padded));
    out.add(text.slice(Math.ceil((shift * 4) / 3), text.length - 4));
  }
  out.add([...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
  out.add(
    [...marker].map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
  );
  out.add([...marker].map((char) => `${char}\u0000`).join(''));
  out.add([...marker].map((char) => `\u0000${char}`).join(''));
  out.add([...marker].map((char) => `%${char.charCodeAt(0).toString(16)}`).join(''));
  return [...out];
}

type OutHeader = { name: string; value: string };

export type OutEntry = {
  startedDateTime: string;
  request: {
    url: string;
    method: string;
    headers: OutHeader[];
    queryString: OutHeader[];
    postData?: { text?: string; mimeType: string };
  };
  response: {
    status: number;
    statusText: string;
    _error?: string;
    headers: OutHeader[];
    redirectURL: string;
    content: { text?: string; mimeType: string };
  };
};

export type Out = { log: { entries: OutEntry[] } };

function isOut(value: unknown): value is Out {
  return typeof value === 'object' && value !== null && 'log' in value;
}

/** Reads the output of a run as the shape that the tests look at. */
export function parsed(text: string): Out {
  const value: unknown = JSON.parse(text);
  if (!isOut(value)) {
    throw new Error('not a HAR file');
  }
  return value;
}

/** The first request of the output of a run. */
export function first(text: string): OutEntry {
  const entry = parsed(text).log.entries[0];
  if (entry === undefined) {
    throw new Error('the output has no requests');
  }
  return entry;
}
