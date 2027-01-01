// The whole blog in memory, for searching it and following links at once.
import { body, byline, content, title } from "./pages.js";
import { escape } from "./shared/markdown.js";
import { frequencyGroups, prepareQuery } from "./shared/raw-search.js";
import { search } from "./shared/search.js";
import { searchable, searchableNote } from "./shared/words.js";
import { order, post, published, route, summary } from "./site.js";
import { unzip } from "./zip.js";

/** Load the ZIP. Returns what shared/app.js needs from a site. */
export async function open() {
  const response = await fetch("/blog.zip");
  if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
  const files = await unzip(await response.arrayBuffer(), name => /\.(md|json)$/.test(name));
  const places = JSON.parse(files.find(f => f.name === "files.json")?.source ?? "{}");
  // Newest first, which also settles ties.
  const posts = files.filter(f => f.name.endsWith(".md")).map(({ name, source }) => {
    const p = { ...post(name, source), files: places[name] };
    return { ...p, search: { title: searchable(p.title), text: searchableNote(source).slice(source.length - p.body.length) } };
  }).filter(published).sort(order);
  const notes = posts.map(p => ({ ...p.search, post: p })), stats = frequencyGroups(notes.map(n => [n.title, n.text]));
  return {
    title, missing: content(null),
    count: n => `${n} matching post${n === 1 ? "" : "s"}`,
    route: url => route(posts, url.pathname),
    post: (page, at) => ({ html: content(page, posts), source: page.post.body, start: at ?? undefined }),
    list: page => ({ html: content(page, posts), items: page.all, from: page.from + page.items.length }),
    previews: items => items.map(p => Object.assign(document.createElement("p"), { textContent: summary(p.body) })),
    entry: (p, query) => `<h2><a href="${p.url}${query}">${escape(p.title)}</a></h2>\n${byline(p)}`,
    render: (p, text) => body({ ...p, body: text }, posts),
    prepare: query => prepareQuery(query, stats),
    search(query) {
      const { hits, ms } = search(notes, query, stats);
      return { files: hits.length, ms, rows: hits.map(({ note, passages, strong }) => ({ item: note.post, passages, strong })) };
    },
    passages: rows => rows.map(({ item, passages }) => passages.map(({ start, end }) => ({ source: item.body, start, end, at: start,
      code: (item.body.slice(0, start).match(/^\s*```/gm)?.length ?? 0) % 2 === 1 }))),
  };
}
