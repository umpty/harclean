import type { Choices, Collect } from './context.ts';
import type { Summary } from './run.ts';

export type Ask = {
  readonly type: 'run';
  readonly file: File;
  readonly choices: Choices;
  readonly reveal: readonly number[];
  readonly collect?: Collect;
};

export type Answer =
  | { readonly type: 'progress'; readonly bytes: number }
  | {
      readonly type: 'done';
      readonly output: Blob;
      readonly summary: Summary;
      readonly revealed: readonly (readonly [number, string])[];
    }
  | { readonly type: 'error'; readonly message: string };

export function isAnswer(value: unknown): value is Answer {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    (value.type === 'progress' || value.type === 'done' || value.type === 'error')
  );
}

export function isAsk(value: unknown): value is Ask {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'run' &&
    'file' in value &&
    value.file instanceof File
  );
}
