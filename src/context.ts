/** What a person decided against the default. Each of these is listed before the download. */
export type Keep = { readonly name: string; readonly values: readonly string[] };

export type Choices = {
  readonly keepHeaders: readonly Keep[];
  readonly keepQuery: readonly Keep[];
  readonly realTimes: boolean;
};

export const noChoices: Choices = { keepHeaders: [], keepQuery: [], realTimes: false };

export type Occurrence = {
  readonly value: string;
  readonly where: string;
  readonly length: number;
  readonly whole: boolean;
  requests: number;
  last: number;
};

/** The longest value that can be offered whole, how many are stored, and how many characters of them. */
const longestValue = 20_000;
const storedValues = 5000;
const storedCharacters = 4_000_000;

export type Collect = { readonly kind: 'header' | 'query'; readonly name: string };

export type FieldKind = 'header' | 'query' | 'cookie';

export type Field = {
  readonly kind: FieldKind;
  readonly name: string;
  readonly label: number;
  count: number;
};

export type Form = 'plain' | 'angle' | 'curly';

const patterns: Readonly<Record<Form, RegExp>> = {
  plain: /^v[1-9]\d{0,8}$/,
  angle: /^<v[1-9]\d{0,8}>$/,
  curly: /^\{v[1-9]\d{0,8}\}$/,
};

const labelLimit = 1_000_000;
const fieldLimit = 400;

/** Two different hashes of a text, so that a long value need not be kept to be told apart. */
function key(value: string): string {
  if (value.length <= 48) {
    return value;
  }
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  let c = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
    c = Math.imul(c ^ (code + i), 3266489917);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${value.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}:${(c >>> 0).toString(36)}`;
}

/** The state of one run: the labels, the counts, and the choices. Nothing in it is written to the output. */
export class Context {
  readonly check: boolean;
  readonly choices: Choices;
  readonly counts = new Map<string, number>();
  readonly fields = new Map<string, Field>();
  failures = 0;
  entry = 0;
  origin: number | undefined;
  private readonly keepHeaders: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly keepQuery: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly offered = new Set<string>();
  private storedSize = 0;
  private readonly ids = new Map<string, number>();
  private readonly reveal: ReadonlySet<number>;
  private readonly found = new Map<number, string>();
  private next = 1;
  private occurrences = new Uint32Array(1024);
  private lastEntry = new Int32Array(1024);
  readonly collect: Collect | undefined;
  readonly offers = new Map<string, Occurrence>();
  place = 'request header';
  private unshared = 0;
  private lastLabel = 0;

  constructor(
    options: {
      readonly check?: boolean;
      readonly choices?: Choices;
      readonly reveal?: readonly number[];
      readonly collect?: Collect;
    } = {},
  ) {
    this.collect = options.collect;
    this.check = options.check ?? false;
    this.choices = options.choices ?? noChoices;
    this.keepHeaders = new Map(
      this.choices.keepHeaders.map(({ name, values }) => [name, new Set(values)]),
    );
    this.keepQuery = new Map(
      this.choices.keepQuery.map(({ name, values }) => [name, new Set(values)]),
    );
    this.reveal = new Set(options.reveal ?? []);
  }

  count(kind: string, by = 1): void {
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + by);
  }

  /** Notes a value that a choice to keep this name would release, with where it stands. */
  offer(kind: Collect['kind'], name: string, value: string): void {
    if (this.collect?.kind !== kind || this.collect.name !== name || this.check) {
      return;
    }
    const id = `${this.place}\u0000${key(value)}`;
    const known = this.offers.get(id);
    if (known !== undefined) {
      if (known.last !== this.entry) {
        known.requests += 1;
        known.last = this.entry;
      }
      return;
    }
    if (this.offered.has(id)) {
      return;
    }
    if (this.offered.size < labelLimit) {
      this.offered.add(id);
    }
    const whole = value.length <= longestValue;
    if (this.offers.size < storedValues && this.storedSize + value.length <= storedCharacters) {
      const text = whole ? value : value.slice(0, 200);
      this.storedSize += text.length;
      this.offers.set(id, {
        value: text,
        where: this.place,
        length: value.length,
        whole,
        requests: 1,
        last: this.entry,
      });
    }
  }

  /** How many different values the name has, also those that were not stored. */
  get offeredTotal(): number {
    return this.offered.size;
  }

  keepsHeader(name: string, value: string): boolean {
    return this.keepHeaders.get(name)?.has(value) ?? false;
  }

  keepsQuery(name: string, value: string): boolean {
    return this.keepQuery.get(name)?.has(value) ?? false;
  }

  /** The number of a value, in order of first appearance. Equal values share one. */
  private id(value: string): number {
    const known = this.ids.get(key(value));
    const id = known ?? this.next;
    if (known === undefined) {
      this.next += 1;
      if (this.ids.size < labelLimit) {
        this.ids.set(key(value), id);
      } else {
        this.unshared += 1;
      }
      if (this.reveal.has(id)) {
        this.found.set(id, value);
      }
    }
    this.lastLabel = id;
    this.seen(id);
    return id;
  }

  private seen(id: number): void {
    if (id >= this.occurrences.length) {
      const size = Math.max(id + 1, this.occurrences.length * 2);
      const occurrences = new Uint32Array(size);
      occurrences.set(this.occurrences);
      this.occurrences = occurrences;
      const last = new Int32Array(size);
      last.set(this.lastEntry);
      this.lastEntry = last;
    }
    if (this.lastEntry[id] !== this.entry + 1) {
      this.lastEntry[id] = this.entry + 1;
      this.occurrences[id] = (this.occurrences[id] ?? 0) + 1;
    }
  }

  /** The label that stands for a value. In a check, a value that is not a label already is a failure. */
  hide(value: string, form: Form, kind: string): string {
    const prefix = form === 'angle' ? '<v' : form === 'curly' ? '{v' : 'v';
    const suffix = form === 'angle' ? '>' : form === 'curly' ? '}' : '';
    if (this.check) {
      if (patterns[form].test(value)) {
        return value;
      }
      this.failures += 1;
      return `${prefix}0${suffix}`;
    }
    this.count(`hidden:${kind}`);
    return `${prefix}${this.id(value)}${suffix}`;
  }

  isLabel(value: string, form: Form): boolean {
    return patterns[form].test(value);
  }

  /** The number of the label that was made last. */
  get last(): number {
    return this.lastLabel;
  }

  field(kind: FieldKind, name: string, label: number): void {
    const id = `${kind}\u0000${name}`;
    const row = this.fields.get(id);
    if (row !== undefined) {
      row.count += 1;
    } else if (this.fields.size < fieldLimit) {
      this.fields.set(id, { kind, name, label, count: 1 });
    }
  }

  get distinct(): number {
    return this.next - 1;
  }

  get sharedBroken(): number {
    return this.unshared;
  }

  /** The most common label, with how many requests it is in. */
  commonest(): { readonly label: number; readonly requests: number } {
    let label = 0;
    let requests = 0;
    for (let i = 1; i < this.next && i < this.occurrences.length; i += 1) {
      const count = this.occurrences[i] ?? 0;
      if (count > requests) {
        requests = count;
        label = i;
      }
    }
    return { label, requests };
  }

  revealed(): ReadonlyMap<number, string> {
    return this.found;
  }
}
