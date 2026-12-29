import { expect, test, vi } from 'vitest';
import markup from '../../index.html?raw';
import { plain } from './har.ts';

function find<T extends Element>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) {
    throw new Error(`the page has no ${selector}`);
  }
  return found;
}

async function choose(content: string, name = 'trace.har'): Promise<void> {
  const transfer = new DataTransfer();
  transfer.items.add(new File([content], name));
  const input = find('#file', HTMLInputElement);
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
}

function click(label: string): void {
  const found = [...document.querySelectorAll('button')].find((item) => item.textContent === label);
  if (found === undefined) {
    throw new Error(`no button ${label}`);
  }
  found.click();
}

function rowButton(label: string, text: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(
    (item) => item.textContent === label && item.closest('tr')?.textContent?.includes(text),
  );
}

test('cleans a file, shows a hidden name, offers a value before keeping it and takes it back', async () => {
  document.body.replaceWith(new DOMParser().parseFromString(markup, 'text/html').body);
  await import('../../src/main.ts');
  const result = find('#result', HTMLElement);
  const state = find('#state', HTMLElement);
  expect(result.hidden).toBe(true);

  await choose(JSON.stringify(plain()), 'jan.jansen_acme-corp.nl_Archive [26-12-28 23-43-19].har');
  await vi.waitFor(() => expect(result.hidden).toBe(false), { timeout: 10000 });
  expect(find('#headline', HTMLElement).textContent).toContain('2 requests');
  expect(find('#download', HTMLAnchorElement).download).toBe('recording-clean.har');
  expect(find('#download', HTMLAnchorElement).href.startsWith('blob:')).toBe(true);
  expect(state.textContent).toContain('Clean');
  expect(find('#facts', HTMLElement).textContent).toContain('Read again2 of 2 requests');
  expect(find('#facts', HTMLElement).textContent).toContain('Sizesrounded up to a power of two');

  expect(find('#fields tbody', HTMLElement).textContent).not.toContain('invented');
  rowButton('Show', 'x-v')?.click();
  await vi.waitFor(
    () => expect(find('#fields tbody', HTMLElement).textContent).toContain('X-Invented-Name'),
    { timeout: 10000 },
  );

  rowButton('Keep', 'X-Invented-Name')?.click();
  await vi.waitFor(() => expect(find('#confirm', HTMLElement).hidden).toBe(false), {
    timeout: 10000,
  });
  expect(find('#confirm-title', HTMLElement).textContent).toBe('Keep header x-invented-name');
  expect(find('#confirm-list', HTMLElement).textContent).toContain('invented value');
  expect(find('#confirm-list', HTMLElement).textContent).toContain('request header, 1 request');
  expect(find('#choice-group', HTMLElement).hidden).toBe(true);
  find('#confirm-cancel', HTMLButtonElement).click();
  expect(find('#confirm', HTMLElement).hidden).toBe(true);
  expect(find('#choice-group', HTMLElement).hidden).toBe(true);

  const tagged = JSON.stringify({
    log: {
      entries: [
        {
          request: { url: 'https://example.com/' },
          response: { status: 200, headers: [{ name: 'ETag', value: 'a1B2c3D4e5F6g7H8i9J0k1' }] },
        },
      ],
    },
  });
  await choose(tagged);
  await vi.waitFor(
    () => expect(find('#headline', HTMLElement).textContent).toContain('1 request'),
    { timeout: 10000 },
  );
  rowButton('Keep', 'etag')?.click();
  await vi.waitFor(() => expect(find('#confirm', HTMLElement).hidden).toBe(false), {
    timeout: 10000,
  });
  expect(find('#confirm-list', HTMLElement).textContent).toContain('a1B2c3D4e5F6g7H8i9J0k1');
  expect(find('#confirm-warning', HTMLElement).textContent).toBe(
    '1 of 1 values on this page look like a secret',
  );
  find('#confirm-keep', HTMLButtonElement).click();
  expect(find('#confirm', HTMLElement).hidden).toBe(true);
  expect(find('#final', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
  await vi.waitFor(
    () =>
      expect(find('#choices', HTMLElement).textContent).toContain(
        'header etag: a1B2c3D4e5F6g7H8i9J0k1 (looks like a secret)',
      ),
    { timeout: 10000 },
  );
  expect(find('#final', HTMLElement).hidden).toBe(false);
  expect(find('#confirm', HTMLElement).hidden).toBe(true);

  click('Remove');
  expect(find('#final', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
  await vi.waitFor(() => expect(find('#choice-group', HTMLElement).hidden).toBe(true), {
    timeout: 10000,
  });
  expect(find('#final', HTMLElement).hidden).toBe(false);

  const times = find('#times', HTMLInputElement);
  times.click();
  expect(find('#final', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
  await vi.waitFor(() => expect(find('#facts', HTMLElement).textContent).toContain('Timesreal'), {
    timeout: 10000,
  });
  expect(find('#choices', HTMLElement).textContent).toContain('real times');
  click('Remove');
  await vi.waitFor(
    () => expect(find('#facts', HTMLElement).textContent).toContain('Timesrelative'),
    { timeout: 10000 },
  );
  expect(times.checked).toBe(false);
});

test('says what is wrong with a file and offers no download', async () => {
  await choose('{"log":', 'broken.har');
  await vi.waitFor(
    () => expect(find('#state', HTMLElement).textContent).toContain('not valid JSON'),
    { timeout: 10000 },
  );
  expect(find('#result', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
});

test('does nothing when no file is chosen', async () => {
  const input = find('#file', HTMLInputElement);
  input.value = '';
  input.dispatchEvent(new Event('change'));
  expect(find('#result', HTMLElement).hidden).toBe(true);
});

async function downloaded(): Promise<string> {
  return (await fetch(find('#download', HTMLAnchorElement).href)).text();
}

function etags(values: readonly string[]): string {
  return JSON.stringify({
    log: {
      entries: values.map((value) => ({
        request: { url: 'https://example.com/' },
        response: { status: 200, headers: [{ name: 'ETag', value }] },
      })),
    },
  });
}

async function ready(headline: string): Promise<void> {
  await vi.waitFor(() => expect(find('#headline', HTMLElement).textContent).toContain(headline), {
    timeout: 15000,
  });
  await vi.waitFor(() => expect(find('#final', HTMLElement).hidden).toBe(false), {
    timeout: 15000,
  });
}

async function panelFor(content: string, headline: string): Promise<void> {
  await choose(content);
  await ready(headline);
  rowButton('Keep', 'etag')?.click();
  await vi.waitFor(() => expect(find('#confirm', HTMLElement).hidden).toBe(false), {
    timeout: 15000,
  });
}

const word = (index: number): string => `value${String(index).padStart(3, 'x')}end`;

test('the second click keeps exactly the page that is shown and no other value of the name', async () => {
  await panelFor(etags(Array.from({ length: 45 }, (_, index) => word(index))), '45 requests');
  expect(find('#confirm-info', HTMLElement).textContent).toBe('45 values, page 1 of 3');
  expect(find('#confirm-list', HTMLElement).children).toHaveLength(20);
  expect(document.activeElement).toBe(find('#confirm-title', HTMLElement));
  find('#confirm-keep', HTMLButtonElement).click();
  await vi.waitFor(() => expect(find('#choice-group', HTMLElement).hidden).toBe(false), {
    timeout: 15000,
  });
  await ready('45 requests');
  const text = await downloaded();
  expect(text).toContain(word(0));
  expect(text).toContain(word(19));
  expect(text).not.toContain(word(20));
  expect(text).not.toContain(word(44));
  expect(find('#choices', HTMLElement).textContent).toContain(word(19));
  expect(find('#choices', HTMLElement).textContent).not.toContain(word(20));
});

test('a later page and a single value are kept the same way', async () => {
  await panelFor(etags(Array.from({ length: 45 }, (_, index) => word(index))), '45 requests');
  click('Next');
  expect(find('#confirm-info', HTMLElement).textContent).toBe('45 values, page 2 of 3');
  const row = [...find('#confirm-list', HTMLElement).children].find((item) =>
    item.textContent?.includes(word(25)),
  );
  [...(row?.querySelectorAll('button') ?? [])].find((item) => item.textContent === 'Keep')?.click();
  await ready('45 requests');
  const text = await downloaded();
  expect(text).toContain(word(25));
  expect(text).not.toContain(word(24));
  expect(text).not.toContain(word(26));
});

test('a long value stays cut off until it is opened, and a value that is too long cannot be kept', async () => {
  const long = `${'a'.repeat(300)}ENDMARK`;
  await panelFor(etags([long, 'b'.repeat(30000)]), '2 requests');
  expect(find('#confirm-list', HTMLElement).textContent).not.toContain('ENDMARK');
  expect(find('#confirm-list', HTMLElement).textContent).toContain('cut off, open to see');
  expect(find('#confirm-list', HTMLElement).textContent).toContain('too long to keep');
  expect(find('#confirm-keep', HTMLButtonElement).disabled).toBe(true);
  expect(find('#confirm-keep', HTMLButtonElement).textContent).toBe('Keep: cut off, open to see');
  click('Open');
  expect(find('#confirm-list', HTMLElement).textContent).toContain('ENDMARK');
  expect(find('#confirm-keep', HTMLButtonElement).disabled).toBe(false);
  expect(find('#confirm-keep', HTMLButtonElement).textContent).toBe('Keep these 1');
  find('#confirm-keep', HTMLButtonElement).click();
  await ready('2 requests');
  const text = await downloaded();
  expect(text).toContain('ENDMARK');
  expect(text).not.toContain('bbbbbbbbbbbbbbbbbbbb');
});

test('says when not all values can be shown', async () => {
  await panelFor(etags(Array.from({ length: 5100 }, (_, index) => word(index))), '5,100 requests');
  expect(find('#confirm-info', HTMLElement).textContent).toBe(
    '5,100 values, 5,000 can be shown, page 1 of 250',
  );
});

test('any other click closes the panel, and an old panel keeps nothing', async () => {
  await panelFor(etags(['secretvalue1', 'secretvalue2']), '2 requests');
  const keep = find('#confirm-keep', HTMLButtonElement);
  find('#times', HTMLInputElement).click();
  expect(find('#confirm', HTMLElement).hidden).toBe(true);
  keep.click();
  await vi.waitFor(() => expect(find('#facts', HTMLElement).textContent).toContain('Timesreal'), {
    timeout: 15000,
  });
  await ready('2 requests');
  expect(find('#choices', HTMLElement).textContent).not.toContain('etag');
  expect(await downloaded()).not.toContain('secretvalue');
});

test('the panel of one name is never confirmed for another', async () => {
  const both = JSON.stringify({
    log: {
      entries: [
        {
          request: {
            url: 'https://example.com/',
            headers: [{ name: 'User-Agent', value: 'agentvalue' }],
          },
          response: { status: 200, headers: [{ name: 'ETag', value: 'etagvalue' }] },
        },
      ],
    },
  });
  await choose(both);
  await ready('1 request');
  rowButton('Keep', 'etag')?.click();
  await vi.waitFor(
    () => expect(find('#confirm-title', HTMLElement).textContent).toBe('Keep header etag'),
    { timeout: 15000 },
  );
  rowButton('Keep', 'user-agent')?.click();
  expect(find('#confirm', HTMLElement).hidden).toBe(true);
  find('#confirm-keep', HTMLButtonElement).click();
  await vi.waitFor(
    () => expect(find('#confirm-title', HTMLElement).textContent).toBe('Keep header user-agent'),
    { timeout: 15000 },
  );
  expect(find('#confirm-list', HTMLElement).textContent).toContain('agentvalue');
  expect(find('#confirm-list', HTMLElement).textContent).not.toContain('etagvalue');
  expect(find('#choice-group', HTMLElement).hidden).toBe(true);
});

test('emptying the file field ends the run and removes every result', async () => {
  await choose(etags(Array.from({ length: 3000 }, (_, index) => word(index))));
  await ready('3,000 requests');
  rowButton('Keep', 'etag')?.click();
  const input = find('#file', HTMLInputElement);
  input.files = new DataTransfer().files;
  input.dispatchEvent(new Event('change'));
  expect(find('#result', HTMLElement).hidden).toBe(true);
  expect(find('#final', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
  expect(find('#confirm', HTMLElement).hidden).toBe(true);
  await new Promise((done) => setTimeout(done, 2500));
  expect(find('#result', HTMLElement).hidden).toBe(true);
  expect(find('#download', HTMLAnchorElement).hasAttribute('href')).toBe(false);
  expect(find('#state', HTMLElement).textContent).toBe('');
});

test('values that cannot be seen are written out', async () => {
  await panelFor(
    etags(['', '   ', 'a\u200bb', '\u202eabc', 'two  spaces', 'line\nbreak']),
    '6 requests',
  );
  const text = find('#confirm-list', HTMLElement).textContent ?? '';
  for (const part of [
    '(empty)',
    '\\x20\\x20\\x20',
    'a\\u{200b}b',
    '\\u{202e}abc',
    'two\\x20\\x20spaces',
    'line\\nbreak',
  ]) {
    expect(text).toContain(part);
  }
});

test('a new file starts without the choices of the one before and lets go of its link', async () => {
  await choose(etags(['firstvalue']));
  await ready('1 request');
  const old = find('#download', HTMLAnchorElement).href;
  find('#times', HTMLInputElement).click();
  await ready('1 request');
  const revoked = vi.spyOn(URL, 'revokeObjectURL');
  const before = find('#download', HTMLAnchorElement).href;
  await choose(etags(['secondvalue']));
  expect(revoked).toHaveBeenCalledWith(before);
  await ready('1 request');
  expect(find('#times', HTMLInputElement).checked).toBe(false);
  expect(find('#facts', HTMLElement).textContent).toContain('Timesrelative');
  expect(old).toMatch(/^blob:/);
  revoked.mockRestore();
});

test('says on top that this is a trial version', () => {
  expect(document.querySelector('main > p')?.textContent).toBe(
    'Trial version, look at the result yourself before you share it',
  );
});
