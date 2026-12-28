import { expect, test } from 'vitest';
import { isAnswer, isAsk } from '../../src/messages.ts';
import '../../src/work.ts';
import { noChoices } from '../../src/context.ts';

function ask(content: string): Promise<unknown> {
  return new Promise((resolve) => {
    const listen = (event: MessageEvent<unknown>): void => {
      if (isAnswer(event.data) && event.data.type !== 'progress') {
        removeEventListener('message', listen);
        resolve(event.data);
      }
    };
    addEventListener('message', listen);
    dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'run', file: new File([content], 'a.har'), choices: noChoices, reveal: [] },
      }),
    );
  });
}

test('answers a good file with its output and a bad one with a message', async () => {
  const good = await ask('{"log":{"entries":[]}}');
  expect(isAnswer(good) && good.type).toBe('done');
  const bad = await ask('nope');
  expect(isAnswer(bad) && bad.type === 'error' && bad.message.length > 0).toBe(true);
  const odd = await ask('{"log":{"entries":[{"request":{"url":"http://a.test/"},"response":{}}]}');
  expect(isAnswer(odd) && odd.type).toBe('error');
});

test('ignores a message that is not a request', () => {
  dispatchEvent(new MessageEvent('message', { data: 'hello' }));
  expect(isAsk('hello')).toBe(false);
  expect(isAsk({ type: 'run', file: 1 })).toBe(false);
  expect(isAnswer(null)).toBe(false);
});
