import type { Context } from './context.ts';
import { isKnownExtension, isKnownHostWord, isKnownName, isKnownSegment } from './words.ts';

const suffixes: ReadonlySet<string> = new Set(
  `com org net edu gov mil int info biz io co dev app ai me tv cc us uk de nl fr es it se no dk fi be ch at pl cz pt ie gr hu ro bg ru ua tr il ae in cn jp kr sg hk tw au nz ca mx br ar cl za ng ke eu asia xyz online site tech cloud page link store shop blog news test example invalid localhost co.uk org.uk ac.uk gov.uk com.au net.au org.au co.nz co.jp co.kr co.in com.br com.mx com.tr com.cn com.hk com.sg co.za`.split(
    ' ',
  ),
);

const domains: ReadonlySet<string> = new Set(
  `example.com example.org example.net google.com googleapis.com gstatic.com googletagmanager.com google-analytics.com googleusercontent.com doubleclick.net cloudflare.com cloudflare.net jsdelivr.net unpkg.com cdnjs.com fastly.net akamaized.net akamaihd.net amazonaws.com cloudfront.net facebook.com facebook.net fbcdn.net twitter.com twimg.com youtube.com ytimg.com github.com githubusercontent.com github.io microsoft.com live.com office.com azureedge.net bing.com apple.com icloud.com mozilla.org mozilla.net wikipedia.org wikimedia.org stripe.com paypal.com sentry.io segment.io hotjar.com intercom.io zendesk.com typekit.net bootstrapcdn.com fontawesome.com gravatar.com wp.com`.split(
    ' ',
  ),
);

const schemes: ReadonlySet<string> = new Set(['http', 'https', 'ws', 'wss']);
const otherSchemes: ReadonlySet<string> = new Set([
  'data',
  'blob',
  'about',
  'file',
  'chrome',
  'chrome-extension',
  'moz-extension',
  'ftp',
]);
const plainValues: ReadonlySet<string> = new Set(['true', 'false', '0', '1', 'asc', 'desc']);
const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const urlPattern = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/s;
const opaquePattern = /^([A-Za-z][A-Za-z0-9+.-]*):/;

function labelOrWord(cx: Context, label: string): string {
  return isKnownHostWord(label) || (cx.check && cx.isLabel(label, 'plain'))
    ? label
    : cx.hide(label, 'plain', 'host names');
}

/** The address of a machine: its harmless words and its ending stay, the rest becomes a label. */
export function cleanHost(cx: Context, raw: string): string {
  const host = raw.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return host;
  }
  if (cx.check && cx.isLabel(host, 'plain')) {
    return host;
  }
  if (ipv4.test(host) || host.startsWith('[') || host.includes(':')) {
    cx.count('detail:network addresses');
    return cx.hide(host, 'plain', 'host names');
  }
  const labels = host.split('.');
  const ending =
    [2, 1].find((size) => labels.length > size && suffixes.has(labels.slice(-size).join('.'))) ?? 0;
  if (ending === 0) {
    return labels.map((label) => labelOrWord(cx, label)).join('.');
  }
  const suffix = labels.slice(-ending);
  const name = labels[labels.length - ending - 1] ?? '';
  const front = labels.slice(0, labels.length - ending - 1).map((label) => labelOrWord(cx, label));
  const registrable = domains.has(`${name}.${suffix.join('.')}`)
    ? name
    : cx.hide(name, 'plain', 'host names');
  return [...front, registrable, ...suffix].join('.');
}

function cleanSegment(cx: Context, segment: string): string {
  if (segment === '' || segment === '.' || segment === '..' || isKnownSegment(segment)) {
    return segment;
  }
  if (cx.check && cx.isLabel(segment, 'curly')) {
    return segment;
  }
  const dot = segment.lastIndexOf('.');
  if (dot > 0) {
    const extension = segment.slice(dot + 1);
    if (isKnownExtension(extension)) {
      const base = segment.slice(0, dot);
      const first =
        isKnownSegment(base) || (cx.check && cx.isLabel(base, 'curly'))
          ? base
          : cx.hide(base, 'curly', 'path parts');
      return `${first}.${extension}`;
    }
  }
  return cx.hide(segment, 'curly', 'path parts');
}

export function cleanPath(cx: Context, raw: string): string {
  return raw
    .split('/')
    .map((segment) => cleanSegment(cx, segment))
    .join('/');
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

export type Pair = { readonly name: string; readonly value: string };

function cleanName(cx: Context, name: string, form: 'curly' | 'angle'): string {
  if (isKnownName(name) || (cx.check && cx.isLabel(name, form))) {
    return name;
  }
  return cx.hide(name, form, 'names');
}

/** A name that is written like a name in code stays, any other becomes a label. */
export function nameOut(cx: Context, name: string, form: 'curly' | 'angle'): string {
  return cleanName(cx, name, form);
}

function cleanPair(cx: Context, raw: string): Pair {
  const equals = raw.indexOf('=');
  const rawName = equals < 0 ? raw : raw.slice(0, equals);
  const rawValue = equals < 0 ? '' : raw.slice(equals + 1);
  const original = decoded(rawName);
  cx.offer('query', original, decoded(rawValue));
  if (cx.keepsQuery(original, decoded(rawValue))) {
    cx.count('choice:query values');
    return { name: rawName, value: rawValue };
  }
  const known = isKnownName(original);
  const name = cleanName(cx, original, 'curly');
  const label = known ? 0 : cx.last;
  const value = decoded(rawValue);
  if (value === '' || plainValues.has(value) || (cx.check && cx.isLabel(value, 'curly'))) {
    return { name, value };
  }
  if (!cx.check) {
    cx.field('query', known ? original : name, label);
  }
  return { name, value: cx.hide(value, 'curly', 'query values') };
}

function cleanQuery(cx: Context, raw: string | undefined): readonly Pair[] {
  if (raw === undefined || raw === '') {
    return [];
  }
  return raw
    .split('&')
    .filter((part) => part !== '')
    .map((part) => cleanPair(cx, part));
}

export type CleanUrl = { readonly url: string; readonly query: readonly Pair[] };

/** Rebuilds an address from what is known to be harmless. */
export function cleanUrl(cx: Context, raw: string): CleanUrl {
  const found = urlPattern.exec(raw);
  if (found === null) {
    if (raw.startsWith('/')) {
      const [path = '', query] = raw.split(/\?(.*)/s, 2);
      const front = cleanPath(cx, path.split('#')[0] ?? '');
      const pairs = cleanQuery(cx, query?.split('#')[0]);
      return { url: `${front}${pairs.length > 0 ? `?${join(pairs)}` : ''}`, query: pairs };
    }
    const opaque = opaquePattern.exec(raw);
    const scheme = opaque?.[1]?.toLowerCase();
    if (scheme !== undefined && otherSchemes.has(scheme)) {
      return {
        url: `${scheme}:${cx.hide(raw.slice(scheme.length + 1), 'curly', 'path parts')}`,
        query: [],
      };
    }
    return { url: cx.hide(raw, 'curly', 'path parts'), query: [] };
  }
  const [, rawScheme = '', authority = '', path = '', query] = found;
  const scheme = rawScheme.toLowerCase();
  if (!schemes.has(scheme)) {
    return {
      url: `${otherSchemes.has(scheme) ? scheme : 'unknown'}://${cx.hide(authority + path, 'plain', 'host names')}`,
      query: [],
    };
  }
  const at = authority.lastIndexOf('@');
  if (at >= 0) {
    cx.count('removed:names and passwords in addresses');
  }
  const { host, port } = splitHost(authority.slice(at + 1));
  const front = `${scheme}://${cleanHost(cx, host)}${port}${cleanPath(cx, path)}`;
  const pairs = cleanQuery(cx, query);
  const text = `${front}${pairs.length > 0 ? `?${join(pairs)}` : ''}`;
  return { url: text, query: pairs };
}

function splitHost(text: string): { readonly host: string; readonly port: string } {
  const bracket = text.startsWith('[') ? text.indexOf(']') + 1 : 0;
  const colon = text.indexOf(':');
  const hostEnd = bracket > 0 ? bracket : colon < 0 ? text.length : colon;
  const digits = /^:(\d{1,5})$/.exec(text.slice(hostEnd))?.[1];
  return {
    host: text.slice(0, hostEnd),
    port: digits !== undefined && Number(digits) <= 65535 ? `:${Number(digits)}` : '',
  };
}

function join(pairs: readonly Pair[]): string {
  return pairs.map(({ name, value }) => (value === '' ? name : `${name}=${value}`)).join('&');
}

/** Only the address up to the path, for headers such as Origin. */
export function cleanOrigin(cx: Context, raw: string): string {
  if (raw === 'null' || raw === '*') {
    return raw;
  }
  const clean = cleanUrl(cx, raw);
  const found = /^([a-z]+:\/\/[^/?#]*)/.exec(clean.url);
  return found?.[1] ?? clean.url;
}
