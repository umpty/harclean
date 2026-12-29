// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are written out
const controls = /[\u0000-\u001f\u007f-\u009f]/g;
const invisible =
  /[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff\ufff9-\ufffb]/g;

const named: Readonly<Record<string, string>> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function written(char: string): string {
  return named[char] ?? `\\u{${char.codePointAt(0)?.toString(16) ?? '0'}}`;
}

/** A text as it can be read by a person: invisible and turning characters are written out, an empty text is said to be empty. */
export function readable(value: string): string {
  if (value === '') {
    return '(empty)';
  }
  return value
    .replace(controls, written)
    .replace(invisible, written)
    .replace(/^ +| +$| {2,}/g, (spaces) => '\\x20'.repeat(spaces.length));
}

/** The text with a number in front of its noun, with an s when it is not one. */
export function plural(count: number, noun: string): string {
  return `${new Intl.NumberFormat('en').format(count)} ${noun}${count === 1 ? '' : 's'}`;
}
