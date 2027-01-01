// The contents of <main> for each kind of page, as HTML. The build writes them
// into files and the browser draws the same thing when it follows a link.
import { escape, markdown } from "./shared/markdown.js";
import { fileUrl, find, folders, minutes, neighbors, NAME, refs, summary } from "./site.js";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export const body = (p, posts) => markdown(refs(p.body), name => find(posts, name), src => p.files?.[src] ?? fileUrl(p, src));

export function byline(p) {
  const date = p.time && `<time datetime="${new Date(p.time).toISOString().slice(0, 10)}">${day.format(p.time)}</time>`;
  return `<p class="meta">${[date, `${minutes(p.body)} min`, escape(p.author)].filter(Boolean).join(" · ")}</p>`;
}
// Links to the folders that a page is in. The page of a folder is not in itself.
const crumbs = (p, posts) => `<nav class="crumbs">${['<a href="/">Home</a>', ...(p ? folders(posts) : [])
  .filter(f => `${p.folder}/`.startsWith(`${f.path}/`) && f.url !== p.url).map(f => `<a href="${f.url}">${escape(f.title)}</a>`)].join(" » ")}</nav>`;
const pager = (before, after) => before || after ? `<nav class="pager">${before ?? ""}${after ?? ""}</nav>` : "";

function list({ base, page, items, more, title }) {
  const link = (n, rel, text) => `<a rel="${rel}" href="${n === 1 ? base : `${base}page/${n}/`}">${text}</a>`;
  return [title && `${crumbs()}\n<h1>${escape(title)}</h1>`,
    ...items.map(p => `<article>\n<h2><a href="${p.url}">${escape(p.title)}</a></h2>\n${byline(p)}\n<p>${escape(summary(p.body))}</p>\n</article>`),
    pager(page > 1 && link(page - 1, "prev", "« Prev page"), more && link(page + 1, "next", "Next page »"))].filter(Boolean).join("\n");
}
function post(p, posts) {
  const { older, newer } = neighbors(posts, p);
  const link = (p, rel, text) => p && `<a rel="${rel}" href="${p.url}"><small>${text}</small> ${escape(p.title)}</a>`;
  return `<article>\n${crumbs(p, posts)}\n<h1>${escape(p.title)}</h1>\n${byline(p)}\n${body(p, posts)}\n</article>\n` +
    pager(link(older, "prev", "« Previous post"), link(newer, "next", "Next post »"));
}

/** `page` comes from route() in site.js. */
export function content(page, posts) {
  if (!page) return '<h1 class="missing">404</h1>';
  return page.type === "list" ? list(page) : post(page.post, posts);
}
export function title(page) {
  const own = !page ? "Page not found" : page.type === "post" ? page.post.title : page.query ?? page.title;
  return own ? `${own} | ${NAME}` : NAME;
}
export const placeholder = page => page?.type === "post" ? "Search this post" : "Search";
