// The whole blog in memory, for searching it and following links at once.
import { branch, content, entry, lines, PREVIEWS, preview, title } from "./pages.js";
import { frequencyGroups, prepareQuery } from "./shared/raw-search.js";
import { search } from "./shared/search.js";
import { searchable, searchableNote } from "./shared/words.js";
import { order, post, published, route } from "./site.js";
import { unzip } from "./zip.js";

/** Load the ZIP. Returns what shared/app.js needs from a site. */
export async function open() {
  const response = await fetch("/blog.zip");
  if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
  const files = await unzip(await response.arrayBuffer(), name => /\.(md|json)$/.test(name));
  // What the build knows and the posts do not say.
  const { name: blog, files: places } = JSON.parse(files.find(f => f.name === "blog.json").source);
  // Newest first, which also settles ties.
  const posts = files
    .filter(f => f.name.endsWith(".md"))
    .map(({ name, source }) => {
      const p = { ...post(name, source), files: places[name] };
      return {
        ...p,
        search: {
          title: searchable(p.title),
          text: searchableNote(source).slice(source.length - p.body.length),
        },
      };
    })
    .filter(published)
    .sort(order);
  const notes = posts.map(p => ({ ...p.search, post: p })),
    stats = frequencyGroups(notes.map(n => [n.title, n.text]));
  return {
    title: page => title(page, blog),
    missing: content(null),
    count: n => `${n} matching post${n === 1 ? "" : "s"}`,
    route: url => route(posts, url.pathname),
    post: (page, at) => ({
      html: content(page, posts),
      source: page.post.body,
      start: at ?? undefined,
    }),
    list: page => ({
      html: content(page, posts),
      items: page.items,
      from: Math.min(PREVIEWS, page.items.length),
    }),
    previews: items => items.map(p => preview(p, posts)),
    entry: (p, query, preview) => entry(p, posts, query, preview),
    branch: path => branch(path, posts),
    render: (p, text) => lines(p, posts, text),
    prepare: query => prepareQuery(query, stats),
    search(query) {
      const { hits, ms } = search(notes, query, stats);
      return {
        files: hits.length,
        ms,
        rows: hits.map(({ note, passages, strong }) => ({ item: note.post, passages, strong })),
      };
    },
    passages: rows =>
      rows.map(({ item, passages }) =>
        passages.map(({ start, end }) => ({
          source: item.body,
          start,
          end,
          at: start,
          code: (item.body.slice(0, start).match(/^\s*```/gm)?.length ?? 0) % 2 === 1,
        })),
      ),
  };
}
