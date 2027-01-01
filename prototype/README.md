# Blog without Hugo, in progress

A Node script turns a folder of Markdown into a static site at the same addresses
as the Hugo one. Every page is complete HTML. With JavaScript, posts can be
searched, and the home page loads the whole blog as a ZIP so that search and links
are instant. Needs Node 22. There are no dependencies apart from Playwright, which
two of the checks use. The live site is still the Hugo build of the `release` branch.

Starting a new conversation with Claude? Ask it to read [CONTEXT.md](CONTEXT.md)
first. It has the plan.

The search, results, Markdown renderer and styles come from
[phrase-search](https://github.com/ScottLouvau/phrase-search), a submodule at the top of
this repo. After cloning, run `git submodule update --init`. The [main README](../README.md#update-phrase-search)
says how to move to a newer version.

```sh
npm run build      # ../content and ../static to dist/
npm run corpus     # only dist/blog.zip, after editing posts
npm run serve      # http://localhost:3966/
npm test
npm run compare    # addresses and listings against a Hugo build in reference/

npm ci && npx playwright install chromium    # once, for these two
npm run compare:posts    # text, tags, links and heading IDs against reference/
npm run check            # dist/ in Chromium
```

The build leaves out drafts and replaces dist/. It stops if a `ref` names a post
that does not exist. It lists files and links that lead nowhere, and tags
that are not HTML, such as an unescaped `Span<byte>`. The ZIP is public, so
anything in it can be read even if no page links to it.

`node build.mjs corpus <content folder> <blog.zip>` writes the ZIP anywhere. It does not
make or update any pages.

`reference/` is the HTML from a Hugo 0.155 build. Git ignores it. To remake it, run
`hugo` and copy the .html files and sitemap.xml from ../public.

## Content

A post is any .md file. Its title and date come from the front matter, or the title
from the file name. In code, finance, gaming and life, a dated post gets
`/section/year/month/day/title/`. The section is the top folder. Elsewhere the
address follows the folders. `url:` overrides both. Hidden folders such as
.obsidian are skipped.

Files have the names of their posts, without characters that Obsidian or a disk does not
allow. `title:` has the exact title, and the address comes from that.

A folder's page lists the posts in it and the folders below. An `_index.md` changes that:

- **With text**, it is the page of the folder, as for Retire Early.
- **Without any**, its `title:` and `url:` are for the list, as for Pacifica.

The home page has every post with a date. Others, such as About, are only in their folder.

Images and downloads can live in two places:

- **Beside the post**, if it is an `index.md` in a folder of its own. Everything in
  that folder is published with it.
- **Anywhere else**, such as `img/` at the top. These keep their place in the
  address, as in `/img/photo.jpg`, and are published only if a published post uses
  them, so a draft's images stay private.

`![[photo.jpg]]` and `![](photo.jpg)` are looked up beside the post, then from the
top folder, then by name anywhere. Raw HTML such as `<img src>` is not, so give it the full
address, as in `/img/photo.jpg`. Files it uses are published too.

`../static` is for what is published whether or not a post uses it, such as the apps in KR
and math. Its `_redirects` has the old addresses of files that moved, and the build adds
those in `aliases:`. The same address for two different files in content/ and static/
stops the build.

## How it works

- `build.mjs` writes the pages, ZIP, sitemap, redirects and 404 page.
- `page.html` is the page around the content, and `pages.js` makes the content. The
  browser uses `pages.js` too, and the check confirms that both give the same HTML.
- `site.js` handles front matter, addresses, paging and descriptions for search engines.
- `app.js` runs on every page. It has the email link and starts the shared code.
- `blog.js` loads the ZIP and tells the shared code how to search and draw posts. It
  loads on listings, and on a post reached from another page here.
- `shared` links to phrase-search/core/web, and the build copies it to app/shared.
  `app.js` there has the theme, search box and links, `tree.js` the folder pane, `views.js`
  lists and results, `find.js` matches on the page, `snippet.js` passages, and `search.js`
  ranking. The build uses `markdown.js`, `pages.js`, `preview.js` and `library.js` too.

The folder pane starts closed. Each page has its top level, and opening it loads the ZIP for
the rest. Without JavaScript the top level shows as links. The line under a title names an
author only if `author:` is in the front matter.

Listings add more posts as you scroll. The pages behind them, such as /page/2/, are for
search engines and browsers without JavaScript.

In a post, Enter and Shift+Enter move between matches. `/` goes to the search box.

## Markdown

CommonMark as people write it, with GitHub's tables, task lists, strikethrough
and bare links. Every newline in a paragraph shows, as in Obsidian. Reference links, footnotes and Obsidian callouts are left out.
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
| ZIP of 56 pages | 171062 |
| All code and style | 38463 |
| Home page, with the ZIP and all code | 211968 |
| Longest C# post opened directly | 16844 |
| A page's HTML, median | 3270 |

In Chromium with an empty cache at 1.6 Mbps and 300 ms, pages show in 0.7 s. The home
page has the whole blog ready to search in 1.8 s.
