// The contents of <main> for each kind of page, as HTML. The build writes them
// into files and the browser draws the same thing when it follows a link.
import { escape, markdown } from "./shared/markdown.js";
import { missing, pages, title as tab } from "./shared/pages.js";
import { elsewhere, opening } from "./shared/preview.js";
import { fileUrl, libraryOf, neighbors, NAME, refs } from "./site.js";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const shared = posts => pages(libraryOf(posts), time => [new Date(time).toISOString().slice(0, 10), day.format(time)]);

export const body = (p, posts, options) => markdown(refs(p.body), name => libraryOf(posts).find(p, name), src => p.files?.[src] ?? fileUrl(p, src), options);
/** For a few lines of a post, with its empty lines. */
export const lines = (p, posts, text) => elsewhere(body({ ...p, body: text }, posts, { gaps: true }), p.url);
export const preview = (p, posts) => opening(text => lines(p, posts, text), p.body, p.title);
export const entry = (p, posts, ...rest) => shared(posts).entry(p, ...rest);
export const branch = (path, posts) => shared(posts).branch(path);

const pager = (before, after) => before || after ? `<nav class="pager">${before || ""}${after || ""}</nav>` : "";

function list({ url, folder, page, items, more, title }, posts) {
  const link = (n, rel, text) => `<a rel="${rel}" href="${n === 1 ? url : `${url}page/${n}/`}">${text}</a>`;
  return [shared(posts).head(folder, title),
    ...items.map(p => `<article>${entry(p, posts, "", preview(p, posts))}</article>`),
    pager(page > 1 && link(page - 1, "prev", "« Prev page"), more && link(page + 1, "next", "Next page »"))].filter(Boolean).join("\n");
}
function post(p, posts) {
  const { older, newer } = neighbors(posts, p);
  const link = (p, rel, text) => p && `<a rel="${rel}" href="${p.url}"><small>${text}</small> ${escape(p.title)}</a>`;
  return `${shared(posts).post(p, body(p, posts))}\n` + pager(link(older, "prev", "« Previous post"), link(newer, "next", "Next post »"));
}

/** `page` comes from route() in site.js. */
export function content(page, posts) {
  if (!page) return missing;
  return page.type === "list" ? list(page, posts) : post(page.post, posts);
}
export const title = page => tab(!page ? "Page not found" : page.type === "post" ? page.post.title : page.query ?? page.title, NAME);
export const placeholder = page => page?.type === "post" ? "Search this post" : "Search all posts";
