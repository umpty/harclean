<img src=".github/logo.svg" width="72" height="72" alt="">

# harclean

Makes a HAR file safe to share by keeping only what is known to be harmless.

Not released yet.

## Install and update

Open <https://umpty.github.io/harclean/>. A reload is the update.

To host it yourself, unpack `harclean-v<version>.tar.gz` from the [latest release](https://github.com/umpty/harclean/releases/latest) and serve the directory in it with any web server. Replace the directory to update.

## Usage

Type a name. The page greets it, and remembers it in the browser.

## Development

```sh
make setup
make dev
make check
```

Vite builds the site. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
