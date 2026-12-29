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
  expect(find('#confirm-list', HTMLElement).textContent).toContain('request header, 1 requests');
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
    () => expect(find('#headline', HTMLElement).textContent).toContain('1 requests'),
    { timeout: 10000 },
  );
  rowButton('Keep', 'etag')?.click();
  await vi.waitFor(() => expect(find('#confirm', HTMLElement).hidden).toBe(false), {
    timeout: 10000,
  });
  expect(find('#confirm-list', HTMLElement).textContent).toContain('a1B2c3D4e5F6g7H8i9J0k1');
  expect(find('#confirm-warning', HTMLElement).textContent).toBe(
    '1 of 1 values look like a secret',
  );
  find('#confirm-keep', HTMLButtonElement).click();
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
