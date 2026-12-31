# Context for a new conversation

Written 2026-12-30 by Claude at the end of the conversation that built this
prototype. Read README.md first for commands, structure and measurements.
Check anything here against the code before relying on it.

## The idea

Scott's blog is about 400 KB of Markdown. Compressed, all of it is smaller than
many single images. So send the whole blog, and let the browser search it and
build the pages. No inverted index, no server code and no page-by-page HTML.

It grew out of compression and search experiments in the subtitle-search repo.
The aims there still apply: small downloads, simple formats, and search results
whose snippets keep the original formatting, because that is what makes them
easy to understand.

## State

Working: listings, sections, paging, posts, aliases, `ref` links, previous and
next, search with highlighted snippets, jumping from a snippet to its place in
the post, back and forward with scroll position, light and dark, phone widths.

Verified on 2026-12-30:

- `npm run compare` found no differences from a Hugo build in 263 checks of
  addresses, order, titles, reading times and summaries. That build in ../public
  was from September, so run `hugo` first if posts have changed.
- `npm run check` passed in Chromium for all 57 pages.

Not verified:

- Post bodies have been compared with the live site by eye on two posts only.
  marked and Goldmark can differ. ../public has every page's HTML, so an
  automated comparison of the text is possible and would be worth having.
- Firefox and Safari. The model relies on exact double arithmetic, which the
  language specifies, so decoding should match, but nobody has run it there.
- The WASM file was built with Rust 1.91 and lld 15 against a hand-compiled
  `core`, because that machine could not install the WASM target. The rustup
  command in the README is the normal route but has not been tried.

## Facts about the Hugo site

- Cloudflare Pages serves the `gh-pages` branch. A GitHub Action builds it with
  Hugo 0.155.3 whenever `release` is pushed. The repo is public.
- `site.js` hard-codes what ../config.yml sets: 10 posts per page, the four main
  sections, their `/:section/:year/:month/:day/:title/` permalinks and 60-word
  summaries. Drafts are off but **future posts are on**. Change both together.
- The title makes the address, not the folder name, and the front matter date
  wins over the folder's. Titles keep periods, as in `h.265`.
- Same-day posts sort by title. Summaries come from the theme's
  `fancySummary.html`, which counts words in the HTML, so each link adds one.
- `ref` paths ignore case. One post refers to `Win95-on-DOSBox`.
- ../static holds things this build does not copy: /LICENSE.txt, the About photo,
  favicons, and separate apps under /KR, /math, /wordle-analyze and /image. The
  client leaves links to those alone.
- One draft exists, gaming/2021/2022-01-01-kingdom-rush. It is already readable
  in the public repo but is not on the site.
- Two links have no file, here and apparently on the live site:
  `files/photo-optimizer.zip` in code/2021/2021-05-28-photo-optimization and
  `files/144_60M.TDT` in gaming/2021/2021-03-12-return-to-simtower.

## Decisions and why

- **Context model instead of Brotli.** 19 KB smaller and needs nothing from the
  host, but costs about 0.6 s of decoding and 3 MB of tables. If the host can
  send Brotli, that is a reasonable swap: replace `solid.js` with splitting the
  text at NULs. Range requests are only worth it for much larger collections.
  subtitle-search has a seekable version in other/experiments/context-model.
- **Newest first in the bundle**, so the home page appears early. Old posts wait
  for nearly the whole decode.
- **Search on the main thread.** A few milliseconds at most, and it avoids
  results arriving out of order.
- **Regex is the default engine.** SIMD is about twice as fast, but both are too
  quick to notice. It is there as an experiment.
- **Rendered snippets.** Whole source lines go through the Markdown renderer, get
  highlighted, and are then trimmed around the best match. If the match was only
  in hidden text such as a link target, the raw source is shown.
- **Raw HTML in posts is trusted**, as in Hugo with `unsafe: true`.
- `vendor/` files are copies from subtitle-search. `raw-search` mirrors that
  project's Rust ranking, so prefer fixing it there and copying it again. The
  context model's constants are part of the file format.

## Known gaps

- Without JavaScript every page is an empty shell. No link previews, feed,
  sitemap or canonical tags. This is the main obstacle to using it for real.
- marked is 74 KB of the 96 KB app.js before compression. A smaller renderer is the
  clearest way to cut code size.
- No syntax highlighting, theme switch, footer icons, tag or category pages.
  The live site's monokai colors are hard to read on its light background, so
  copying them as they are is not ideal.

## Next steps to discuss

1. **Keep HTML for every page.** Two ways:
   - Let Hugo keep building the site, and add this bundle for instant search and
     navigation. Hugo already writes HTML, RSS and a sitemap, so this is probably
     the least work and the safest to ship.
   - Write a page per post here. `render.js` needs a DOM, so this means a DOM
     library in the build or moving its typography and heading IDs into marked.
2. Compare rendered post text with ../public for every page.
3. Copy ../static so the local site is complete.
4. Try Safari and Firefox, then a preview deployment.

## Working with Scott

He cares about performance and wants numbers, including when an idea does not
pay off. From subtitle-search's guidelines: keep markup semantic and CSS
selectors simple, respect the system's light or dark setting, and highlight
matching terms in titles and text. He commits the work himself.
