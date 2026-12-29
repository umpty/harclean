import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planted, serveShop } from './shop.ts';
import { expect, test } from './site.ts';

type Header = { readonly name: string; readonly value: string };
type Entry = {
  readonly startedDateTime: string;
  readonly time: number;
  readonly request: {
    readonly method: string;
    readonly url: string;
    readonly httpVersion: string;
    readonly cookies: unknown[];
    readonly headers: Header[];
    readonly queryString: Header[];
    readonly headersSize: number;
    readonly bodySize: number;
  };
  readonly response: {
    readonly status: number;
    readonly statusText: string;
    readonly httpVersion: string;
    readonly cookies: unknown[];
    readonly headers: Header[];
    readonly content: { readonly size: number; readonly mimeType: string; readonly text?: string };
    readonly redirectURL: string;
    readonly headersSize: number;
    readonly bodySize: number;
  };
  readonly cache: object;
  readonly timings: { readonly send: number; readonly wait: number; readonly receive: number };
};

function entriesOf(text: string): Entry[] {
  const value: unknown = JSON.parse(text);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('log' in value) ||
    typeof value.log !== 'object' ||
    value.log === null ||
    !('entries' in value.log) ||
    !Array.isArray(value.log.entries)
  ) {
    throw new Error('not a HAR file');
  }
  return value.log.entries;
}

/** The required fields of HAR 1.2, for the entries of a file. */
function expectSpecification(text: string): void {
  const value: unknown = JSON.parse(text);
  expect(value).toMatchObject({
    log: {
      version: '1.2',
      creator: { name: expect.any(String), version: expect.any(String) },
      pages: expect.any(Array),
    },
  });
  for (const entry of entriesOf(text)) {
    expect(Date.parse(entry.startedDateTime)).not.toBeNaN();
    expect(entry.time).toBeGreaterThanOrEqual(0);
    expect(() => new URL(entry.request.url)).not.toThrow();
    expect(entry.request.method).toMatch(/^[A-Z]+$/);
    expect(entry.request.cookies).toEqual([]);
    expect(entry.request.queryString).toBeInstanceOf(Array);
    expect(entry.response.status).toBeGreaterThanOrEqual(0);
    expect(typeof entry.response.statusText).toBe('string');
    expect(typeof entry.response.content.mimeType).toBe('string');
    expect(typeof entry.response.redirectURL).toBe('string');
    expect(entry.cache).toEqual({});
    for (const header of [...entry.request.headers, ...entry.response.headers]) {
      expect(header.name).toMatch(/^:?[a-z0-9-]+$/);
      expect(typeof header.value).toBe('string');
    }
    expect(entry.timings.send).toBeGreaterThanOrEqual(0);
    expect(entry.timings.wait).toBeGreaterThanOrEqual(0);
    expect(entry.timings.receive).toBeGreaterThanOrEqual(0);
  }
}

function forms(secret: string): string[] {
  return [
    secret,
    secret.toLowerCase(),
    encodeURIComponent(secret),
    Buffer.from(secret).toString('base64').slice(0, 14),
    Buffer.from(secret, 'utf16le').toString('latin1'),
    Buffer.from(secret).toString('hex'),
  ];
}

test('cleans a file that this browser recorded and still opens it', async ({ browser, page }) => {
  const directory = mkdtempSync(join(tmpdir(), 'harclean-'));
  const shop = await serveShop();
  try {
    const address = shop.address();
    if (address === null || typeof address === 'string') {
      throw new Error('the shop has no port');
    }
    const origin = `http://127.0.0.1:${address.port}`;
    const recorded = join(directory, 'recorded.har');
    const context = await browser.newContext({ recordHar: { path: recorded, content: 'embed' } });
    const shopPage = await context.newPage();
    await shopPage.goto(`${origin}/`);
    await expect(shopPage).toHaveTitle('done');
    await context.close();

    const original = readFileSync(recorded, 'utf8');
    for (const [name, secret] of Object.entries(planted)) {
      if (name !== 'fragment' && name !== 'title' && name !== 'upload') {
        expect(original, name).toContain(secret);
      }
    }

    await page.goto('');
    await page.getByLabel('HAR file').setInputFiles(recorded);
    await expect(page.locator('#result')).toBeVisible({ timeout: 30_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download' }).click(),
    ]);
    const cleaned = join(directory, 'clean.har');
    await download.saveAs(cleaned);
    const bytes = readFileSync(cleaned);
    const text = bytes.toString('utf8');

    for (const [name, secret] of Object.entries(planted)) {
      for (const form of forms(secret)) {
        expect(text.includes(form) || bytes.includes(form), `${name} as ${form}`).toBe(false);
      }
    }
    expectSpecification(text);
    const entries = entriesOf(text);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    expect(entries.some((entry) => entry.request.url === `${origin}/api/orders`)).toBe(true);
    expect(
      entries.every(
        (entry) => entry.request.url.startsWith(origin) || entry.request.url.includes('{v'),
      ),
    ).toBe(true);

    const replay = await browser.newContext();
    await replay.routeFromHAR(cleaned, { notFound: 'abort' });
    await replay.route(`${origin}/start`, (route) =>
      route.fulfill({ body: 'start', contentType: 'text/html' }),
    );
    const replayPage = await replay.newPage();
    await replayPage.goto(`${origin}/start`);
    const status = await replayPage.evaluate(
      async (url) =>
        (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' } }))
          .status,
      `${origin}/api/orders`,
    );
    expect(status).toBe(200);
    await replay.close();
  } finally {
    shop.closeAllConnections();
    shop.close();
    rmSync(directory, { recursive: true });
  }
});

test('the worker that reads the file is held by the same policy', async ({ browser, origin }) => {
  const page = await browser.newPage({ baseURL: `${origin}/harclean/` });
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  await page.goto('');
  await page.getByLabel('HAR file').setInputFiles({
    name: 'a.har',
    mimeType: 'application/json',
    buffer: Buffer.from('{"log":{"entries":[]}}'),
  });
  await expect(page.locator('#result')).toBeVisible();
  expect(workers).toHaveLength(1);
  expect(workers[0]).toMatch(/^blob:/);

  const outcome = await page.evaluate(
    (address) =>
      new Promise<string>((resolve) => {
        const code = `fetch(${JSON.stringify(address)}).then(() => postMessage('sent'), () => postMessage('blocked'));`;
        const worker = new Worker(
          URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
        );
        worker.addEventListener('message', (event: MessageEvent<string>) => resolve(event.data));
        worker.addEventListener('error', () => resolve('error'));
      }),
    page.url(),
  );
  expect(outcome).toBe('blocked');
  await page.close();
});

test('a change takes the download away at once and an old link no longer gives a file', async ({
  page,
}) => {
  await page.goto('');
  await page.getByLabel('HAR file').setInputFiles({
    name: 'a.har',
    mimeType: 'application/json',
    buffer: Buffer.from(
      '{"log":{"entries":[{"request":{"url":"https://example.com/","headers":[{"name":"X-Zed","value":"one"}]},"response":{"status":200}}]}}',
    ),
  });
  await expect(page.locator('#result')).toBeVisible();
  const old = await page.getByRole('link', { name: 'Download' }).getAttribute('href');
  expect(old).toMatch(/^blob:/);
  const at = await page.evaluate(() => {
    document.querySelector<HTMLInputElement>('#times')?.click();
    return {
      hidden: document.querySelector<HTMLElement>('#final')?.hidden,
      link: document.querySelector('#download')?.hasAttribute('href'),
    };
  });
  expect(at).toEqual({ hidden: true, link: false });
  await expect(page.getByRole('link', { name: 'Download' })).toBeVisible();
  const fresh = await page.getByRole('link', { name: 'Download' }).getAttribute('href');
  expect(fresh).not.toBe(old);
});

function tags(values: readonly string[]): { name: string; mimeType: string; buffer: Buffer } {
  const entries = values.map((value) => ({
    request: { url: 'https://example.com/' },
    response: { status: 200, headers: [{ name: 'ETag', value }] },
  }));
  return {
    name: 'a.har',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ log: { entries } })),
  };
}

test('the panel opens in view, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('');
  await page
    .getByLabel('HAR file')
    .setInputFiles(tags(Array.from({ length: 30 }, (_, index) => `value${index}`)));
  await expect(page.locator('#result')).toBeVisible();
  await page.getByRole('button', { name: 'Keep header etag everywhere' }).click();
  await expect(page.locator('#confirm')).toBeVisible();
  await expect(page.locator('#confirm-title')).toBeInViewport();
  await expect(page.locator('#confirm-title')).toBeFocused();
});

test('a double click on Open only opens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('');
  await page.getByLabel('HAR file').setInputFiles(tags([`${'a'.repeat(234)}END`]));
  await expect(page.locator('#result')).toBeVisible();
  await page.getByRole('button', { name: 'Keep header etag everywhere' }).click();
  await page.getByRole('button', { name: 'Open value in full' }).dblclick();
  await expect(page.locator('#confirm-list')).toContainText('END');
  await page.waitForTimeout(1500);
  await expect(page.locator('#choice-group')).toBeHidden();
  await expect(page.locator('#confirm')).toBeVisible();
});
