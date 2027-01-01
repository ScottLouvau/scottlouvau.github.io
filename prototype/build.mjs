// node build.mjs <content folder> <output folder> [static folder] [--no-files]
// node build.mjs corpus <content folder> <blog.zip>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { escape, markdown } from "./src/shared/markdown.js";
import { body, branch, content as mainOf, placeholder, title } from "./src/pages.js";
import * as site from "./src/site.js";
import { unzip } from "./src/zip.js";

const src = path.join(import.meta.dirname, "src");
const quoted = s => escape(s).replace(/"/g, "&quot;");
const br = data => zlib.brotliCompressSync(data).length;

/** Every file but hidden ones, such as Obsidian's settings, as a/b.c */
const walk = folder => fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  .map(e => path.relative(folder, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
  .filter(f => !/(^|\/)\./.test(f)).sort();

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
/** Where links, images and media in the HTML of a page lead on this site, without what follows ? or #. */
const links = (html, p) => [...html.matchAll(/<[a-z][^>]*>/gi)].flatMap(([tag]) => [...tag.matchAll(/\s(?:src|href|poster)=(["'])(.*?)\1/gi)])
  .map(m => m[2].replace(/&amp;/g, "&")).filter(url => !/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(url))
  .map(url => decode(new URL(url, "http://x" + encodeURI(p.url)).pathname));

/** Published Markdown only, newest first. */
export function load(content) {
  return walk(content).filter(f => f.endsWith(".md")).map(name => {
    const source = fs.readFileSync(path.join(content, name), "utf8");
    return site.post(name, source);
  }).filter(site.published).sort(site.order);
}

/**
 * Work out which files to publish and where. A post in a folder of its own
 * brings everything in it. Other files, as in a shared img folder, are published
 * only if a post uses them, so a draft's images stay private.
 */
export function media(content, posts) {
  const all = walk(content), files = all.filter(f => !f.endsWith(".md")), publish = new Map(), missing = new Map();
  // Folders with an index.md, and the post in each unless it is a draft.
  const folders = new Map(all.filter(site.inFolder).map(f => [path.posix.dirname(f), posts.find(p => p.path === f)]));
  const folder = file => {
    let dir = path.posix.dirname(file);
    while (dir !== "." && !folders.has(dir)) dir = path.posix.dirname(dir);
    return folders.has(dir) ? dir : null;
  };
  const address = file => {
    const dir = folder(file);
    if (dir === null) return "/" + file;
    return folders.get(dir) && folders.get(dir).url + file.slice(dir === "." ? 0 : dir.length + 1);
  };
  const at = new Map(files.filter(address).map(f => [address(f), f]));
  for (const f of files) if (folder(f) !== null && address(f)) publish.set(address(f), f);
  // Like Obsidian, look beside the post, then from the top, then for the name.
  const locate = (p, name) => {
    const dir = path.posix.dirname(p.path), near = path.posix.join(dir, name), top = path.posix.normalize(name.replace(/^\//, ""));
    const usable = f => files.includes(f) && address(f);
    if (name[0] !== "/" && usable(near)) return near;
    if (usable(top)) return top;
    if (name[0] === "/") return;
    const base = path.posix.basename(name).toLowerCase();
    return files.filter(f => path.posix.basename(f).toLowerCase() === base && address(f))
      .sort((a, b) => b.startsWith(dir + "/") - a.startsWith(dir + "/") || a.length - b.length)[0];
  };
  for (const p of posts) {
    const places = {};
    const html = body({ ...p, files: new Proxy({}, { get(_, link) {
      const name = decode(link.replace(/[?#].*$/, ""));
      if (!name || /^([a-z][a-z\d+.-]*:|\/\/)/i.test(link)) return;
      const file = locate(p, name), usual = site.fileUrl(p, link);
      // Without an extension, it is more likely to be a page.
      if (!file) { if (name[0] !== "/" && /\.\w+$/.test(name)) missing.set(`${p.path}: ${link}`, decode(usual.replace(/[?#].*$/, ""))); return; }
      publish.set(address(file), file);
      const url = encodeURI(address(file)) + link.slice(link.replace(/[?#].*$/, "").length);
      if (decode(usual) !== decode(url)) places[link] = url;
    } }) }, posts);
    if (Object.keys(places).length) p.files = places;
    // Raw HTML has the addresses of files as they are.
    for (const url of links(html, p)) if (at.has(url)) publish.set(url, at.get(url));
  }
  return { publish, missing };
}

const TAGS = new Set(("a abbr address area article aside audio b bdi bdo blockquote br button canvas caption center circle cite code col colgroup data dd del " +
  "details dfn dialog div dl dt em embed fieldset figcaption figure font footer form g h1 h2 h3 h4 h5 h6 header hr i iframe img input ins kbd label legend li " +
  "line link main map mark math menu meter nav object ol optgroup option output p path picture pre progress q rect rp rt ruby s samp script search section " +
  "select small source span strike strong style sub summary sup svg table tbody td template text textarea tfoot th thead time tr track u ul use var video wbr").split(" "));

/** Links to notes that do not exist stop the build. The rest is worth a look. */
export function check(posts, exists) {
  const problems = [];
  for (const p of posts) {
    for (const [, name] of site.refs(p.body).matchAll(/\]\(ref:([^)#]*)/g)) {
      if (!site.libraryOf(posts).find(p, decodeURI(name))) throw new Error(`${p.path} links to ${decodeURI(name)}, which does not exist`);
    }
    markdown(p.body, name => site.libraryOf(posts).find(p, name) ?? (problems.push(`${p.path}: no published note called ${name}`), null));
    const html = body(p, posts);
    for (const [, tag] of html.matchAll(/<([a-z][\w-]*)/gi)) if (!TAGS.has(tag.toLowerCase())) problems.push(`${p.path}: <${tag}> is not HTML. Write \\<${tag}\\> to show it.`);
    for (const url of links(html, p)) if (!exists(url)) problems.push(`${p.path}: nothing at ${url}`);
  }
  return [...new Set(problems)];
}

export function zip(files) {
  const parts = [], directory = [];
  let offset = 0;
  for (const { path: name, source } of files) {
    const data = Buffer.from(source), packed = zlib.deflateRawSync(data, { level: 9 }), label = Buffer.from(name);
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0); // Version 2.0
    fields.writeUInt16LE(0x800, 2); // UTF-8 names
    fields.writeUInt16LE(8, 4); // Deflate
    fields.writeUInt16LE(0x21, 8); // 1980-01-01, so equal input gives equal output
    fields.writeUInt32LE(zlib.crc32(data), 10);
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(label.length, 22);
    const entry = Buffer.alloc(14);
    entry.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\x03\x04"), fields, label, packed);
    directory.push(Buffer.from("PK\x01\x02\x14\x00"), fields, entry, label);
    offset += 30 + label.length + packed.length;
  }
  const index = Buffer.concat(directory), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(index.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, index, Buffer.from("PK\x05\x06"), end]);
}

/** The address of every page. */
export function addresses(posts) {
  const all = posts.filter(p => !p.list).map(p => p.url);
  for (const base of ["/", ...[...site.libraryOf(posts).folders.values()].filter(f => f.path).map(f => f.url)]) {
    for (let page = 1, found; (found = site.route(posts, page === 1 ? base : `${base}page/${page}/`)); page++) {
      if (found.type === "list") all.push(page === 1 ? base : `${base}page/${page}/`);
      if (!found.more) break;
    }
  }
  return all;
}

// Listings need the whole blog, so start on it before the code asks.
const preload = ['<link rel="preload" href="/blog.zip" as="fetch" crossorigin>',
  ...["blog", "pages", "site", "zip", ...["app", "find", "library", "markdown", "pages", "preview", "raw-search", "search", "snippet", "views", "words"].map(name => `shared/${name}`)]
    .map(name => `<link rel="modulepreload" href="/app/${name}.js">`)].join("\n");
const template = fs.readFileSync(path.join(src, "page.html"), "utf8");
export function render(page, posts, url) {
  const post = page?.type === "post" ? page.post : null, main = mainOf(page, posts);
  const heading = title(page), description = (post && site.summary(post.body)) || site.DESCRIPTION, address = site.ORIGIN + encodeURI(url ?? "/");
  const image = post && /<img src="([^"]+)"/.exec(main)?.[1];
  const property = (name, value) => value ? `<meta property="${name}" content="${quoted(value)}">` : "";
  const meta = page ? [`<link rel="canonical" href="${address}">`, property("og:title", post?.title ?? page.title ?? site.NAME), property("og:description", description),
    property("og:type", post ? "article" : "website"), property("og:url", address), property("og:site_name", site.NAME),
    // Already escaped in the page.
    image && `<meta property="og:image" content="${/^\//.test(image) ? site.ORIGIN + image : image}">`,
    post?.time && property("article:published_time", new Date(post.time).toISOString())] : ['<meta name="robots" content="noindex">'];
  const values = { title: escape(heading), description: quoted(description), meta: meta.filter(Boolean).join("\n"), type: page?.type ?? "list",
    search: placeholder(page), tree: branch("", posts), main, preload: page?.type === "list" ? preload : "", year: new Date().getUTCFullYear() };
  return template.replace(/%(\w+)%\n?/g, (all, name) => name in values ? values[name] + (values[name] !== "" && all.endsWith("\n") ? "\n" : "") : all);
}

/**
 * Everything the browser needs to search and draw the blog, as a ZIP. Also
 * returns the posts, the files to publish, and what is wrong with the posts.
 */
export async function corpus(content, { statics } = {}) {
  const posts = load(content);
  if (new Set(posts.map(p => p.url)).size !== posts.length) throw new Error("two pages share a URL");
  const { publish, missing } = media(content, posts), pages = new Set(addresses(posts)), known = new Set(missing.values());
  // Without the static folder, we cannot tell what is in it.
  const exists = url => publish.has(url) || pages.has(url.replace(/\/*$/, "/")) || known.has(url) || !statics ||
    [url, `${url}/index.html`].some(f => fs.statSync(path.join(statics, f), { throwIfNoEntry: false })?.isFile());
  const problems = [...missing.keys(), ...check(posts, exists)];

  const places = Object.fromEntries(posts.filter(p => p.files).map(p => [p.path, p.files]));
  const packed = [...posts, ...Object.keys(places).length ? [{ path: "files.json", source: JSON.stringify(places) }] : []];
  const blog = zip(packed), copy = await unzip(new Uint8Array(blog).buffer);
  if (copy.some((f, i) => f.name !== packed[i].path || f.source !== packed[i].source)) throw new Error("round trip failed");
  return { posts, publish, problems, blog };
}

export async function build(content, out, { files = true, statics } = {}) {
  const { posts, publish, problems, blog } = await corpus(content, { statics });
  for (const [url, file] of publish) {
    const other = statics && path.join(statics, url);
    if (other && fs.existsSync(other) && !fs.readFileSync(other).equals(fs.readFileSync(path.join(content, file)))) throw new Error(`${url} is in both ${content} and ${statics}`);
  }

  // Start clean, so that a renamed post leaves nothing behind.
  if (fs.existsSync(out) && fs.readdirSync(out).length) {
    if (!fs.existsSync(path.join(out, "blog.zip"))) throw new Error(`${out} is not empty and does not look like an earlier build`);
    fs.rmSync(out, { recursive: true });
  }
  const write = (name, data) => {
    const target = path.join(out, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  };
  if (statics) fs.cpSync(statics, out, { recursive: true, filter: f => path.basename(f) !== ".DS_Store" });
  if (files) for (const [url, file] of publish) {
    fs.mkdirSync(path.dirname(path.join(out, url)), { recursive: true });
    fs.copyFileSync(path.join(content, file), path.join(out, url));
  }
  const pages = addresses(posts), html = pages.map(url => render(site.route(posts, url), posts, url));
  pages.forEach((url, i) => write(path.join(url, "index.html"), html[i]));
  write("404.html", render(null, posts));
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    pages.map(url => `<url><loc>${site.ORIGIN}${encodeURI(url)}</loc></url>`).join("\n")}\n</urlset>\n`);
  write("robots.txt", `User-agent: *\nDisallow:\nSitemap: ${site.ORIGIN}/sitemap.xml\n`);
  // Redirects come from the static folder, for files that moved, and from aliases.
  const moved = statics && path.join(statics, "_redirects");
  write("_redirects", (moved && fs.existsSync(moved) ? fs.readFileSync(moved, "utf8").trimEnd() + "\n" : "") + posts.flatMap(p => p.aliases.filter(a => a[0] === "/").map(a => `${a} ${p.url} 301\n`)).join(""));
  write("blog.zip", blog);
  const code = [src, path.join(src, "shared")].flatMap(dir => fs.readdirSync(dir).filter(f => /\.(js|css)$/.test(f)).map(f => path.relative(src, path.join(dir, f))));
  for (const name of code) write(`app/${name}`, fs.readFileSync(path.join(src, name)));

  const sizes = Object.fromEntries(code.map(name => [name, br(fs.readFileSync(path.join(src, name)))]));
  const each = html.map(br).sort((a, b) => a - b);
  return { posts: posts.length, pages: pages.length, files: publish.size, problems, sizes, code: Object.values(sizes).reduce((a, b) => a + b),
    blog: blog.length, html: { median: each[each.length >> 1], largest: each.at(-1) } };
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2).filter(a => !a.startsWith("--")), only = args[0] === "corpus" && args.shift();
  const [content, out, statics] = args;
  if (!out) throw new Error("node build.mjs <content folder> <output folder> [static folder] [--no-files]\n       node build.mjs corpus <content folder> <blog.zip>");
  if (only) {
    const { posts, problems, blog } = await corpus(content);
    fs.writeFileSync(out, blog);
    console.log({ posts: posts.length, problems, blog: blog.length });
  } else console.log(await build(content, out, { statics, files: !process.argv.includes("--no-files") }));
}
