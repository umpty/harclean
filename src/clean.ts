import { cleanUrl, type Pair } from './address.ts';
import { isShape, shapeBody } from './body.ts';
import type { Context } from './context.ts';
import { cleanHeader, type Header, mediaOut } from './headers.ts';
import { HarError, type Json, Oversize, type Schema } from './json.ts';

const scalar: Schema = { scalar: true };
const map = (keys: Readonly<Record<string, Schema>>): ReadonlyMap<string, Schema> =>
  new Map(Object.entries(keys));
const pairs: Schema = { item: { keys: map({ name: scalar, value: scalar }) } };

const request: Schema = {
  keys: map({
    method: scalar,
    url: scalar,
    httpVersion: scalar,
    headers: pairs,
    headersSize: scalar,
    bodySize: scalar,
    postData: { keys: map({ mimeType: scalar, text: scalar }) },
  }),
};

const response: Schema = {
  keys: map({
    status: scalar,
    httpVersion: scalar,
    headers: pairs,
    headersSize: scalar,
    bodySize: scalar,
    redirectURL: scalar,
    _transferSize: scalar,
    content: {
      keys: map({
        size: scalar,
        mimeType: scalar,
        text: scalar,
        encoding: scalar,
        compression: scalar,
      }),
    },
  }),
};

const timingNames = ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'] as const;

/** What the reader keeps of a HAR file. Anything else is read for its syntax and dropped. */
export const schema: Schema = {
  keys: map({
    log: {
      keys: map({
        pages: {
          item: {
            emit: 'page',
            keys: map({
              id: scalar,
              startedDateTime: scalar,
              pageTimings: { keys: map({ onContentLoad: scalar, onLoad: scalar }) },
            }),
          },
        },
        entries: {
          item: {
            emit: 'entry',
            keys: map({
              pageref: scalar,
              startedDateTime: scalar,
              time: scalar,
              connection: scalar,
              _resourceType: scalar,
              _priority: scalar,
              request,
              response,
              timings: { keys: map(Object.fromEntries(timingNames.map((name) => [name, scalar]))) },
            }),
          },
        },
      }),
    },
  }),
};

const droppedKinds: ReadonlyMap<string, string> = new Map([
  ['cookies', 'cookie lists'],
  ['serverIPAddress', 'server addresses'],
  ['_webSocketMessages', 'websocket messages'],
  ['comment', 'comments'],
  ['_initiator', 'initiators'],
  ['_securityDetails', 'security details'],
  ['_securityState', 'security details'],
  ['title', 'page titles'],
  ['browser', 'browser names'],
  ['creator', 'tool names'],
]);

const quiet: ReadonlySet<string> = new Set(['queryString', 'cache', 'version', 'statusText']);

/** Counts what the reader dropped, by the kinds that are known, and never by name. */
export function countDropped(cx: Context, key: string | undefined): void {
  if (key !== undefined && quiet.has(key)) {
    return;
  }
  cx.count(
    `removed:${(key === undefined ? undefined : droppedKinds.get(key)) ?? 'fields with unknown names'}`,
  );
}

const statusTexts: ReadonlyMap<number, string> = new Map([
  [100, 'Continue'],
  [101, 'Switching Protocols'],
  [200, 'OK'],
  [201, 'Created'],
  [202, 'Accepted'],
  [204, 'No Content'],
  [206, 'Partial Content'],
  [301, 'Moved Permanently'],
  [302, 'Found'],
  [303, 'See Other'],
  [304, 'Not Modified'],
  [307, 'Temporary Redirect'],
  [308, 'Permanent Redirect'],
  [400, 'Bad Request'],
  [401, 'Unauthorized'],
  [403, 'Forbidden'],
  [404, 'Not Found'],
  [405, 'Method Not Allowed'],
  [408, 'Request Timeout'],
  [409, 'Conflict'],
  [410, 'Gone'],
  [413, 'Payload Too Large'],
  [415, 'Unsupported Media Type'],
  [418, "I'm a teapot"],
  [422, 'Unprocessable Entity'],
  [429, 'Too Many Requests'],
  [500, 'Internal Server Error'],
  [501, 'Not Implemented'],
  [502, 'Bad Gateway'],
  [503, 'Service Unavailable'],
  [504, 'Gateway Timeout'],
]);

const versions: ReadonlySet<string> = new Set([
  'HTTP/1.0',
  'HTTP/1.1',
  'HTTP/2',
  'HTTP/2.0',
  'HTTP/3',
  'h2',
  'h2c',
  'h3',
  'http/1.0',
  'http/1.1',
  'http/2.0',
  'http/2',
  'spdy/3.1',
]);
const methods: ReadonlySet<string> = new Set([
  'OTHER',
  'GET',
  'POST',
  'PUT',
  'DELETE',
  'PATCH',
  'HEAD',
  'OPTIONS',
  'CONNECT',
  'TRACE',
]);
const resourceTypes: ReadonlySet<string> = new Set([
  'document',
  'stylesheet',
  'script',
  'image',
  'font',
  'xhr',
  'fetch',
  'websocket',
  'media',
  'manifest',
  'texttrack',
  'eventsource',
  'ping',
  'other',
  'preflight',
  'prefetch',
  'signedexchange',
  'cspviolationreport',
]);
const priorities: ReadonlySet<string> = new Set(['VeryLow', 'Low', 'Medium', 'High', 'VeryHigh']);

/** The fixed start of the clock in a file that has only relative times. */
const epoch = Date.UTC(2000, 0, 1);

function map2(value: Json | undefined): ReadonlyMap<string, Json> | undefined {
  return value instanceof Map ? value : undefined;
}

function text(value: Json | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function count(value: Json | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e13
    ? value
    : fallback;
}

function list(value: Json | undefined): readonly Json[] {
  return Array.isArray(value) ? value : [];
}

/** Turns plain data that was read again into the same form that the reader makes. */
export function toJson(value: unknown): Json {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJson(item));
  }
  if (typeof value === 'object') {
    return new Map(Object.entries(value).map(([name, inner]) => [name, toJson(inner)]));
  }
  return null;
}

export class Cleaner {
  private readonly cx: Context;
  private readonly pages = new Map<string, number>();
  private readonly connections = new Map<string, number>();

  constructor(cx: Context) {
    this.cx = cx;
    if (cx.check) {
      cx.origin = epoch;
    }
  }

  private time(value: Json | undefined): string {
    const parsed = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    const valid = Number.isFinite(parsed);
    if (this.cx.choices.realTimes && !this.cx.check) {
      return new Date(valid ? parsed : epoch).toISOString();
    }
    if (this.cx.origin === undefined) {
      this.cx.origin = valid ? parsed : epoch;
    }
    const moved = epoch + (valid ? parsed - this.cx.origin : 0);
    this.cx.count('removed:real dates and time zones');
    return new Date(moved).toISOString();
  }

  private ordinal(
    table: Map<string, number>,
    value: Json | undefined,
    prefix: string,
    pattern: RegExp,
  ): string | undefined {
    const name =
      typeof value === 'number' ? String(value) : typeof value === 'string' ? value : undefined;
    if (name === undefined) {
      return undefined;
    }
    if (this.cx.check) {
      if (pattern.test(name)) {
        return name;
      }
      this.cx.failures += 1;
      return `${prefix}0`;
    }
    const known = table.get(name);
    const number = known ?? table.size + 1;
    table.set(name, number);
    return `${prefix}${number}`;
  }

  page(raw: Json): string {
    const page = map2(raw);
    if (page === undefined) {
      throw new HarError(`page ${this.pages.size + 1} is not an object`);
    }
    const id =
      this.ordinal(this.pages, page.get('id'), 'page_', /^page_[1-9]\d*$/) ??
      `page_${this.pages.size + 1}`;
    const timings = map2(page.get('pageTimings'));
    return JSON.stringify({
      startedDateTime: this.time(page.get('startedDateTime')),
      id,
      title: id.replace('page_', 'Page '),
      pageTimings: {
        onContentLoad: count(timings?.get('onContentLoad'), -1),
        onLoad: count(timings?.get('onLoad'), -1),
      },
    });
  }

  private headers(value: Json | undefined): Header[] {
    const out: Header[] = [];
    for (const item of list(value)) {
      const header = map2(item);
      const name = text(header?.get('name'));
      const content = header?.get('value');
      if (
        name === undefined ||
        (content !== undefined && typeof content !== 'string' && !(content instanceof Oversize))
      ) {
        this.cx.count('removed:headers that could not be read');
        continue;
      }
      out.push(cleanHeader(this.cx, name, typeof content === 'string' ? content : ''));
    }
    return out;
  }

  private body(mimeRaw: string, value: Json | undefined, base64: boolean): string | undefined {
    if (typeof value !== 'string') {
      if (value !== undefined) {
        this.cx.count('removed:bodies of other kinds');
      }
      return undefined;
    }
    if (value === '') {
      return undefined;
    }
    if (this.cx.check) {
      if (!isShape(this.cx, value)) {
        this.cx.failures += 1;
      }
      return value;
    }
    const shape = shapeBody(this.cx, mimeRaw, value, base64);
    if (shape === undefined || shape === '') {
      this.cx.count('removed:bodies of other kinds');
      return undefined;
    }
    return shape;
  }

  /** Builds one clean entry as text. Anything that is not a known, harmless kind of thing is left out. */
  entry(raw: Json): string {
    const number = this.cx.entry + 1;
    const entry = map2(raw);
    const req = map2(entry?.get('request'));
    const res = map2(entry?.get('response'));
    if (entry === undefined || req === undefined || res === undefined) {
      throw new HarError(`entry ${number} has no request or no response`);
    }
    const address = text(req.get('url'));
    if (address === undefined) {
      throw new HarError(`entry ${number} has no address`);
    }
    const url = cleanUrl(this.cx, address);
    const query: Pair[] = [...url.query];
    const method = text(req.get('method'))?.toUpperCase() ?? 'GET';
    const post = map2(req.get('postData'));
    const postMime = text(post?.get('mimeType')) ?? '';
    const postText = post === undefined ? undefined : this.body(postMime, post.get('text'), false);
    const content = map2(res.get('content'));
    const contentMime = text(content?.get('mimeType')) ?? '';
    const contentText =
      content === undefined
        ? undefined
        : this.body(contentMime, content.get('text'), text(content.get('encoding')) === 'base64');
    const status = count(res.get('status'), 0);
    const redirect = text(res.get('redirectURL'));
    const timings = map2(entry.get('timings'));
    const pageref = this.ordinal(this.pages, entry.get('pageref'), 'page_', /^page_[1-9]\d*$/);
    const connection = this.ordinal(this.connections, entry.get('connection'), 'c', /^c[1-9]\d*$/);
    const resourceType = text(entry.get('_resourceType'));
    const priority = text(entry.get('_priority'));
    const transfer = res.get('_transferSize');
    const compression = content?.get('compression');
    const requestVersion = text(req.get('httpVersion'));
    const responseVersion = text(res.get('httpVersion'));
    const time = this.time(entry.get('startedDateTime'));
    return JSON.stringify({
      ...(pageref !== undefined && { pageref }),
      startedDateTime: time,
      time: count(entry.get('time'), 0),
      request: {
        method: methods.has(method) ? method : 'OTHER',
        url: url.url,
        httpVersion:
          requestVersion !== undefined && versions.has(requestVersion) ? requestVersion : 'unknown',
        cookies: [],
        headers: this.headers(req.get('headers')),
        queryString: query,
        ...(post !== undefined && {
          postData: {
            mimeType: mediaOut(this.cx, postMime === '' ? 'unknown/unknown' : postMime),
            ...(postText !== undefined && { text: postText }),
          },
        }),
        headersSize: count(req.get('headersSize'), -1),
        bodySize: count(req.get('bodySize'), -1),
      },
      response: {
        status: status >= 0 && status <= 999 ? Math.trunc(status) : 0,
        statusText: statusTexts.get(status) ?? '',
        httpVersion:
          responseVersion !== undefined && versions.has(responseVersion)
            ? responseVersion
            : 'unknown',
        cookies: [],
        headers: this.headers(res.get('headers')),
        content: {
          size: count(content?.get('size'), -1),
          mimeType: mediaOut(this.cx, contentMime === '' ? 'unknown/unknown' : contentMime),
          ...(compression !== undefined && { compression: count(compression, 0) }),
          ...(contentText !== undefined && { text: contentText }),
        },
        redirectURL:
          redirect === undefined || redirect === '' ? '' : cleanUrl(this.cx, redirect).url,
        headersSize: count(res.get('headersSize'), -1),
        bodySize: count(res.get('bodySize'), -1),
        ...(transfer !== undefined && { _transferSize: count(transfer, -1) }),
      },
      cache: {},
      timings: {
        blocked: count(timings?.get('blocked'), -1),
        dns: count(timings?.get('dns'), -1),
        connect: count(timings?.get('connect'), -1),
        ssl: count(timings?.get('ssl'), -1),
        send: Math.max(count(timings?.get('send'), 0), 0),
        wait: Math.max(count(timings?.get('wait'), 0), 0),
        receive: Math.max(count(timings?.get('receive'), 0), 0),
      },
      ...(connection !== undefined && { connection }),
      ...(resourceType !== undefined &&
        resourceTypes.has(resourceType) && { _resourceType: resourceType }),
      ...(priority !== undefined && priorities.has(priority) && { _priority: priority }),
    });
  }
}
