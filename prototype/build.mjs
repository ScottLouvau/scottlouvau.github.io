// node build.mjs <content folder> <output folder> [--no-files]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { markdown } from "./src/markdown.js";
import * as site from "./src/site.js";
import { unzip } from "./src/zip.js";

const src = path.join(import.meta.dirname, "src");
const isFile = file => Boolean(fs.statSync(file, { throwIfNoEntry: false })?.isFile());

/** Files beside a post. A nested page owns its own, and may be a draft. */
function filesOf(content, name) {
  if (!/(^|\/)_?index\.md$/.test(name)) return [];
  const from = path.join(content, path.dirname(name));
  const nested = file => {
    for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) {
      if (["index.md", "_index.md"].some(name => isFile(path.join(from, dir, name)))) return true;
    }
    return false;
  };
  return fs.readdirSync(from, { recursive: true })
    .filter(f => !f.endsWith(".md") && !path.basename(f).startsWith(".") && !nested(f) && isFile(path.join(from, f)))
    .map(f => f.split(path.sep).join("/"));
}

/** Published Markdown only, newest first. */
export function load(content) {
  return fs.readdirSync(content, { recursive: true }).filter(f => f.endsWith(".md")).map(file => {
    const name = file.split(path.sep).join("/"), files = filesOf(content, name);
    // Obsidian finds an embedded file by its name alone, but a page needs its path.
    const source = fs.readFileSync(path.join(content, file), "utf8").replace(/!\[\[([^\]|\n]+)/g, (all, target) => {
      const found = files.includes(target) ? target : files.find(f => path.basename(f) === path.basename(target.trim()));
      return found ? `![[${found}` : all;
    });
    return { ...site.post(name, source), source, files };
  }).filter(site.published).sort(site.order);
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

/** Links to notes that do not exist stop the build. Missing files are reported. */
export function check(posts) {
  const missing = [];
  for (const p of posts) {
    const html = markdown(site.refs(p.body), name => {
      const found = site.find(posts, name);
      if (!found) throw new Error(`${p.path} links to ${name}, which does not exist`);
      return found;
    });
    for (const [, target] of html.matchAll(/ (?:src|href)="(?![a-z]+:|[/#])([^"#?]*\.\w+)["#?]/gi)) {
      if (!p.files.includes(decodeURIComponent(target).replace(/^\.\//, ""))) missing.push(`${p.path}: ${target}`);
    }
  }
  return missing;
}

export async function build(content, out, { files = true } = {}) {
  const posts = load(content), missing = check(posts);
  if (new Set(posts.map(p => p.url)).size !== posts.length) throw new Error("two pages share a URL");
  const blog = zip(posts), copy = await unzip(new Uint8Array(blog).buffer);
  if (copy.some((f, i) => f.name !== posts[i].path || f.source !== posts[i].source)) throw new Error("round trip failed");

  const app = path.join(out, "app"), code = fs.readdirSync(src).filter(f => /\.(js|css)$/.test(f));
  fs.mkdirSync(app, { recursive: true });
  for (const name of code) fs.copyFileSync(path.join(src, name), path.join(app, name));
  fs.copyFileSync(path.join(src, "index.html"), path.join(out, "index.html"));
  fs.writeFileSync(path.join(out, "blog.zip"), blog);

  // Images and downloads go beside their post, where its relative links expect them.
  let copied = 0;
  if (files) for (const p of posts) for (const file of p.files) {
    const target = path.join(out, p.url, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(content, path.dirname(p.path), file), target);
    copied++;
  }
  const size = name => zlib.brotliCompressSync(fs.readFileSync(path.join(src, name))).length;
  const sizes = Object.fromEntries([...code, "index.html"].map(name => [name, size(name)]));
  const shell = Object.values(sizes).reduce((a, b) => a + b);
  return { pages: posts.length, copied, missing, sizes, shell, blog: blog.length, download: shell + blog.length };
}

if (process.argv[1] === import.meta.filename) {
  const [content, out, ...flags] = process.argv.slice(2);
  if (!out) throw new Error("node build.mjs <content folder> <output folder> [--no-files]");
  console.log(await build(content, out, { files: !flags.includes("--no-files") }));
}
