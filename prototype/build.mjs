// node build.mjs <content folder> <output folder> [--no-files]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import * as esbuild from "esbuild";
import * as site from "./src/site.js";
import { encode, records } from "./src/solid.js";

const here = import.meta.dirname;

/** Published Markdown only, newest first. */
export function load(content) {
  return fs.readdirSync(content, { recursive: true }).filter(f => f.endsWith(".md")).map(file => {
    const name = file.split(path.sep).join("/"), source = fs.readFileSync(path.join(content, file), "utf8");
    if (source.includes("\0")) throw new Error(`${file} contains a NUL`);
    return { ...site.post(name, source), source };
  }).filter(site.published).sort(site.order);
}

export async function build(content, out, { files = true } = {}) {
  const posts = load(content);
  const urls = new Set(posts.map(p => p.url));
  if (urls.size !== posts.length) throw new Error("two pages share a URL");
  const text = Buffer.from(site.join(posts)), blog = encode(text);
  if (site.join(posts) !== [...records(blog)].map(r => r + "\0").join("")) throw new Error("round trip failed");

  fs.mkdirSync(out, { recursive: true });
  const names = {};
  const write = (name, ext, data) => {
    const hash = crypto.createHash("sha256").update(data).digest("hex").slice(0, 10);
    names[name] = `/${name}.${hash}.${ext}`;
    fs.writeFileSync(path.join(out, names[name]), data);
    return Buffer.from(data);
  };
  const bundle = async entry => (await esbuild.build({ entryPoints: [path.join(here, "src", entry)], bundle: true,
    minify: true, format: "esm", target: "es2022", loader: { ".wasm": "binary" }, write: false })).outputFiles[0].contents;
  const code = {
    app: write("app", "js", await bundle("app.js")),
    worker: write("worker", "js", await bundle("worker.js")),
    style: write("style", "css", await bundle("style.css")),
  };
  write("blog", "ctx", blog);
  const html = fs.readFileSync(path.join(here, "src/index.html"), "utf8").replace(/%(\w+)%/g, (_, n) => names[n]);
  fs.writeFileSync(path.join(out, "index.html"), html);

  // Images and downloads go beside their post, where its relative links expect them.
  let copied = 0;
  if (files) for (const p of posts) {
    if (!/(^|\/)_?index\.md$/.test(p.path)) continue;
    const from = path.join(content, path.dirname(p.path));
    // A nested page owns its files, and may be a draft.
    const nested = file => {
      for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) {
        if (["index.md", "_index.md"].some(name => fs.existsSync(path.join(from, dir, name)))) return true;
      }
      return false;
    };
    for (const file of fs.readdirSync(from, { recursive: true })) {
      const source = path.join(from, file);
      if (file.endsWith(".md") || path.basename(file).startsWith(".") || nested(file) || !fs.statSync(source).isFile()) continue;
      const target = path.join(out, p.url, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
      copied++;
    }
  }
  const gz = b => zlib.gzipSync(b, { level: 9 }).length, br = b => zlib.brotliCompressSync(b).length;
  const shell = [Buffer.from(html), ...Object.values(code)].reduce((n, b) => n + br(b), 0);
  return { pages: posts.length, copied, markdown: text.length, blog: blog.length, gzip: gz(text), brotli: br(text),
    shell, download: blog.length + shell, sizes: Object.fromEntries(Object.entries(code).map(([k, b]) => [k, [b.length, br(b)]])) };
}

if (process.argv[1] === import.meta.filename) {
  const [content, out, ...flags] = process.argv.slice(2);
  if (!out) throw new Error("node build.mjs <content folder> <output folder> [--no-files]");
  console.log(await build(content, out, { files: !flags.includes("--no-files") }));
}
