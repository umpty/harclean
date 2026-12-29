# Contributing

This project follows the [umpty handbook](https://github.com/umpty/handbook). Read `process.md` there before the first change.

```sh
make check
```

runs the lint, tests and audit of CI. `make fmt` formats, `make dev` serves the site and reloads it on every change. A change is ready when `make check` passes.

## Requirements

- Node 26
- make and jq
- `make setup` installs the rest, with Chromium, Firefox and WebKit in the cache of Playwright. On Linux the browsers also need system libraries: `sudo npx playwright install-deps`

## Differences from the template

- `test/e2e/site.ts` accepts `blob:` requests of the origin of the page: WebKit reports reading a chosen file as one.
- `bench/measure.ts` measures speed and memory on a generated file: `node --max-old-space-size=200 bench/measure.ts 200`.
- `vitest.config.ts` runs the unit tests in Chromium, Firefox and WebKit with istanbul coverage. `test/unit/tokens.test.ts` runs in Chromium only.
- `src/tokens.css` starts with a stamp comment, which the check of the Hallmark skill (`sloplint.mjs`) asks for.
- `html-validate.config.ts` accepts `blob:` in `worker-src` and nothing else beyond the template: the worker is a blob of the page so that it is held by the policy of the page, which the policy of a worker loaded from an address does not give it.
