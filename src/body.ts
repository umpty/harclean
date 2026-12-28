import type { Context } from './context.ts';
import { isKnownName } from './words.ts';

const maxKeys = 60;
const maxShapes = 6;
const maxDepth = 12;
const maxOutput = 262_144;

/** How long a text is, in steps, so that its exact length stays unknown. */
function steps(length: number): string {
  if (length === 0) {
    return '0';
  }
  let bound = 8;
  while (bound < length) {
    bound *= 2;
  }
  return `<=${bound}`;
}

const leaf = /^(string\((0|<=\d+)\)|number|boolean|(file|bytes)\((0|<=\d+)\))$/;

function stringShape(length: number): string {
  return `string(${steps(length)})`;
}

class Budget {
  left = maxOutput;
}

function key(cx: Context, name: string): string {
  if (isKnownName(name) || (cx.check && cx.isLabel(name, 'angle'))) {
    return name;
  }
  return cx.hide(name, 'angle', 'names in bodies');
}

function shapeOf(cx: Context, value: unknown, depth: number, budget: Budget): string {
  budget.left -= 8;
  if (budget.left < 0) {
    return '"truncated"';
  }
  if (value === null) {
    cx.count('shaped:values in bodies');
    return 'null';
  }
  if (typeof value === 'boolean') {
    cx.count('shaped:values in bodies');
    return '"boolean"';
  }
  if (typeof value === 'number') {
    cx.count('shaped:values in bodies');
    return '"number"';
  }
  if (typeof value === 'string') {
    cx.count('shaped:values in bodies');
    return JSON.stringify(stringShape(value.length));
  }
  if (depth >= maxDepth) {
    return '"deep"';
  }
  if (Array.isArray(value)) {
    const shapes = new Set<string>();
    for (const item of value) {
      if (shapes.size >= maxShapes) {
        shapes.add('"more"');
        break;
      }
      shapes.add(shapeOf(cx, item, depth + 1, budget));
    }
    return `[${[...shapes].join(',')}]`;
  }
  if (typeof value === 'object') {
    const parts: string[] = [];
    let seen = 0;
    for (const [name, inner] of Object.entries(value)) {
      if (seen >= maxKeys) {
        parts.push(`"<more>":"keys"`);
        break;
      }
      seen += 1;
      const shown = JSON.stringify(key(cx, name));
      budget.left -= shown.length;
      parts.push(`${shown}:${shapeOf(cx, inner, depth + 1, budget)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return '"unknown"';
}

function decodeBase64(text: string): string | undefined {
  try {
    const binary = atob(text);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function plainDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

function formShape(cx: Context, text: string): string {
  return text
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const equals = part.indexOf('=');
      const name = plainDecode(equals < 0 ? part : part.slice(0, equals));
      const value = plainDecode(equals < 0 ? '' : part.slice(equals + 1));
      cx.count('shaped:values in bodies');
      const kind = /^-?\d+(\.\d+)?$/.test(value)
        ? 'number'
        : value === 'true' || value === 'false'
          ? 'boolean'
          : stringShape(value.length);
      return `${key(cx, name)}=${kind}`;
    })
    .join('&');
}

function boundaryOf(mime: string): string | undefined {
  return /boundary=(?:"([^"]{1,200})"|([^;\s]{1,200}))/i
    .exec(mime)
    ?.slice(1, 3)
    .find((part) => part !== undefined);
}

function multipartShape(cx: Context, text: string, mime: string): string | undefined {
  const boundary = boundaryOf(mime);
  if (boundary === undefined) {
    return undefined;
  }
  const parts = text.split(`--${boundary}`).slice(1);
  const out: string[] = [];
  for (const part of parts) {
    if (part.startsWith('--')) {
      break;
    }
    const split = part.indexOf('\r\n\r\n');
    const head = split < 0 ? part : part.slice(0, split);
    const body = split < 0 ? '' : part.slice(split + 4);
    const name = /\bname="([^"]*)"/i.exec(head)?.[1] ?? '';
    const file = /\bfilename=/i.test(head);
    const size = Math.max(body.length - 2, 0);
    cx.count('shaped:values in bodies');
    const shown = file ? `file(${steps(size)})` : stringShape(size);
    out.push(`${JSON.stringify(key(cx, name))}:${JSON.stringify(shown)}`);
    if (out.length >= maxKeys) {
      break;
    }
  }
  return `{${out.join(',')}}`;
}

/** What a text is shaped like. Undefined when it is not of a kind that has a shape. */
export function shapeBody(
  cx: Context,
  mime: string,
  text: string,
  base64: boolean,
): string | undefined {
  const source = base64 ? decodeBase64(text) : text;
  if (source === undefined) {
    return undefined;
  }
  const type = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (type === 'application/x-www-form-urlencoded') {
    return formShape(cx, source);
  }
  if (type === 'multipart/form-data') {
    return multipartShape(cx, source, mime);
  }
  const trimmed = source.trimStart();
  const json =
    /(^|[/+])json$/.test(type) ||
    (['', 'text/plain', 'application/octet-stream'].includes(type) && /^[[{]/.test(trimmed));
  if (!json) {
    return undefined;
  }
  try {
    return shapeOf(cx, JSON.parse(source), 0, new Budget());
  } catch {
    return undefined;
  }
}

function leavesOk(cx: Context, value: unknown, depth: number): boolean {
  if (value === null) {
    return true;
  }
  if (typeof value === 'string') {
    return (
      leaf.test(value) ||
      value === 'truncated' ||
      value === 'deep' ||
      value === 'more' ||
      value === 'keys' ||
      value === 'unknown'
    );
  }
  if (Array.isArray(value)) {
    return depth < 40 && value.every((item) => leavesOk(cx, item, depth + 1));
  }
  if (typeof value === 'object') {
    return (
      depth < 40 &&
      Object.entries(value).every(
        ([name, inner]) =>
          (isKnownName(name) || cx.isLabel(name, 'angle') || name === '<more>') &&
          leavesOk(cx, inner, depth + 1),
      )
    );
  }
  return false;
}

/** Whether a body text in the output is made only of shapes. Used when the output is read again. */
export function isShape(cx: Context, text: string): boolean {
  if (/^[^{[]*=/.test(text) && !/^[{[]/.test(text)) {
    return text.split('&').every((part) => {
      const equals = part.indexOf('=');
      const name = part.slice(0, equals);
      return (
        equals > 0 &&
        (isKnownName(name) || cx.isLabel(name, 'angle')) &&
        leaf.test(part.slice(equals + 1))
      );
    });
  }
  try {
    return leavesOk(cx, JSON.parse(text), 0);
  } catch {
    return false;
  }
}
