import { Cleaner, countDropped, schema, toJson } from './clean.ts';
import {
  type Choices,
  type Collect,
  Context,
  type Field,
  noChoices,
  type Occurrence,
} from './context.ts';
import { HarError, type Json, Reader } from './json.ts';

export type Summary = {
  readonly entries: number;
  readonly pages: number;
  readonly bytesIn: number;
  readonly bytesOut: number;
  readonly hidden: readonly (readonly [string, number])[];
  readonly removed: readonly (readonly [string, number])[];
  readonly keptHeaderValues: number;
  readonly shaped: number;
  readonly choices: readonly (readonly [string, number])[];
  readonly distinct: number;
  readonly unshared: number;
  readonly commonest: { readonly label: number; readonly requests: number };
  readonly fields: readonly Field[];
  readonly collected: readonly Pick<
    Occurrence,
    'value' | 'where' | 'requests' | 'length' | 'whole'
  >[];
  readonly collectedTotal: number;
  readonly collectedFor: Collect | undefined;
  readonly checked: number;
  readonly failures: number;
  readonly notRead: readonly string[];
};

export type Result = {
  readonly output: Blob;
  readonly summary: Summary;
  readonly revealed: ReadonlyMap<number, string>;
};

export type Options = {
  readonly choices?: Choices;
  readonly reveal?: readonly number[];
  readonly collect?: Collect;
  readonly progress?: (bytes: number) => void;
  readonly signal?: AbortSignal;
  readonly tamper?: (entry: string) => string;
};

const notRead = [
  'the content of bodies other than JSON, forms and multipart forms',
  'names and values that are kept by your choice',
  'whether the browser tools of other makers read the file',
];

const flushAt = 1_000_000;

function grouped(
  counts: ReadonlyMap<string, number>,
  prefix: string,
): readonly (readonly [string, number])[] {
  return [...counts]
    .filter(([kind]) => kind.startsWith(prefix))
    .map(([kind, total]) => [kind.slice(prefix.length), total] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Reads a HAR file as a stream and writes the clean one. Nothing comes out unless all of it was understood. */
export async function clean(
  source: ReadableStream<Uint8Array>,
  options: Options = {},
): Promise<Result> {
  const choices = options.choices ?? noChoices;
  const cx = new Context({
    choices,
    ...(options.reveal !== undefined && { reveal: options.reveal }),
    ...(options.collect !== undefined && { collect: options.collect }),
  });
  const check = new Context({ check: true, choices });
  const cleaner = new Cleaner(cx);
  const checker = new Cleaner(check);
  const tamper = options.tamper ?? ((text: string) => text);
  const pageText: string[] = [];
  const parts: (string | Blob)[] = [];
  let pending: string[] = [];
  let pendingSize = 0;
  let entries = 0;

  const flush = (): void => {
    if (pending.length > 0) {
      parts.push(new Blob(pending));
      pending = [];
      pendingSize = 0;
    }
  };

  const reader = new Reader(
    schema,
    (name, value: Json) => {
      if (name === 'page') {
        const text = tamper(cleaner.page(value));
        pageText.push(text);
        if (checker.page(toJson(JSON.parse(text))) !== text) {
          check.failures += 1;
        }
        return;
      }
      cx.entry = entries;
      check.entry = entries;
      const text = tamper(cleaner.entry(value));
      const again = checker.entry(toJson(JSON.parse(text)));
      if (again !== text) {
        check.failures += 1;
      }
      entries += 1;
      const piece = `${entries > 1 ? ',' : ''}${text}`;
      pending.push(piece);
      pendingSize += piece.length;
      if (pendingSize > flushAt) {
        flush();
      }
    },
    (key) => countDropped(cx, key),
  );

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const input = source.getReader();
  let bytesIn = 0;
  let last = 0;
  try {
    for (;;) {
      if (options.signal?.aborted === true) {
        throw new HarError('stopped');
      }
      const { done, value } = await input.read();
      if (done) {
        break;
      }
      bytesIn += value.byteLength;
      try {
        reader.write(decoder.decode(value, { stream: true }));
      } catch (error) {
        if (error instanceof TypeError) {
          throw new HarError('the file is not UTF-8 text', { cause: error });
        }
        throw error;
      }
      if (bytesIn - last > 4_000_000) {
        last = bytesIn;
        options.progress?.(bytesIn);
      }
    }
    try {
      reader.write(decoder.decode());
    } catch (error) {
      throw new HarError('the file is not UTF-8 text', { cause: error });
    }
  } finally {
    await input.cancel().catch(() => undefined);
  }
  const root = reader.finish();
  const log = root instanceof Map ? root.get('log') : undefined;
  if (!(log instanceof Map) || !Array.isArray(log.get('entries'))) {
    throw new HarError('this is not a HAR file: it has no log with entries');
  }
  flush();
  if (check.failures > 0) {
    throw new HarError('the clean file did not pass its own check, so nothing was written');
  }
  const head =
    '{"log":{"version":"1.2","creator":{"name":"harclean","version":"1"},"comment":"Cleaned by harclean. Hidden values are labels: equal values have the same label.",';
  const output = new Blob([
    `${head}"pages":[${pageText.join(',')}],"entries":[`,
    ...parts,
    ']}}\n',
  ]);
  const summary: Summary = {
    entries,
    pages: pageText.length,
    bytesIn,
    bytesOut: output.size,
    hidden: grouped(cx.counts, 'hidden:'),
    removed: grouped(cx.counts, 'removed:'),
    keptHeaderValues: cx.counts.get('kept:header values') ?? 0,
    shaped: cx.counts.get('shaped:values in bodies') ?? 0,
    choices: [
      ...grouped(cx.counts, 'choice:'),
      ...(choices.realTimes ? ([['real times', 1]] as const) : []),
    ],
    distinct: cx.distinct,
    unshared: cx.sharedBroken,
    commonest: cx.commonest(),
    fields: [...cx.fields.values()].sort((a, b) => b.count - a.count).slice(0, 60),
    collected: [...cx.offers.values()].map(({ value, where, requests, length, whole }) => ({
      value,
      where,
      requests,
      length,
      whole,
    })),
    collectedTotal: cx.offeredTotal,
    collectedFor: options.collect,
    checked: entries,
    failures: check.failures,
    notRead,
  };
  return { output, summary, revealed: cx.revealed() };
}
