# Brief

| Field | Value |
|---|---|
| Size | tool |
| Blueprint | site |
| Stack | web |
| Owner | ssl |

## Problem

A HAR file is the usual way to show a support team what a browser did. It also holds everything that was sent: cookies, tokens, addresses, mail addresses in bodies, the time somebody was working. People share it in a ticket and the session behind it stays valid. Tools that clean it work from a list of what to remove, so a header, field or path part with a name nobody thought of stays in the file.

## Users

Somebody who has to send a recording of a fault to a person outside their own team, and who cannot read two hundred requests for secrets. Developers and support staff who read the result in the developer tools of Chromium or Firefox.

## Prior art

Run on 2026-12-29 in containers (1 processor, 2 GB), on one small file with six planted values under invented names: a path part, a query value, a header value, a response header value, a body value and an unknown `_` field.

| Tool | Used or read | Gets right | Gets wrong | We take |
|---|---|---|---|---|
| ScrubHar 1.0.0 | Run (its sanitizer, default settings) | In the browser, a worker, a receipt | All six planted values stayed, apart from the ones it knows by name | The page in the browser, the summary |
| har-capture 0.19.3 | Run (`sanitize --patterns base`) | Equal values stay recognisably equal | All six stayed. Needs Python | Equal values keep one label, without a hash |
| Chrome export (since 130) | Read | Leaves out cookies and `Authorization` itself | Bodies, addresses and other headers stay | Nothing |
| Cloudflare HAR sanitizer | Read, archived | Keeps the readable part of a token | Open reports about response fields and bodies | Nothing |

## What makes this one worth using

It keeps a short list of what it knows to be harmless and writes everything else out as a label. A secret under a name nobody thought of cannot stay, because nothing is copied that is not on the list. The output is read again by the same rules before it is offered, and a file that is not understood gives an error and no output.

## Stack

`web`, following stack.md step 1: everything happens in the browser, in a worker, on the machine of the user. Nothing is uploaded, and the policy of the page has `connect-src 'none'`. A command line tool was ruled out for the first version: the idea file asks for a page.

## Scope

- One page: choose a file, see the summary, download the clean file.
- The reader keeps nothing it does not name: a stream of text, entry by entry, so that memory depends on the largest entry and not on the file.
- Kept: method, status, timings, sizes, harmless headers with values that fit a strict grammar, words of a fixed list in paths, names and query names, the shape of JSON, forms and multipart forms.
- Hidden: every other value, as a label in order of first appearance, equal values with one label.
- Choices of the person (keep one header or query parameter everywhere, keep real times) are listed before the download.

## Non goals

- Recording traffic, drawing a waterfall, uploading, detecting kinds of secrets.
- Keeping the content of bodies that are not JSON, forms or multipart forms.
- Files that are not HAR 1.1 or 1.2 in UTF-8.

## Updates

The page is the update: a reload. Nothing is stored in the browser. A copy can be hosted from the tarball of a release.

## Budgets

| Budget | Target | Measured by |
|---|---|---|
| Site size | 100 KB compressed | `make lint` |
| Speed | at least 5 MB/s of input, linear in size | `bench/measure.ts` |
| Memory | does not grow with the input except for the output | `bench/measure.ts` under a limit on the heap |

## Entry points

| Entry | Defence |
|---|---|
| The file the person chooses | Read as a stream of UTF-8 text with a strict JSON reader. Limits on depth (64), on one text (16 million characters, longer ones are replaced by their length), on retained lists (20,000). Not understood means an error and no output. |
| Values inside the file | Never copied. Each place accepts only what a grammar or a fixed list allows. |
| The page | `connect-src 'none'`, trusted types on, no storage, no inline script. The worker is a blob of the page, which inherits the policy, and the only script address that trusted types accept is a blob of the own origin. |
| The output | Read again with the same rules (the clean file must be unchanged by cleaning it once more, apart from labels that already are labels). A difference means no output. |

## Deviations

- Size is a tool but the blueprint is the site blueprint: a page, no server.
- `test/e2e/site.ts` also accepts `blob:` requests of its own origin: reading a chosen file shows up as one in WebKit.
- The unit tests also run in Firefox and WebKit. Coverage uses istanbul for that, because the coverage of v8 works only in Chromium. The contrast test of the colours runs in Chromium only, as it needs its protocol to switch the colour scheme.
- Hosts are not kept as they are, against the example of the idea file: only known words, a known ending and a short list of well known services stay. A host name can name a person or an internal machine.

## Done

- A generator puts a marker into every text of a recorded session in four ways and no marker is in the output in any of nine encodings.
- Two files with other secrets and the same shape give the same bytes.
- Files recorded by Chromium, Firefox and WebKit against a local server with planted values come out without them, match the required fields of HAR 1.2 and are read by Playwright as a replay.
- 200 MB is cleaned without freezing the page.
