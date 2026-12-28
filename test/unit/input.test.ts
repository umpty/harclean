import { describe, expect, test } from 'vitest';
import { HarError } from '../../src/json.ts';
import { first, parsed, plain, run } from './har.ts';

const good = JSON.stringify(plain());

async function refused(input: string | Uint8Array): Promise<string> {
  try {
    await run(input);
  } catch (error) {
    expect(error).toBeInstanceOf(HarError);
    return error instanceof Error ? error.message : '';
  }
  throw new Error('the file was accepted');
}

describe('a file that is not understood gives an error and no output', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['an empty file', ''],
    ['only white space', ' \n '],
    ['a cut off file', good.slice(0, good.length - 7)],
    ['text after the end', `${good} x`],
    ['a second document', `${good}${good}`],
    ['a trailing comma', '{"log":{"entries":[],}}'],
    ['a comma in a list', '{"log":{"entries":[,]}}'],
    ['a name without a value', '{"log":{"entries"}}'],
    ['a bad escape', '{"log":{"entries":[],"x":"\\q"}}'],
    ['a bad number', '{"log":{"entries":[],"x":01}}'],
    ['a bad word', '{"log":{"entries":[],"x":nul}}'],
    ['a line break in a text', '{"log":{"entries":[],"x":"a\nb"}}'],
    ['single quotes', "{'log':{'entries':[]}}"],
    ['a list at the top', '[]'],
    ['an object without a log', '{}'],
    ['a log without entries', '{"log":{}}'],
    ['entries that are not a list', '{"log":{"entries":{}}}'],
    ['an entry that is not an object', '{"log":{"entries":[1]}}'],
    ['an entry without a response', '{"log":{"entries":[{"request":{"url":"http://a.test/"}}]}}'],
    ['an entry without an address', '{"log":{"entries":[{"request":{},"response":{}}]}}'],
    ['too deep', `{"log":{"entries":[],"x":${'['.repeat(200)}${']'.repeat(200)}}}`],
  ];
  test.each(cases)('%s', async (_, input) => {
    expect(await refused(input)).not.toBe('');
  });

  test('a file in UTF-16', async () => {
    const units = new Uint16Array([...`\ufeff${good}`].map((char) => char.charCodeAt(0)));
    await refused(new Uint8Array(units.buffer));
  });

  test('bytes that are not UTF-8', async () => {
    await refused(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]));
  });

  test('the message names no value of the file', async () => {
    const message = await refused('{"log":{"entries":[],"SECRETWORD":nul}}');
    expect(message).not.toContain('SECRETWORD');
  });
});

describe('a file that is understood', () => {
  test('is the same whatever the size of the pieces it arrives in', async () => {
    const whole = (await run(good)).text;
    for (const chunk of [1, 2, 3, 7, 64, 1000]) {
      expect((await run(good, { chunk })).text).toBe(whole);
    }
  });

  test('may begin with a byte order mark and be written with other white space', async () => {
    const spaced = JSON.stringify(plain(), null, '\t').replace(/\n/g, '\r\n');
    expect((await run(`\ufeff${spaced}`)).text).toBe((await run(good)).text);
  });

  test('may have no entries', async () => {
    const { text, summary } = await run('{"log":{"version":"1.2","entries":[]}}');
    expect(summary.entries).toBe(0);
    expect(parsed(text).log.entries).toEqual([]);
  });

  test('that holds a text longer than the reader keeps loses only that body', async () => {
    const big = 'a'.repeat(17 * 1024 * 1024);
    const input = `{"log":{"entries":[{"request":{"method":"GET","url":"http://a.test/","headers":[]},"response":{"status":200,"headers":[],"content":{"size":1,"mimeType":"application/json","text":"${big}"}}}]}}`;
    const { text, summary } = await run(input);
    expect(summary.entries).toBe(1);
    expect(first(text).response.content.text).toBeUndefined();
  });

  test('keeps what it can read of a name that is not text', async () => {
    const input =
      '{"log":{"entries":[{"request":{"method":5,"url":"http://a.test/","headers":[{"name":1,"value":2},{"name":"Accept","value":"*/*"}]},"response":{"status":"x","headers":"no","content":[]}}]}}';
    const { text, summary } = await run(input);
    const entry = first(text);
    expect(entry.request.headers).toEqual([{ name: 'accept', value: '*/*' }]);
    expect(summary.removed.some(([kind]) => kind === 'headers that could not be read')).toBe(true);
  });
});
