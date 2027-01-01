# Context for a new conversation

Written by Claude and updated 2026-12-31. Read README.md first for commands,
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

Steps 1 to 5 of the [plan](#plan) are done, and most of 6. What is left is
deployment. The first prototype is in commit d1a6353.

On 2027-01-01 the content moved to its new layout, which README.md describes. All 55
pages kept their address and text. Since then reference/ and the two compare scripts
differ from content/ on purpose, as in line breaks, and Hugo cannot build `main`.
What was verified before that:

On 2026-12-30, against a Hugo 0.155 build made that evening:

- `npm run compare`: no differences in 263 checks of addresses, order, titles,
  reading times and summaries.
- `npm run compare:posts`: 51 of 55 pages match exactly, ignoring quote style. 9 of
  the 11 differences are `Span<byte>` and similar in two posts, escaped in content/
  after the reference was made. The others are an email address we do not link and
  an empty tbody.
- `npm run check`: all 69 static pages are identical to the ones the browser draws.
  Search, history, themes, no JavaScript and 404 also passed in Chromium.
- `markdown.js`, now in phrase-search, passes 509 of the 652 CommonMark examples, including all 132 for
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
- ../static is copied as it is: /LICENSE.txt, the About photo,
  favicons, and separate apps under /KR, /math and /image. The
  client leaves links to those alone. /KR/ and /KR/help/ were Markdown until
  2027-01-01 and are now plain HTML there, without search.
- Files that no post uses are in ../static/img and ../static/files, so that they stay on
  the site.

## Decisions and why

- **ZIP instead of the context model.** 74 KB larger, but it skips 0.6 s of
  decoding, so it is ready sooner even at 1.6 Mbps. It also suits the no-build
  mode. The context model and SIMD scanner are in commit d1a6353. The context
  model is now in phrase-search.
- **Our own Markdown renderer**, in phrase-search. 5.4 KB after Brotli against marked's 22 KB, no
  dependency, and Obsidian links are part of it. It returns a string so that the
  build and the browser share it.
- **files.json in the ZIP** lists where a post's files are, only for links the
  browser cannot work out from the path, such as `![[photo.jpg]]` in a shared
  folder.
- **No bundler or minifier.** Browsers load the modules as written.
- **No hashed file names.** Cloudflare Pages revalidates everything by default.
- **Search on the main thread.** A few milliseconds at most, and it avoids
  results arriving out of order.
- **Raw HTML in posts is trusted**, as in Hugo with `unsafe: true`.
- **Shared code is a submodule**, phrase-search, which also has the Rust index, the
  Markdown site and the Obsidian plugin. They all rank the same, and a test there
  checks it. Keep what only this blog needs in src/.

## Known gaps

- Images have no width and height, so a page can shift as they load. The build could
  read the sizes.
- Notes at the top of the content folder are not listed until the folder pane is done.
- No links beside headings, which the Hugo theme had on hover.
- No syntax highlighting.
  The live site's monokai colors are hard to read on its light background, so
  copying them as they are is not ideal.

## Next: one frontend with the Markdown site

Agreed with Scott on 2027-01-01. Build it in phrase-search/core/web, for both sites.

- The header of the Markdown site: folder icon, title, wide search box, theme. The links
  to sections go. The folder pane starts closed on every page.
- The top level of the pane is in each page, about 0.1 KB. The rest needs the ZIP.
- Under titles only the date and folder, on both sites. Name an author only if the front
  matter does.
- Formatted previews. `opening` in snippet.js trims them with the DOM, which the build
  does not have, so it has to work on HTML as text.
- Shared code cannot assume that an address follows the folders. `folders` in site.js has
  the address of each.
- Only the blog has a footer, and links to the previous and next post.

Then the GitHub Action, without Hugo and config.yml, and a preview deployment.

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
- **A result's title links to `post/?q=words`**, which marks the words, and a snippet
  adds `&at=` with its place in the Markdown, which opens the post there. This replaces `find`, `match` and the jump links.
- **Navigation API** for links once the ZIP has loaded. Without it, links open the
  static pages, so no fallback code is needed.
- **CSS Custom Highlight API** for highlights, instead of splitting text nodes.
- **Themes:** a switch, with `color-scheme` and `light-dark()`.
- **Footer:** GitHub and email icons. As in the old theme, a script puts the email
  address together so that scrapers do not see it. It is not Cloudflare that hides
  it. Without JavaScript the icon leads to the About page.
- **Unescaped HTML is a mistake in the post**, not something to work around. The
  renderer passes tags through and the build warns about unknown ones.
- **Files in shared folders and posts not called index.md** both have to work, to
  suit Scott's Obsidian vault, which keeps images in img/ at the top.
- **Design:** close to the current site, with simpler HTML underneath.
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
3. Done: write a complete static page for every address, from the same code.
4. Done: new HTML and CSS, theme switch and footer.
5. Done: search within a post, then in-memory navigation.
6. Partly done: redirects, sitemap, 404 page and static files are in the build. Next
   are the GitHub Action and a preview deployment, then the switch. Check Safari and
   Firefox on the preview.
7. No-build mode.

## Working with Scott

He cares about performance and wants numbers, including when an idea does not
pay off. From subtitle-search's guidelines: keep markup semantic and CSS
selectors simple, respect the system's light or dark setting, and highlight
matching terms in titles and text. He commits the work himself.
