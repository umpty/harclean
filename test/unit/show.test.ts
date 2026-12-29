import { expect, test } from 'vitest';
import { plural, readable } from '../../src/show.ts';

test('an empty value is called empty', () => {
  expect(readable('')).toBe('(empty)');
});

test('what cannot be seen is written out', () => {
  expect(readable('a\nb\tc')).toBe('a\\nb\\tc');
  expect(readable('a\u200bb')).toBe('a\\u{200b}b');
  expect(readable('a\u202eb')).toBe('a\\u{202e}b');
  expect(readable('a\u0000b')).toBe('a\\u{0}b');
  expect(readable('\ufeffa')).toBe('\\u{feff}a');
});

test('spaces that do not show are written out, single spaces between words are not', () => {
  expect(readable('   ')).toBe('\\x20\\x20\\x20');
  expect(readable(' a')).toBe('\\x20a');
  expect(readable('a  b')).toBe('a\\x20\\x20b');
  expect(readable('a b')).toBe('a b');
});

test('a count has its noun with an s only when it is not one', () => {
  expect(plural(1, 'request')).toBe('1 request');
  expect(plural(0, 'request')).toBe('0 requests');
  expect(plural(1234, 'value')).toBe('1,234 values');
});
