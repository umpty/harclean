<img src=".github/logo.svg" width="72" height="72" alt="">

# harclean

Makes a HAR file safe to share by keeping only what is known to be harmless.

## Install and update

Open <https://umpty.github.io/harclean/>. A reload is the update.

To host it yourself, unpack `harclean-v<version>.tar.gz` from the [latest release](https://github.com/umpty/harclean/releases/latest) and serve the directory in it with any web server. Replace the directory to update.

## Usage

Open the page, choose a HAR file (Developer tools, Network, save all as HAR), check the summary, download the clean file. The original is never changed, and nothing leaves the page.

```
rec-webkit.har   7 requests   16 KB -> 11 KB
Kept          method, status, timings, sizes, 92 known header values
Hidden        84 values
Equal values  <v1> occurs in 7 requests
Bodies        shape only, 23 values
Read again    7 of 7 requests
```

What stays is on a short list. Everything else becomes a label such as `<v17>` or `{v17}`, numbered in order of first appearance, so equal values have the same label and two files with other secrets and the same shape give the same bytes.

| Part | Kept | Hidden |
|---|---|---|
| Address | scheme, port, known words of a path, a known ending of a host, the query values `true false 0 1 asc desc` | the rest of the host, other path parts, all other query values, user names, passwords, fragments |
| Headers | known names, and values that fit a strict form (types, encodings, cache rules, flags of cookies) | all other values, cookie values, unknown names |
| Bodies | the shape of JSON, forms and multipart forms, text lengths rounded up to a power of two | every value, keys that are not common words, all other kinds of body |
| Times | offsets from the first request, in UTC | real dates and time zones |
| Sizes | rounded up to a power of two (at least 8): the sizes of requests and answers, bodies, transfers and `Content-Length` | exact sizes |
| Failed requests | status, and the text of the failure when it is on a fixed list of `net::ERR_` names, else `net::ERR_FAILED`; with status 0 and no recorded reason the status text is `no answer recorded` | other texts of errors |
| Everything else | status, timings | cookies, addresses of servers, comments, unknown fields, messages of web sockets |

The page lists the names it hid. Show reveals a name on the page only. Keep first shows every value it would release, in full, with where it stands and in how many requests, and says when a value looks like a secret. Only a second click keeps it. Every choice, with its values, stays listed beside Download, and Keep real times is a choice too. Every change takes Download away until the new result is ready and read again. The file is always offered as `recording-clean.har`, whatever the original was called.

A file that is not valid JSON, not UTF-8, or not a HAR file gives an error and no download. The clean file is read again with the same rules before it is offered. If that finds a difference, nothing is written.

Removing the values does not end a session that was already shared. Sign out of it.

A file of 200 MB is read as a stream in a worker, so the page stays usable. The worker is made from a blob of the page itself, so the policy of the page (`connect-src 'none'`) holds for it too.

## Development

```sh
make setup
make dev
make check
```

Vite builds the site. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
