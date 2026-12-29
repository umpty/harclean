/** A string that was longer than the reader keeps. Only its length is known. */
export class Oversize {
  readonly length: number;

  constructor(length: number) {
    this.length = length;
  }
}

export type Json = null | boolean | number | string | Oversize | Json[] | Map<string, Json>;

/** What to keep of a document. A value that the schema does not name is read for its syntax and dropped. */
export type Schema = {
  readonly keys?: ReadonlyMap<string, Schema>;
  readonly item?: Schema;
  readonly whole?: true;
  readonly scalar?: true;
  readonly emit?: string;
};

export class HarError extends Error {}

export type Limits = {
  readonly maxString: number;
  readonly maxDepth: number;
  readonly maxItems: number;
};

export const defaultLimits: Limits = {
  maxString: 16 * 1024 * 1024,
  maxDepth: 64,
  maxItems: 20_000,
};

type Frame = {
  readonly array: boolean;
  readonly schema: Schema | undefined;
  readonly list: Json[] | undefined;
  readonly map: Map<string, Json> | undefined;
  key: string | undefined;
  state: 'first' | 'value' | 'comma' | 'colon' | 'key';
  count: number;
};

const whole: Schema = { whole: true };
const quote = 34;
// biome-ignore lint/suspicious/noControlCharactersInRegex: JSON forbids these characters in a text
const stringEnd = /["\\\u0000-\u001f]/g;
const numberPattern = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
const numberLimit = 400;
const hex = /^[0-9a-fA-F]$/;

/**
 * Reads JSON in pieces of text without keeping the whole document. Everything that the schema names is
 * built, the rest is only checked. A value with the name `emit` in its schema goes to `onEmit` and is not kept.
 */
export class Reader {
  private readonly rootSchema: Schema;
  private readonly limits: Limits;
  private readonly onEmit: (name: string, value: Json) => void;
  private readonly onSkip: (key: string | undefined) => void;
  private readonly stack: Frame[] = [];
  private root: Json | undefined;
  private rootDone = false;
  private mode: 'grammar' | 'string' | 'escape' | 'unicode' | 'number' | 'literal' = 'grammar';
  private parts: string[] = [];
  private size = 0;
  private oversize = false;
  private unicode = '';
  private word = '';
  private position = 0;
  private begun = false;

  constructor(
    schema: Schema,
    onEmit: (name: string, value: Json) => void,
    onSkip: (key: string | undefined) => void,
    limits: Limits = defaultLimits,
  ) {
    this.limits = limits;
    this.onEmit = onEmit;
    this.onSkip = onSkip;
    this.rootSchema = schema;
  }

  private fail(what: string): never {
    throw new HarError(`not valid JSON at character ${this.position}: ${what}`);
  }

  write(text: string): void {
    let chunk = text;
    if (!this.begun && chunk.length > 0) {
      this.begun = true;
      if (chunk.charCodeAt(0) === 0xfeff) {
        chunk = chunk.slice(1);
        this.position += 1;
      }
    }
    const length = chunk.length;
    let i = 0;
    while (i < length) {
      if (this.mode === 'string') {
        i = this.readString(chunk, i);
        continue;
      }
      const code = chunk.charCodeAt(i);
      switch (this.mode) {
        case 'escape':
          this.escape(chunk.charAt(i));
          i += 1;
          break;
        case 'unicode':
          this.hexDigit(chunk.charAt(i));
          i += 1;
          break;
        case 'number':
          if (
            (code >= 48 && code <= 57) ||
            code === 43 ||
            code === 45 ||
            code === 46 ||
            code === 101 ||
            code === 69
          ) {
            this.word += chunk.charAt(i);
            if (this.word.length > numberLimit) {
              this.fail('number too long');
            }
            i += 1;
          } else {
            this.endNumber();
          }
          break;
        case 'literal':
          if (code >= 97 && code <= 122) {
            this.word += chunk.charAt(i);
            if (this.word.length > 5) {
              this.fail('unknown word');
            }
            i += 1;
          } else {
            this.endLiteral();
          }
          break;
        default:
          this.grammar(code, chunk.charAt(i));
          i += 1;
      }
    }
    this.position += length;
  }

  /** Ends the document. Throws when it is not complete. */
  finish(): Json {
    if (this.mode === 'number') {
      this.endNumber();
    } else if (this.mode === 'literal') {
      this.endLiteral();
    }
    if (
      this.mode !== 'grammar' ||
      this.stack.length > 0 ||
      !this.rootDone ||
      this.root === undefined
    ) {
      this.fail('the file is cut off or not complete');
    }
    return this.root;
  }

  private readString(chunk: string, from: number): number {
    stringEnd.lastIndex = from;
    const found = stringEnd.exec(chunk);
    const to = found === null ? chunk.length : found.index;
    this.add(chunk, from, to);
    if (found === null) {
      return chunk.length;
    }
    const code = chunk.charCodeAt(to);
    if (code === quote) {
      this.mode = 'grammar';
      this.stringDone();
    } else if (code === 92) {
      this.mode = 'escape';
    } else {
      this.position += to;
      this.fail('control character in text');
    }
    return to + 1;
  }

  private add(chunk: string, from: number, to: number): void {
    const count = to - from;
    this.size += count;
    if (this.size > this.limits.maxString) {
      if (!this.oversize) {
        this.oversize = true;
        this.parts = [];
      }
      return;
    }
    if (count > 0) {
      this.parts.push(from === 0 && to === chunk.length ? chunk : chunk.slice(from, to));
    }
  }

  private push(text: string): void {
    this.size += text.length;
    if (this.size > this.limits.maxString) {
      if (!this.oversize) {
        this.oversize = true;
        this.parts = [];
      }
    } else {
      this.parts.push(text);
    }
  }

  private escape(char: string): void {
    const simple: Readonly<Record<string, string>> = {
      '"': '"',
      '\\': '\\',
      '/': '/',
      b: '\b',
      f: '\f',
      n: '\n',
      r: '\r',
      t: '\t',
    };
    if (char === 'u') {
      this.unicode = '';
      this.mode = 'unicode';
      return;
    }
    const value = Object.hasOwn(simple, char) ? simple[char] : undefined;
    if (value === undefined) {
      this.fail('unknown escape');
    }
    this.push(value);
    this.mode = 'string';
  }

  private hexDigit(char: string): void {
    if (!hex.test(char)) {
      this.fail('bad escape');
    }
    this.unicode += char;
    if (this.unicode.length === 4) {
      this.push(String.fromCharCode(Number.parseInt(this.unicode, 16)));
      this.mode = 'string';
    }
  }

  private stringDone(): void {
    const total = this.size;
    const value: Json = this.oversize ? new Oversize(total) : this.parts.join('');
    const asKey = this.top()?.state === 'key';
    this.parts = [];
    this.size = 0;
    this.oversize = false;
    if (asKey) {
      if (typeof value !== 'string') {
        this.fail('a name is too long');
      }
      this.keyDone(value);
      return;
    }
    this.scalar(value);
  }

  private endNumber(): void {
    const word = this.word;
    this.word = '';
    this.mode = 'grammar';
    if (!numberPattern.test(word)) {
      this.fail('bad number');
    }
    this.scalar(Number(word));
  }

  private endLiteral(): void {
    const word = this.word;
    this.word = '';
    this.mode = 'grammar';
    if (word === 'true') {
      this.scalar(true);
    } else if (word === 'false') {
      this.scalar(false);
    } else if (word === 'null') {
      this.scalar(null);
    } else {
      this.fail('unknown word');
    }
  }

  private top(): Frame | undefined {
    return this.stack[this.stack.length - 1];
  }

  private grammar(code: number, char: string): void {
    if (code === 32 || code === 10 || code === 13 || code === 9) {
      return;
    }
    const frame = this.top();
    if (frame === undefined) {
      if (this.rootDone) {
        this.fail('text after the end of the document');
      }
      this.value(code, char);
      return;
    }
    switch (frame.state) {
      case 'comma':
        if (code === 44) {
          frame.state = frame.array ? 'value' : 'key';
        } else if (code === 93 && frame.array) {
          this.close();
        } else if (code === 125 && !frame.array) {
          this.close();
        } else {
          this.fail('expected a comma or the end');
        }
        break;
      case 'colon':
        if (code !== 58) {
          this.fail('expected a colon');
        }
        frame.state = 'value';
        break;
      case 'key':
        if (code === quote) {
          this.mode = 'string';
        } else if (code === 125 && frame.count === 0) {
          this.close();
        } else {
          this.fail('expected a name');
        }
        break;
      case 'first':
        if (code === 93 && frame.array) {
          this.close();
        } else if (code === 125 && !frame.array) {
          this.close();
        } else {
          this.value(code, char);
        }
        break;
      default:
        this.value(code, char);
    }
  }

  private keyDone(key: string): void {
    const frame = this.top();
    if (frame === undefined) {
      return;
    }
    frame.key = key;
    frame.state = 'colon';
  }

  private value(code: number, char: string): void {
    if (code === quote) {
      this.mode = 'string';
    } else if (code === 123 || code === 91) {
      this.open(code === 91);
    } else if (code === 45 || (code >= 48 && code <= 57)) {
      this.word = char;
      this.mode = 'number';
    } else if (code >= 97 && code <= 122) {
      this.word = char;
      this.mode = 'literal';
    } else {
      this.fail('unexpected character');
    }
  }

  /** The schema for the value that comes next, undefined when it is to be dropped. */
  private next(): {
    readonly schema: Schema | undefined;
    readonly counted: boolean;
    readonly key: string | undefined;
  } {
    const frame = this.top();
    if (frame === undefined) {
      return { schema: this.rootSchema, counted: false, key: undefined };
    }
    if (frame.schema === undefined) {
      return { schema: undefined, counted: false, key: undefined };
    }
    if (frame.schema.whole === true) {
      return { schema: whole, counted: false, key: undefined };
    }
    if (frame.array) {
      return { schema: frame.schema.item, counted: true, key: undefined };
    }
    const child = frame.key === undefined ? undefined : frame.schema.keys?.get(frame.key);
    return { schema: child, counted: true, key: frame.key };
  }

  private open(array: boolean): void {
    if (this.stack.length >= this.limits.maxDepth) {
      this.fail('nested too deeply');
    }
    const next = this.next();
    const schema = next.schema?.scalar === true ? undefined : next.schema;
    if (schema === undefined && next.counted) {
      this.onSkip(next.key);
    }
    const keep = schema !== undefined;
    const frame: Frame = {
      array,
      schema,
      list: keep && array ? [] : undefined,
      map: keep && !array ? new Map() : undefined,
      key: undefined,
      state: array ? 'first' : 'key',
      count: 0,
    };
    this.stack.push(frame);
  }

  private close(): void {
    const frame = this.stack.pop();
    if (frame === undefined) {
      return;
    }
    const built: Json | undefined = frame.list ?? frame.map;
    const name = frame.schema?.emit;
    this.complete(built, name);
  }

  private scalar(value: Json): void {
    const { schema, counted, key } = this.next();
    if (schema === undefined) {
      if (counted) {
        this.onSkip(key);
      }
      this.complete(undefined, undefined);
      return;
    }
    this.complete(value, schema.emit);
  }

  private complete(value: Json | undefined, name: string | undefined): void {
    const frame = this.top();
    if (frame === undefined) {
      this.rootDone = true;
      this.root = value ?? null;
      return;
    }
    frame.count += 1;
    if (value !== undefined) {
      if (name !== undefined) {
        this.onEmit(name, value);
      } else if (frame.list !== undefined) {
        if (frame.list.length < this.limits.maxItems) {
          frame.list.push(value);
        } else {
          this.onSkip(undefined);
        }
      } else if (frame.map !== undefined && frame.key !== undefined) {
        if (frame.map.size < this.limits.maxItems) {
          frame.map.set(frame.key, value);
        } else {
          this.onSkip(undefined);
        }
      }
    }
    frame.state = 'comma';
  }
}
