import { cleanHost, cleanOrigin, cleanPath, cleanUrl, nameOut } from './address.ts';
import type { Context } from './context.ts';
import { roundUp } from './sizes.ts';

const list = (text: string): ReadonlySet<string> =>
  new Set(text.split(/\s+/).filter((word) => word !== ''));

const knownNames = list(`
accept accept-charset accept-encoding accept-language accept-ranges access-control-allow-credentials
access-control-allow-headers access-control-allow-methods access-control-allow-origin
access-control-expose-headers access-control-max-age access-control-request-headers
access-control-request-method age allow alt-svc authorization cache-control clear-site-data connection
content-disposition content-encoding content-language content-length content-location content-range
content-security-policy content-security-policy-report-only content-type cookie cross-origin-embedder-policy
cross-origin-opener-policy cross-origin-resource-policy date dnt early-data etag expect expires
forwarded from host if-match if-modified-since if-none-match if-range if-unmodified-since keep-alive
last-modified link location max-forwards origin pragma priority proxy-authenticate proxy-authorization
proxy-connection range referer referrer-policy refresh retry-after sec-ch-ua sec-ch-ua-mobile
sec-ch-ua-platform sec-fetch-dest sec-fetch-mode sec-fetch-site sec-fetch-user sec-gpc
sec-websocket-accept sec-websocket-extensions sec-websocket-key sec-websocket-protocol sec-websocket-version
server server-timing set-cookie strict-transport-security te timing-allow-origin trailer transfer-encoding
upgrade upgrade-insecure-requests user-agent vary via warning www-authenticate x-content-type-options
x-dns-prefetch-control x-forwarded-for x-forwarded-host x-forwarded-proto x-frame-options x-powered-by
x-request-id x-requested-with x-xss-protection :authority :method :path :scheme :status
`);

const mediaTypes = list(`
application/json application/xml application/javascript application/x-javascript application/ecmascript
application/x-www-form-urlencoded application/octet-stream application/pdf application/zip application/gzip
application/wasm application/manifest+json application/ld+json application/xhtml+xml application/rss+xml
application/atom+xml application/x-protobuf application/grpc application/grpc-web application/graphql
application/problem+json application/x-ndjson unknown/unknown application/font-woff application/font-woff2
application/vnd.ms-fontobject application/x-font-ttf application/x-shockwave-flash application/csp-report
multipart/form-data multipart/mixed multipart/byteranges text/html text/plain text/css text/csv text/xml
text/javascript text/event-stream text/markdown text/calendar text/vtt image/png image/jpeg image/gif
image/webp image/avif image/svg+xml image/x-icon image/vnd.microsoft.icon image/bmp image/tiff video/mp4
video/webm video/ogg video/mpeg video/quicktime audio/mpeg audio/ogg audio/wav audio/webm audio/mp4
audio/aac audio/flac font/woff font/woff2 font/ttf font/otf
`);

const charsets = list(
  'utf-8 utf8 us-ascii iso-8859-1 iso-8859-15 windows-1252 utf-16 utf-16le utf-16be',
);
const wordsOfConnection = list('close keep-alive upgrade');
const encodings = list('gzip deflate br zstd identity compress chunked x-gzip');
const methods = list('get post put delete patch head options connect trace');
const cacheDirectives = list(
  'no-cache no-store no-transform public private must-revalidate proxy-revalidate immutable only-if-cached stale-while-revalidate stale-if-error max-age s-maxage max-stale min-fresh must-understand',
);
const fetchValues = list(
  'same-origin same-site cross-site none cors navigate no-cors websocket same-origin document iframe image script style font empty audio video worker serviceworker manifest object embed report track xslt frame ?1 ?0',
);
const policies = list(
  'no-referrer no-referrer-when-downgrade origin origin-when-cross-origin same-origin strict-origin strict-origin-when-cross-origin unsafe-url same-origin-allow-popups require-corp credentialless unsafe-none cross-origin',
);
const authSchemes = list(
  'bearer basic digest negotiate ntlm hoba mutual oauth scram-sha-256 aws4-hmac-sha256',
);
const sameSite = list('lax strict none');
const dispositions = list('inline attachment form-data');
const pragma = list('no-cache');
const frameOptions = list('deny sameorigin');
const upgradeValues = list('websocket h2c h2 http/1.1 tls/1.2 tls/1.3');
const websocketExtensions = list(
  'permessage-deflate client_max_window_bits server_no_context_takeover client_no_context_takeover',
);
const trailerValues = list('trailers');

type Policy = (cx: Context, value: string) => string | undefined;

const digits = /^\d{1,11}$/;

function size(_: Context, value: string): string | undefined {
  return digits.test(value.trim()) ? String(roundUp(Number(value.trim()))) : undefined;
}

function number(_: Context, value: string): string | undefined {
  return digits.test(value.trim()) ? value.trim() : undefined;
}

/** A list of words of which every one has to be known. A word that is not known becomes a label of its own. */
function words(allowed: ReadonlySet<string>, separator = ','): Policy {
  return (cx, value) =>
    value
      .split(separator)
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .map((part) => {
        const [word = '', ...parameters] = part.split(';').map((piece) => piece.trim());
        const lower = word.toLowerCase();
        const weight =
          parameters.length === 1 && /^q=(0|1)(\.\d{1,3})?$/.test(parameters[0] ?? '')
            ? `;${parameters[0]}`
            : '';
        if (parameters.length > 0 && weight === '') {
          return cx.hide(part, 'angle', 'header values');
        }
        return allowed.has(lower) || (cx.check && cx.isLabel(word, 'angle'))
          ? `${lower}${weight}`
          : cx.hide(part, 'angle', 'header values');
      })
      .join(separator === ',' ? ', ' : `${separator} `);
}

function media(cx: Context, raw: string): string {
  const [first = '', ...parameters] = raw.split(';').map((piece) => piece.trim());
  const type = first.toLowerCase();
  let shown: string;
  if (mediaTypes.has(type)) {
    shown = type;
  } else {
    const suffix = /^(application|text)\/(.+)\+(json|xml)$/.exec(type);
    const labelled = /^(application|text)\/(v[1-9]\d{0,8})\+(json|xml)$/.exec(type);
    if (cx.check && labelled !== null) {
      shown = type;
    } else if (suffix !== null) {
      shown = `${suffix[1]}/${cx.hide(suffix[2] ?? '', 'plain', 'header values')}+${suffix[3]}`;
    } else {
      return cx.hide(raw, 'angle', 'header values');
    }
  }
  const charset = parameters
    .map((piece) => /^charset=("?)([A-Za-z0-9_-]+)\1$/i.exec(piece)?.[2]?.toLowerCase())
    .find((value) => value !== undefined);
  return charset !== undefined && charsets.has(charset) ? `${shown}; charset=${charset}` : shown;
}

function contentType(cx: Context, value: string): string | undefined {
  return media(cx, value);
}

/** The type of a body as the HAR writes it, for the field that holds only a media type. */
export function mediaOut(cx: Context, value: string): string {
  const out = media(cx, value);
  return cx.isLabel(out, 'angle') ? 'unknown/unknown' : out;
}

function accept(cx: Context, value: string): string | undefined {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      if (cx.check && cx.isLabel(part, 'angle')) {
        return part;
      }
      const [type = '', ...rest] = part.split(';').map((piece) => piece.trim());
      const lower = type.toLowerCase();
      const weight =
        rest.length === 1 && /^q=(0|1)(\.\d{1,3})?$/.test(rest[0] ?? '') ? `;${rest[0]}` : '';
      const known =
        lower === '*/*' ||
        (/^[a-z]+\/\*$/.test(lower) &&
          ['application', 'text', 'image', 'video', 'audio', 'font'].includes(
            lower.split('/')[0] ?? '',
          )) ||
        mediaTypes.has(lower);
      return known && (rest.length === 0 || weight !== '')
        ? `${lower}${weight}`
        : cx.hide(part, 'angle', 'header values');
    })
    .join(', ');
}

function cacheControl(cx: Context, value: string): string | undefined {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      if (cx.check && cx.isLabel(part, 'angle')) {
        return part;
      }
      const [name = '', argument] = part.split('=');
      const lower = name.toLowerCase();
      const fine = cacheDirectives.has(lower) && (argument === undefined || digits.test(argument));
      return fine
        ? argument === undefined
          ? lower
          : `${lower}=${argument}`
        : cx.hide(part, 'angle', 'header values');
    })
    .join(', ');
}

function transport(_: Context, value: string): string | undefined {
  const found = /^max-age=(\d{1,11})((?:\s*;\s*(?:includeSubDomains|preload))*)$/i.exec(
    value.trim(),
  );
  if (found === null) {
    return undefined;
  }
  const flags = (found[2] ?? '')
    .split(';')
    .map((flag) => flag.trim())
    .filter((flag) => flag !== '');
  return [`max-age=${found[1]}`, ...flags].join('; ');
}

function single(allowed: ReadonlySet<string>): Policy {
  return (_, value) =>
    allowed.has(value.trim().toLowerCase()) ? value.trim().toLowerCase() : undefined;
}

function origin(cx: Context, value: string): string | undefined {
  return cleanOrigin(cx, value.trim());
}

function address(cx: Context, value: string): string | undefined {
  const before = cx.place;
  cx.place = `address in a ${before}`;
  const url = cleanUrl(cx, value.trim()).url;
  cx.place = before;
  return url;
}

function host(cx: Context, value: string): string | undefined {
  const { host: name, port } = splitAuthority(value.trim());
  return `${cleanHost(cx, name)}${port}`;
}

function splitAuthority(text: string): { readonly host: string; readonly port: string } {
  const bracket = text.startsWith('[') ? text.indexOf(']') + 1 : 0;
  const colon = text.indexOf(':');
  const end = bracket > 0 ? bracket : colon < 0 ? text.length : colon;
  const digitsOnly = /^:(\d{1,5})$/.exec(text.slice(end))?.[1];
  return {
    host: text.slice(0, end),
    port: digitsOnly !== undefined && Number(digitsOnly) <= 65535 ? `:${Number(digitsOnly)}` : '',
  };
}

function disposition(_: Context, value: string): string | undefined {
  const [first = ''] = value.split(';');
  const kind = first.trim().toLowerCase();
  return dispositions.has(kind) ? kind : undefined;
}

function authorization(cx: Context, value: string): string | undefined {
  const [scheme = '', ...rest] = value.trim().split(/\s+/);
  if (authSchemes.has(scheme.toLowerCase())) {
    return rest.length === 0
      ? scheme.toLowerCase()
      : `${scheme.toLowerCase()} ${cx.hide(rest.join(' '), 'angle', 'header values')}`;
  }
  return undefined;
}

const names = words(new Set([...knownNames, '*']));

function split(text: string): readonly string[] {
  return text
    .split(';')
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '');
}

/** Name and value of a cookie: a name that is written like a name in code stays, the value is always a label. */
function cookiePair(cx: Context, piece: string, record: boolean): string {
  const equals = piece.indexOf('=');
  const name = equals < 0 ? piece : piece.slice(0, equals);
  const value = equals < 0 ? '' : piece.slice(equals + 1);
  if (equals < 0) {
    return cx.hide(piece, 'angle', 'cookie values');
  }
  const known = nameOut(cx, name, 'angle');
  const label = cx.isLabel(known, 'angle') ? cx.last : 0;
  const shown =
    cx.check && cx.isLabel(value, 'angle') ? value : cx.hide(value, 'angle', 'cookie values');
  if (record && !cx.check) {
    cx.field('cookie', known, label);
  }
  return `${known}=${shown}`;
}

function cookie(cx: Context, value: string): string | undefined {
  return split(value)
    .map((piece) => cookiePair(cx, piece, true))
    .join('; ');
}

function setCookie(cx: Context, value: string): string | undefined {
  const [first = '', ...attributes] = split(value);
  const out = [cookiePair(cx, first, true)];
  for (const attribute of attributes) {
    const equals = attribute.indexOf('=');
    const key = (equals < 0 ? attribute : attribute.slice(0, equals)).trim().toLowerCase();
    const argument = equals < 0 ? '' : attribute.slice(equals + 1).trim();
    if (equals < 0 && (key === 'secure' || key === 'httponly' || key === 'partitioned')) {
      out.push(key === 'httponly' ? 'HttpOnly' : key === 'secure' ? 'Secure' : 'Partitioned');
    } else if (key === 'samesite' && sameSite.has(argument.toLowerCase())) {
      out.push(`SameSite=${argument.charAt(0).toUpperCase()}${argument.slice(1).toLowerCase()}`);
    } else if (key === 'max-age' && digits.test(argument)) {
      out.push(`Max-Age=${argument}`);
    } else if (key === 'path') {
      out.push(`Path=${cleanPath(cx, argument)}`);
    } else if (key === 'domain') {
      out.push(
        `Domain=${argument.startsWith('.') ? '.' : ''}${cleanHost(cx, argument.replace(/^\./, ''))}`,
      );
    } else {
      cx.count('removed:cookie attributes');
    }
  }
  return out.join('; ');
}

const table = new Map<string, Policy>([
  ['content-type', contentType],
  ['accept', accept],
  ['content-length', size],
  ['age', number],
  ['access-control-max-age', number],
  ['sec-websocket-version', number],
  ['upgrade-insecure-requests', single(list('1'))],
  ['cache-control', cacheControl],
  ['pragma', single(pragma)],
  ['accept-encoding', words(encodings)],
  ['content-encoding', words(encodings)],
  ['transfer-encoding', words(encodings)],
  ['accept-ranges', words(list('bytes none'))],
  ['connection', words(wordsOfConnection)],
  ['vary', names],
  ['te', words(list('trailers deflate gzip'))],
  ['trailer', words(trailerValues)],
  ['upgrade', words(upgradeValues)],
  ['strict-transport-security', transport],
  ['x-content-type-options', single(list('nosniff'))],
  ['x-frame-options', single(frameOptions)],
  ['x-xss-protection', single(list('0 1 1;mode=block'))],
  ['referrer-policy', words(policies)],
  ['cross-origin-opener-policy', single(policies)],
  ['cross-origin-embedder-policy', single(policies)],
  ['cross-origin-resource-policy', single(policies)],
  ['sec-fetch-site', single(fetchValues)],
  ['sec-fetch-mode', single(fetchValues)],
  ['sec-fetch-dest', single(fetchValues)],
  ['sec-fetch-user', single(fetchValues)],
  ['sec-gpc', single(list('1'))],
  ['dnt', single(list('0 1'))],
  ['access-control-allow-credentials', single(list('true'))],
  ['access-control-allow-methods', words(methods)],
  ['access-control-request-method', words(methods)],
  ['access-control-allow-headers', names],
  ['access-control-request-headers', names],
  ['access-control-expose-headers', names],
  ['access-control-allow-origin', origin],
  ['origin', origin],
  ['referer', address],
  ['location', address],
  ['content-location', address],
  ['host', host],
  [':authority', host],
  [':path', address],
  [':scheme', single(list('http https'))],
  [':method', single(methods)],
  [':status', number],
  ['content-disposition', disposition],
  ['authorization', authorization],
  ['proxy-authorization', authorization],
  ['sec-websocket-extensions', words(websocketExtensions, ';')],
  ['cookie', cookie],
  ['set-cookie', setCookie],
]);

export type Header = { readonly name: string; readonly value: string };

/** Keeps a name that is known, with a value only where the value can be told to be harmless. */
export function cleanHeader(cx: Context, rawName: string, rawValue: string): Header {
  const lower = rawName.trim().toLowerCase();
  cx.offer('header', lower, rawValue);
  if (cx.keepsHeader(lower, rawValue) && /^:?[a-z0-9_-]{1,64}$/.test(lower)) {
    cx.count('choice:header values');
    return { name: lower, value: rawValue };
  }
  const known = knownNames.has(lower);
  const name = known
    ? lower
    : cx.check && /^x-v[1-9]\d{0,8}$/.test(lower)
      ? lower
      : `x-${cx.hide(rawName.trim(), 'plain', 'header names')}`;
  const nameLabel = known ? 0 : cx.last;
  const policy = known ? table.get(lower) : undefined;
  const shown = policy?.(cx, rawValue);
  if (shown !== undefined) {
    cx.count('kept:header values');
    return { name, value: shown };
  }
  if (cx.check && cx.isLabel(rawValue, 'angle')) {
    return { name, value: rawValue };
  }
  if (!cx.check) {
    cx.field('header', name, nameLabel);
  }
  return { name, value: cx.hide(rawValue, 'angle', 'header values') };
}
