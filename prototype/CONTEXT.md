# Context for a new conversation

Written by Claude and updated 2026-12-30. Read README.md first for commands,
structure and measurements. Check anything here against the code before relying
on it.

## The idea

Scott's blog is about 400 KB of Markdown. Compressed, all of it is smaller than
many single images. So send the whole blog, and let the browser search it and
build the pages. No inverted index, no server code and no page-by-page HTML.

It grew out of compression and search experiments in the subtitle-search repo.
The aims there still apply: small downloads, simple formats, and search results
whose snippets keep the original formatting, because that is what makes them
easy to understand.

## State

Steps 1 to 3 of the [plan](#plan) are partly done: the reference build, the
removals, ZIP and the new Markdown renderer. The site is still built in the
browser from an empty shell. Static pages are next.

Verified on 2026-12-30, against a Hugo 0.155 build made that evening:

- `npm run compare`: no differences in 263 checks of addresses, order, titles,
  reading times and summaries.
- `npm run compare:posts`: 51 of 55 pages match exactly, ignoring quote style.
  The 11 differences left are deliberate or invisible. We show `Span<byte>` where
  Hugo loses the tag, do not link `wg-quick@wg0.service` as an email address, and
  leave out an empty tbody.
- `npm run check` passed in Chromium for all 57 pages.
- `markdown.js` passes 509 of the 652 CommonMark examples, including all 132 for
  emphasis. Most of the rest use reference links or odd HTML. Random input of up
  to 40 pieces took at most 5 ms.

Not verified: Firefox and Safari. Two pages have nothing to compare with.
pacifica/_index has no body, and the KR list page replaces KR/root when Hugo runs
on a Mac's case-insensitive disk.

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

- **ZIP instead of the context model.** 74 KB larger, but it skips 0.6 s of
  decoding, so it is ready sooner even at 1.6 Mbps. It also suits the no-build
  mode. The context model and SIMD scanner are in commit d1a6353 and belong in
  subtitle-search.
- **Our own Markdown renderer.** 5.4 KB after Brotli against marked's 22 KB, no
  dependency, and Obsidian links are part of it. It returns a string so that the
  build and the browser share it.
- **`![[photo.jpg]]` is resolved in the build**, which rewrites it with the path
  inside the post's folder. The browser does not know which files exist.
- **No bundler or minifier.** Browsers load the modules as written.
- **No hashed file names.** Cloudflare Pages revalidates everything by default.
- **Search on the main thread.** A few milliseconds at most, and it avoids
  results arriving out of order.
- **Raw HTML in posts is trusted**, as in Hugo with `unsafe: true`.
- `raw-search.js` is a copy from subtitle-search and mirrors that project's Rust
  ranking, so prefer fixing it there and copying it again.

## Known gaps

- Without JavaScript every page is an empty shell. No link previews, feed,
  sitemap or canonical tags. This is the main obstacle to using it for real.
- No syntax highlighting, theme switch or footer icons yet.
  The live site's monokai colors are hard to read on its light background, so
  copying them as they are is not ideal.

## Plan

Agreed with Scott on 2026-12-30. See the order of work for progress.

### Goals

1. Replace Hugo. One Node script writes the whole site, with no theme and few
   dependencies.
2. Every page is complete HTML with a title, description, canonical link and
   preview tags. It reads well without JavaScript and search engines can index it.
3. JavaScript adds search and faster navigation. If it fails, links still work.
4. Simple, idiomatic HTML from the Markdown. CSS adapts to the HTML, not the
   other way round. Prefer new browser APIs to code.
5. The same client can run a blog with no build step: a page shell and a ZIP of
   Markdown on any static host, without the indexing and previews.

### Decided

- **When the blog loads:** on a listing, or on a post reached from another post
  (`document.referrer` is this site). Someone who reads one post never downloads
  the ZIP.
- **Search on a post covers only that post.** Highlight every match and scroll to
  the best one. The empty box says "Search this post". A button beside it, or a
  link under the results, offers "Search all posts" for the same words.
- **Search on a listing covers everything.**
- **A result links to `post/?q=words`**, and the post runs its own search from
  that. This replaces `find`, `match` and the jump links.
- **Navigation API** for links once the ZIP has loaded. Without it, links open the
  static pages, so no fallback code is needed.
- **CSS Custom Highlight API** for highlights, instead of splitting text nodes.
- **Themes:** a switch, with `color-scheme` and `light-dark()`.
- **Footer:** GitHub and email icons. The address is scottlo@outlook.com as a plain
  `mailto:`. Cloudflare's email obfuscation is expected to hide it, so check that
  on the preview. The live site's email link is broken: it goes to `obfuscated`.
- **Removed:** smart quotes, SIMD, RSS and the LinkedIn icon.
- **Also ship** a real 404.html, `_redirects` for the two aliases, a sitemap,
  robots.txt and everything in ../static. Skip the empty tag, category and series
  pages.
- **No-build mode:** Markdown in the ZIP, images beside it as ordinary files, and
  addresses that follow the folders so relative image links work.

### Numbers behind it

| Markdown of 57 pages | Bytes |
| --- | ---: |
| Context model | 101346 |
| Brotli 11 | 120780 |
| One gzip stream | 144751 |
| ZIP, one entry per page | 176039 |

- A post's body is 2.0 KB after Brotli at the median, 4.4 KB at the 90th
  percentile and 9.0 KB at most.
- Cloudflare Pages allows 25 MiB per file and answers range requests with the
  whole file. ../content is 77 MB with images, so images cannot go in the ZIP.
- The posts use few Markdown features: paragraphs, headings, lists, tables,
  fenced code, links, images, bold, italic, inline code and some raw HTML.

### Order of work

1. Done: save a Hugo build in reference/.
2. Done: remove SIMD, smart quotes, the context model, marked and esbuild. Use ZIP.
3. Write a complete static page for every address, from the same code.
4. New HTML and CSS, theme switch and footer.
5. Search within a post, then in-memory navigation.
6. Redirects, sitemap, 404 page, static files and the GitHub Action. Preview
   deployment, then switch.
7. No-build mode.

## Working with Scott

He cares about performance and wants numbers, including when an idea does not
pay off. From subtitle-search's guidelines: keep markup semantic and CSS
selectors simple, respect the system's light or dark setting, and highlight
matching terms in titles and text. He commits the work himself.
