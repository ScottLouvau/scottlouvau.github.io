// What the build and the browser both need to know about the content folder.
// Follows what the Hugo site did, so that addresses stay the same.
export const NAME = "Relentless Optimizer", DESCRIPTION = "Incessantly optimizing code, games, and finances.";
export const ORIGIN = "https://relentlessoptimizer.com";
const PAGE = 10;
// mainSections, which also have dated permalinks.
const SECTIONS = ["code", "finance", "gaming", "life"];
const AUTHOR = "Scott Louvau";

// Front matter here is flat, apart from lists of strings.
export function frontMatter(source) {
  const match = /^\ufeff?---\r?\n([^]*?)\r?\n---[^\S\n]*(?:\r?\n|$)/.exec(source);
  const meta = {};
  if (!match) return { meta, body: source };
  let key;
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^(\w+):\s*(.*)$/.exec(line), item = /^\s*-\s+(.*)$/.exec(line);
    const value = (field?.[2] ?? item?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
    if (field) meta[key = field[1]] = /^\[.*\]$/.test(value) ? value.slice(1, -1).split(",").map(v => v.trim().replace(/^(["'])(.*)\1$/, "$2")).filter(Boolean) : value;
    else if (item && key) (meta[key] ||= []).push(value);
  }
  return { meta, body: source.slice(match[0].length) };
}

export const slug = title => title.toLowerCase().replace(/[^\p{L}\p{N}\s._-]/gu, "")
  .trim().replace(/[\s-]+/g, "-");

function address(path, meta) {
  if (meta.url) return meta.url.replace(/\/*$/, "/");
  const parts = path.replace(/(^|\/)_?index\.md$/, "").replace(/\.md$/, "").split("/");
  const day = SECTIONS.includes(slug(parts[0])) && /^(\d{4})-(\d\d)-(\d\d)/.exec(meta.date ?? "");
  return "/" + (day ? [slug(parts[0]), ...day.slice(1), slug(meta.title)] : parts.map(slug)).join("/") + "/";
}

export function post(path, source) {
  const { meta, body } = frontMatter(source);
  // Without a title, use the name of the file, or of the folder for an index.
  meta.title ||= path.replace(/\/_?index\.md$|\.md$/, "").split("/").at(-1);
  // The folder it is listed in. A post with a folder of its own is in the one above.
  const folder = path.replace(/(^|\/)([^/]+\/index|[^/]+)\.md$/, "");
  const index = /(^|\/)_index\.md$/.test(path);
  return {
    path, body, title: meta.title, url: address(path, meta),
    time: meta.date ? Date.parse(/T/.test(meta.date) ? meta.date + "Z" : meta.date) : null,
    author: meta.author ?? AUTHOR, aliases: [meta.aliases ?? []].flat(), draft: meta.draft === "true",
    // _index.md is about its folder. With text it is the page of the folder, and
    // without any it only gives the list of posts a title and an address.
    folder, index, list: index && !body.trim(),
  };
}

// Hugo has buildDrafts off but buildFuture on, so a future date hides nothing.
export const published = p => !p.draft;
// Newest first, then by title like Hugo. Undated pages come last.
export const order = (a, b) => (b.time ?? 0) - (a.time ?? 0) || a.title.localeCompare(b.title, "en") || (a.path < b.path ? -1 : 1);

// Markdown to plain text, near enough for a summary. Code has other <words>.
const HTML = /^<\/?(a|audio|b|br|code|div|em|i|img|p|source|span|strong|style|table|tbody|td|th|thead|tr|video)\b/;
const plain = text => text.replace(/<\/?[a-z][a-z0-9]*(\s[^>]*)?\/?>/g, tag => HTML.test(tag) ? "" : tag).replace(/!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\]/g, "")
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
  .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/(^|[\s(_])\*(?=\S)([^*]*[^\s*])\*/g, "$1$2")
  .replace(/(^|[\s(])_(?=\S)([^_]*[^\s_])_(?!\w)/g, "$1$2").replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/\s+/g, " ").trim();
export function summary(body) {
  for (const block of refs(body).split(/\r?\n\s*\r?\n/)) {
    if (/^\s*([#|>]|```|[-*+] |\d+\. )/.test(block)) continue;
    // The theme counts words in the HTML, where each link tag adds one.
    const words = plain(block.replace(/(^|[^!])\[(?=[^\]]*\]\()/g, "$1[\u0001 ")).split(" ");
    const text = words.slice(0, 60).join(" ").replace(/\u0001 ?/g, "");
    if (text) return words.length > 60 ? text + "..." : text;
  }
  return "";
}
// Hugo counts words in the rendered text, so skip Markdown punctuation.
export const minutes = body => Math.floor(((plain(body).match(/\S+/g) ?? [])
  .filter(w => !/^([|:-]+|#+|\d+\.|[-*+])$/.test(w)).length + 212) / 213);

// Hugo's ref shortcodes name content files. Turn them into ref: addresses,
// which the renderer looks up along with [[links]].
export const refs = body => body.replace(/\{\{[<%]\s*(?:rel)?ref\s+"([^"]*)"\s*[>%]\}\}/g, (_, name) => `ref:${encodeURI(name)}`);
// As in Obsidian, a name can be a path, the end of one, or a title. Case does
// not matter, and a post in a folder goes by the folder's name.
export function find(posts, name) {
  const key = p => p.trim().toLowerCase().replace(/^(\.{0,2}\/)+/, "").replace(/(^|\/)_?index(\.md)?$/, "").replace(/\.md$|\/$/, "");
  const wanted = key(name);
  return posts.find(p => key(p.path) === wanted) ?? posts.find(p => key(p.path).endsWith("/" + wanted)) ??
    posts.find(p => [p.title, ...p.aliases].some(t => t.toLowerCase() === wanted));
}
// Where a link leads. A post in a folder of its own keeps its files beside it.
// Any other file has the address of its place in the content folder.
export const inFolder = path => /(^|\/)index\.md$/.test(path);
export function fileUrl(p, src) {
  if (/^([a-z][a-z\d+.-]*:|[/#?])/i.test(src)) return src;
  const base = inFolder(p.path) || !/\.\w+$/.test(src) ? p.url : "/" + p.path.slice(0, p.path.lastIndexOf("/") + 1);
  const { pathname, search, hash } = new URL(src, "http://x" + encodeURI(base));
  return pathname + search + hash;
}

// The home page has every post with a date, so not pages such as About.
const main = p => p.time !== null && !p.index;
/** Folders with posts in them or below, as { path, title, url, page }, where `page` is the text of an _index.md. */
export function folders(posts) {
  const paths = new Set();
  for (const p of posts) for (let f = p.folder; f; f = f.slice(0, Math.max(0, f.lastIndexOf("/")))) paths.add(f);
  return [...paths].sort().map(path => {
    const index = posts.find(p => p.index && p.folder === path);
    return { path, title: index?.title ?? path.split("/").at(-1), url: index?.url ?? "/" + path.split("/").map(slug).join("/") + "/", page: index && !index.list ? index : null };
  });
}
export function route(posts, pathname) {
  const path = pathname.replace(/\/*$/, "/");
  const [, base, page] = /^(.*\/)page\/(\d+)\/$/.exec(path) ?? [null, path, "1"];
  const folder = base === "/" ? null : folders(posts).find(f => f.url === base && !f.page);
  // A folder lists what is in the folders below it too.
  const list = base === "/" ? posts.filter(main)
    : folder ? posts.filter(p => !p.index && `${p.folder}/`.startsWith(`${folder.path}/`)) : [];
  if (base === "/" || list.length) {
    const start = (page - 1) * PAGE;
    if (+page === 1 || (page > 0 && start < list.length)) {
      return { type: "list", base, page: +page, items: list.slice(start, start + PAGE), all: list, from: start, more: list.length > start + PAGE,
        title: folder?.title ?? null };
    }
  }
  const match = posts.find(p => !p.list && (p.url === path || p.aliases.some(a => a === path)));
  return match ? { type: "post", post: match } : null;
}
export function neighbors(posts, p) {
  const list = posts.filter(main), i = list.indexOf(p);
  return i < 0 ? {} : { older: list[i + 1], newer: list[i - 1] };
}
