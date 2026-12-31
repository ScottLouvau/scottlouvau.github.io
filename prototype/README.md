# Client-rendered blog prototype

The server sends one compressed file of Markdown, a page shell, CSS and
JavaScript. The browser builds the listings, posts and search from it, at the
same addresses as the Hugo site. Needs Node 22. It does not affect the Hugo
build or the live site.

Starting a new conversation with Claude? Ask it to read [CONTEXT.md](CONTEXT.md)
first.

```sh
npm ci
npm run build      # ../content to dist/, including images
npm run serve      # http://localhost:3966/
npm test
npm run compare    # addresses and listings against ../public, after running hugo
npm run check      # every page in Chromium, after npx playwright install chromium
npm run bench      # regex against SIMD
```

The build leaves out drafts and their files, joins the rest newest first and
compresses it. It checks the round trip before writing. Images and downloads
are copied beside each post, or skipped with `node build.mjs ../content dist
--no-files`. The bundle is public, so anything in it can be read even if no page
links to it.

## How it works

- `worker.js` decodes the bundle and hands over posts every 30 ms. The home
  page needs only the first ten, so it appears before the rest is decoded.
- `solid.js` codes the whole blog as one stream with the context-mixing model
  in `vendor/context-model.mjs`. The build encodes with the same code.
- `site.js` follows Hugo for front matter, addresses, aliases, `ref` links,
  summaries, reading times and paging. The build uses it too.
- `render.js` turns Markdown into DOM with marked, adds smart quotes and heading
  IDs, and highlights words even where formatting splits them.
- `search.js` ranks posts by scanning them with `vendor/raw-search.cjs`. Snippets
  render the matching source lines, so lists, tables, code and links keep
  their form.
- `simd.js` and `scan.rs` are a second engine. Click the engine's name above
  the results to switch.

A link that is not one of these pages, such as a download or /KR/animate, goes
to the server as usual.

## Hosting

Serve hashed files as immutable and revalidate `index.html`. Unknown addresses
must return `index.html`. Cloudflare Pages does that only when there is no
404.html, and the Hugo output has one.

## Size

Bytes for 57 pages, 401395 of Markdown. Code sizes are after Brotli.

| | Bytes |
| --- | ---: |
| Markdown, context model | 101346 |
| Markdown, Brotli 11 for comparison | 120780 |
| Markdown, gzip 9 for comparison | 144751 |
| app.js, three quarters of it marked | 31134 |
| worker.js | 4314 |
| style.css and index.html | 1597 |
| Total download | 138391 |

## Load time

Chromium 159 on an x86 cloud VM with simulated networks and an empty cache.

| Network | Home page shown | Old post shown | Everything ready |
| --- | ---: | ---: | ---: |
| Local | 0.4 s | 0.8 s | 0.9 s |
| 9 Mbps, 170 ms | 0.8 s | 1.2 s | 1.3 s |
| 1.6 Mbps, 300 ms | 1.5 s | 2.0 s | 2.0 s |

Decoding takes about 0.6 s of that on this machine.

## Search engines

Both return the same posts, scores and offsets for the benchmark queries and
2400 random ones. Times are for a whole search in Node on an ARM Linux VM.

| | Regex | SIMD |
| --- | ---: | ---: |
| Median of 14 queries | 0.44 ms | 0.22 ms |
| Slowest | 3.9 ms | 1.7 ms |

Scoring common words takes most of the time, so a faster scanner has little left
to save at this size. `scan.rs` handles up to eight terms, and longer queries use
the regex engine. After changing it, rebuild with

```sh
rustup target add wasm32-unknown-unknown
rustc --edition 2024 --crate-type cdylib --target wasm32-unknown-unknown \
  -C opt-level=3 -C panic=abort -C strip=symbols \
  -C target-feature=+simd128,+bulk-memory src/scan.rs -o src/scan.wasm
```
