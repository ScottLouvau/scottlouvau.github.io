// What the build and the browser both need to know about the posts.
import { library } from "./shared/library.js";

/** Split a post into its front matter, which is flat apart from lists of strings, and the rest. */
export function frontMatter(source) {
  const match = /^\ufeff?---\r?\n([^]*?)\r?\n---[^\S\n]*(?:\r?\n|$)/.exec(source);
  const meta = {};
  if (!match) return { meta, body: source };
  let key;
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^(\w+):\s*(.*)$/.exec(line);
    const item = /^\s*-\s+(.*)$/.exec(line);
    const value = (field?.[2] ?? item?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
    if (field)
      meta[(key = field[1])] = /^\[.*\]$/.test(value)
        ? value
            .slice(1, -1)
            .split(",")
            .map(v => v.trim().replace(/^(["'])(.*)\1$/, "$2"))
            .filter(Boolean)
        : value;
    else if (item && key) (meta[key] ||= []).push(value);
  }
  return { meta, body: source.slice(match[0].length) };
}

/** A title as part of an address. */
export const slug = title =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s._-]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-");

/**
 * The address of a post. One with a date has that after its top folder, and its title. Others
 * follow the folders. `url:` in the front matter overrides both.
 */
function address(path, meta) {
  if (meta.url) return meta.url.replace(/\/*$/, "/");

  const parts = path.replace(/(^|\/)_index\.md$|\.md$/, "").split("/");
  const day = /^(\d{4})-(\d\d)-(\d\d)/.exec(meta.date ?? "");
  const dated = () => [
    ...(parts.length > 1 ? [slug(parts[0])] : []),
    ...day.slice(1),
    slug(meta.title),
  ];
  return `/${(day ? dated() : parts.map(slug)).join("/")}/`;
}

/** What there is to know about a post, from its path in the content folder and its text. */
export function post(path, source) {
  const { meta, body } = frontMatter(source);
  // Without a title, use the name of the file, or of the folder for an index.
  meta.title ||= path
    .replace(/\/_index\.md$|\.md$/, "")
    .split("/")
    .at(-1);
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const index = /(^|\/)_index\.md$/.test(path);
  return {
    path,
    body,
    source,
    title: meta.title,
    url: address(path, meta),
    time: meta.date ? Date.parse(/T/.test(meta.date) ? meta.date + "Z" : meta.date) : null,
    author: meta.author,
    aliases: [meta.aliases ?? []].flat(),
    draft: meta.draft === "true",
    folder,
    index, // It is the page of its folder.
  };
}

/** Whether to publish a post. A date in the future hides nothing. */
export const published = p => !p.draft;

/** For sorting posts, newest first and then by title. Undated pages come last. */
export const order = (a, b) =>
  (b.time ?? 0) - (a.time ?? 0) ||
  a.title.localeCompare(b.title, "en") ||
  (a.path < b.path ? -1 : 1);

/**
 * Where a link in a post leads. With ./ or ../ it starts from the folder of the post, and
 * otherwise from the top. The build finds the files that are somewhere else.
 */
export function fileUrl(p, src) {
  if (/^([a-z][a-z\d+.-]*:|[/#?])/i.test(src)) return src;
  const base = src[0] === "." ? encodeURI(`/${p.folder}`) : "/";
  const { pathname, search, hash } = new URL(src, "http://x" + base);
  return pathname + search + hash;
}

// The home page has every post with a date, so not pages such as About.
const main = p => p.time !== null && !p.index;

const libraries = new WeakMap();
/** The folders of some posts, and how links find them, from shared/library.js. */
export function libraryOf(posts) {
  if (!libraries.has(posts)) {
    const index = path => posts.find(p => p.index && p.folder === path);
    // Links leave out the name of an index, as it stands for its folder.
    const notes = posts.map(p => ({
      post: p,
      folder: p.folder,
      title: p.title,
      url: p.url,
      index: p.index,
      aliases: p.aliases,
      path: p.path.replace(/(\/_index)?\.md$/, ""),
    }));
    const own = library(
      notes,
      path => index(path)?.url ?? "/" + path.split("/").map(slug).join("/"),
    );
    libraries.set(posts, {
      ...own,
      find: (from, name) => own.find(from, name.replace(/(^|\/)_index(\.md)?$/, ""))?.post,
      index,
    });
  }
  return libraries.get(posts);
}

/** What an address shows. A folder has a list, unless it has a page. */
export function route(posts, pathname) {
  const url = pathname.replace(/\/*$/, "/");
  const { folders, index } = libraryOf(posts);

  const folder = [...folders.values()].find(f => f.url === url);
  if (folder && !index(folder.path)) {
    const { path, name } = folder;
    // What is in the folders below it is there too.
    const items = posts.filter(path ? p => !p.index && p.folder.startsWith(path) : main);
    return { type: "list", url, folder: path, title: path ? name : null, items };
  }

  const post = posts.find(p => p.url === url || p.aliases.includes(url));
  return post ? { type: "post", url: post.url, folder: post.folder, post } : null;
}

/** The posts before and after one, by date. */
export function neighbors(posts, p) {
  const list = posts.filter(main),
    i = list.indexOf(p);
  return i < 0 ? {} : { older: list[i + 1], newer: list[i - 1] };
}
