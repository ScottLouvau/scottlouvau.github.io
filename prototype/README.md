# Blog without Hugo, in progress

The server sends a page shell, a few JavaScript modules and one ZIP of Markdown.
The browser builds the listings, posts and search from it, at the same addresses
as the Hugo site. Needs Node 22. There are no dependencies apart from Playwright,
which two of the checks use. It does not affect the Hugo build or the live site.

Starting a new conversation with Claude? Ask it to read [CONTEXT.md](CONTEXT.md)
first. It has the plan.

```sh
npm run build      # ../content to dist/, including images
npm run serve      # http://localhost:3966/
npm test
npm run compare    # addresses and listings against a Hugo build in reference/

npm ci && npx playwright install chromium    # once, for these two
npm run compare:posts    # text, tags, links and heading IDs against reference/
npm run check            # every page and search in Chromium
```

The build leaves out drafts and their files. It stops if a post links to a note
that does not exist, and lists links to files that are missing. Images and
downloads are copied beside each post, or skipped with
`node build.mjs ../content dist --no-files`. The ZIP is public, so anything in it
can be read even if no page links to it.

`reference/` is the HTML from a Hugo 0.155 build. Git ignores it. To remake it, run
`hugo` and copy the .html files and sitemap.xml from ../public.

## How it works

- `site.js` follows Hugo for front matter, addresses, aliases, summaries, reading
  times and paging. The build uses it too.
- `markdown.js` turns Markdown into an HTML string, in Node or the browser.
- `zip.js` reads the ZIP with the browser's own decompression.
- `search.js` ranks posts by scanning them with `raw-search.js`.
- `render.js` highlights words, even where formatting splits them, and makes
  snippets from the matching source lines so they keep their form.

A link that is not one of these pages, such as a download or /KR/animate, goes
to the server as usual.

## Markdown

CommonMark as people write it, with GitHub's tables, task lists, strikethrough
and bare links. Reference links, footnotes and Obsidian callouts are left out.
Only real HTML tags count as HTML, so `Span<byte>` shows as written.

From Obsidian:

| | |
| --- | --- |
| `[[Note]]`, `[[Note\|text]]` | Link to a post by path, folder name or title |
| `[[Note#Heading]]`, `[[#Heading]]` | Link to a heading |
| `[text](Note.md)` | The same, as a Markdown link |
| `![[photo.jpg]]` | Image, video or audio from anywhere in the post's folder |
| `![[photo.jpg\|300]]`, `![Alt\|300x200](photo.jpg)` | With a size |

`[text]({{< ref "path" >}})` still works. Embedding one note in another does not.

## Size

Bytes for 57 pages. Code is as written, not minified, after Brotli.

| | Now | First prototype |
| --- | ---: | ---: |
| Markdown | 174988 (ZIP) | 101346 (context model) |
| Code, style and page | 17774 | 37167 |
| Total download | 192762 | 138513 |
| Unpacking, in Chromium | 0.05 s | about 0.6 s |
| Everything ready, 1.6 Mbps and 300 ms | 1.7 s | 2.2 s |
