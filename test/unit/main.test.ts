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

test('cleans a file, shows a hidden name, keeps it by choice and takes it back', async () => {
  document.body.replaceWith(new DOMParser().parseFromString(markup, 'text/html').body);
  await import('../../src/main.ts');
  const result = find('#result', HTMLElement);
  const state = find('#state', HTMLElement);
  expect(result.hidden).toBe(true);

  await choose(JSON.stringify(plain()), 'my trace.har');
  await vi.waitFor(() => expect(result.hidden).toBe(false), { timeout: 10000 });
  expect(find('#headline', HTMLElement).textContent).toContain('2 requests');
  expect(find('#download', HTMLAnchorElement).download).toBe('my_trace.clean.har');
  expect(find('#download', HTMLAnchorElement).href.startsWith('blob:')).toBe(true);
  expect(state.textContent).toContain('Clean');
  expect(find('#facts', HTMLElement).textContent).toContain('Read again2 of 2 requests');

  const before = find('#fields tbody', HTMLElement).textContent;
  expect(before).not.toContain('invented');
  const hidden = [...document.querySelectorAll('button')].find(
    (item) => item.textContent === 'Show' && item.closest('tr')?.textContent?.includes('x-v'),
  );
  hidden?.click();
  await vi.waitFor(
    () => expect(find('#fields tbody', HTMLElement).textContent).toContain('X-Invented-Name'),
    { timeout: 10000 },
  );

  const keep = [...document.querySelectorAll('button')].find(
    (item) =>
      item.textContent === 'Keep' && item.closest('tr')?.textContent?.includes('X-Invented-Name'),
  );
  keep?.click();
  await vi.waitFor(
    () => expect(find('#choices', HTMLElement).textContent).toContain('header x-invented-name'),
    { timeout: 10000 },
  );
  expect(find('#choice-group', HTMLElement).hidden).toBe(false);

  click('Remove');
  await vi.waitFor(() => expect(find('#choice-group', HTMLElement).hidden).toBe(true), {
    timeout: 10000,
  });

  const times = find('#times', HTMLInputElement);
  times.click();
  await vi.waitFor(() => expect(find('#facts', HTMLElement).textContent).toContain('Timesreal'), {
    timeout: 10000,
  });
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
