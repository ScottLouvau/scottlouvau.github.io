// The contents of <main> for each kind of page, as HTML. The build writes them
// into files and the browser draws the same thing when it follows a link.
import { escape, markdown, textOf } from "./shared/markdown.js";
import { missing, pages, title as tab } from "./shared/pages.js";
import { elsewhere, opening } from "./shared/preview.js";
import { fileUrl, libraryOf, neighbors } from "./site.js";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const shared = posts =>
  pages(libraryOf(posts), time => [new Date(time).toISOString().slice(0, 10), day.format(time)]);

export const body = (p, posts, options) =>
  markdown(
    p.body,
    name => libraryOf(posts).find(p, name),
    src => p.files?.[src] ?? fileUrl(p, src),
    options,
  );
/** For a few lines of a post, with its empty lines. */
export const lines = (p, posts, text) =>
  elsewhere(body({ ...p, body: text }, posts, { gaps: true }), p.url);
export const preview = (p, posts) => opening(text => lines(p, posts, text), p.body, p.title);
export const entry = (p, posts, ...rest) => shared(posts).entry(p, ...rest);
export const branch = (path, posts) => shared(posts).branch(path);

/** The preview as plain text, for search engines. */
export const description = (p, posts) =>
  textOf(preview(p, posts).replace(/<\/(p|li|h\d|t[dh]|pre)>|<br[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

// A list starts with this many previews. The rest are only titles until the blog is here,
// for search engines and browsers without JavaScript.
export const PREVIEWS = 10;

function list({ folder, items }, posts) {
  const entries = items
    .slice(0, PREVIEWS)
    .map(p => `<article>${entry(p, posts, "", preview(p, posts))}</article>`);
  const rest = items.slice(PREVIEWS).map(p => `<li><a href="${p.url}">${escape(p.title)}</a></li>`);
  if (rest.length) entries.push(`<ul class="rest">\n${rest.join("\n")}\n</ul>`);
  return [shared(posts).head(folder), ...entries].filter(Boolean).join("\n");
}

function post(p, posts) {
  const { older, newer } = neighbors(posts, p);
  const link = (p, rel, text) =>
    p && `<a rel="${rel}" href="${p.url}"><small>${text}</small> ${escape(p.title)}</a>`;
  const links = [link(older, "prev", "« Previous post"), link(newer, "next", "Next post »")];
  const pager = older || newer ? `<nav class="pager">${links.filter(Boolean).join("")}</nav>` : "";
  return `${shared(posts).post(p, body(p, posts))}\n${pager}`;
}

/** `page` comes from route() in site.js. */
export function content(page, posts) {
  if (!page) return missing;
  return page.type === "list" ? list(page, posts) : post(page.post, posts);
}
/** What the tab says, on a blog with this name. */
export const title = (page, name) =>
  tab(
    !page ? "Page not found" : page.type === "post" ? page.post.title : (page.query ?? page.title),
    name,
  );
export const placeholder = page =>
  page?.type === "post" ? "Search this post" : "Search all posts";
