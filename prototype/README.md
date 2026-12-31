# Blog without Hugo, in progress

A Node script turns a folder of Markdown into a static site at the same addresses
as the Hugo one. Every page is complete HTML. With JavaScript, posts can be
searched, and the home page loads the whole blog as a ZIP so that search and links
are instant. Needs Node 22. There are no dependencies apart from Playwright, which
two of the checks use. It does not affect the Hugo build or the live site.

Starting a new conversation with Claude? Ask it to read [CONTEXT.md](CONTEXT.md)
first. It has the plan.

```sh
npm run build      # ../content and ../static to dist/
npm run serve      # http://localhost:3966/
npm test
npm run compare    # addresses and listings against a Hugo build in reference/

npm ci && npx playwright install chromium    # once, for these two
npm run compare:posts    # text, tags, links and heading IDs against reference/
npm run check            # dist/ in Chromium
```

The build leaves out drafts and replaces dist/. It stops if a `ref` names a post
that does not exist. It lists missing files, [[links]] that lead nowhere, and tags
that are not HTML, such as an unescaped `Span<byte>`. The ZIP is public, so
anything in it can be read even if no page links to it.

`reference/` is the HTML from a Hugo 0.155 build. Git ignores it. To remake it, run
`hugo` and copy the .html files and sitemap.xml from ../public.

## Content

A post is any .md file. Its title and date come from the front matter, or the title
from the file name. In code, finance, gaming and life, a dated post gets
`/section/year/month/day/title/`. The section is the top folder. Elsewhere the
address follows the folders. `url:` overrides both. Hidden folders such as
.obsidian are skipped.

Images and downloads can live in two places:

- **Beside the post**, if it is an `index.md` in a folder of its own. Everything in
  that folder is published with it.
- **Anywhere else**, such as `img/` at the top. These keep their place in the
  address, as in `/img/photo.jpg`, and are published only if a published post uses
  them, so a draft's images stay private.

`![[photo.jpg]]` and `![](photo.jpg)` are looked up beside the post, then from the
top folder, then by name anywhere. Raw HTML such as `<img src>` is not.

## How it works

- `build.mjs` writes the pages, ZIP, sitemap, redirects and 404 page.
- `page.html` is the page around the content, and `pages.js` makes the content. The
  browser uses `pages.js` too, and the check confirms that both give the same HTML.
- `site.js` handles front matter, addresses, summaries, paging and finding notes.
- `markdown.js` turns Markdown into an HTML string.
- `app.js` runs on every page: theme, email link and the search box.
- `find.js` searches the text on the page and marks matches with the CSS Custom
  Highlight API. It loads on first use.
- `blog.js` loads the ZIP, shows results and takes over links with the Navigation
  API. It runs on listings, and on a post reached from another page here.
- `search.js` and `raw-search.js` rank passages. `snippet.js` renders them.

In a post, Enter and Shift+Enter move between matches. `/` goes to the search box.

## Markdown

CommonMark as people write it, with GitHub's tables, task lists, strikethrough
and bare links. Reference links, footnotes and Obsidian callouts are left out.
HTML passes through, so write `Span\<byte\>` or use a code span.

From Obsidian:

| | |
| --- | --- |
| `[[Note]]`, `[[Note\|text]]` | Link to a post by path, folder name or title |
| `[[Note#Heading]]`, `[[#Heading]]` | Link to a heading |
| `[text](Note.md)` | The same, as a Markdown link |
| `![[photo.jpg]]` | Image, video or audio |
| `![[photo.jpg\|300]]`, `![Alt\|300x200](photo.jpg)` | With a size |

`[text]({{< ref "path" >}})` still works. Embedding one note in another does not.

## Size

After Brotli, without images. Code is as written, not minified.

| | Bytes |
| --- | ---: |
| ZIP of 57 pages | 174995 |
| All code and style | 19445 |
| Home page, with the ZIP and all code | 196849 |
| Longest C# post opened directly | 12836 |
| A page's HTML, median | 2861 |

In Chromium with an empty cache at 1.6 Mbps and 300 ms, pages show in 0.7 s. The home
page has the whole blog ready to search in 1.9 s.
