// node serve.mjs <folder> [port]
// A static host with Brotli that finds pages the way Cloudflare Pages does.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";

const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  webp: "image/webp", mp3: "audio/mpeg", mp4: "video/mp4", pdf: "application/pdf", zip: "application/zip", wasm: "application/wasm", json: "application/json" };
export function serve(folder, port = 3966) {
  const root = path.resolve(folder), redirects = new Map();
  const list = path.join(root, "_redirects");
  if (fs.existsSync(list)) for (const line of fs.readFileSync(list, "utf8").split("\n").filter(Boolean)) {
    const [from, to] = line.split(" ");
    redirects.set(decodeURI(from), to);
  }
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://x"), name = decodeURIComponent(url.pathname);
    const stat = file => fs.statSync(file, { throwIfNoEntry: false });
    let file = path.join(root, name), status = 200;
    const go = to => { response.writeHead(301, { Location: to + url.search }); response.end(); };
    if (redirects.has(name)) return go(redirects.get(name));
    if ((file + path.sep).startsWith(root + path.sep) && stat(file)?.isDirectory()) {
      if (!name.endsWith("/")) return go(url.pathname + "/");
      file = path.join(file, "index.html");
    }
    if (!(file + path.sep).startsWith(root + path.sep) || !stat(file)?.isFile()) { file = path.join(root, "404.html"); status = 404; }
    const ext = path.extname(file).slice(1), headers = { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "no-cache" };
    let body = fs.readFileSync(file);
    if (/^(html|js|css|svg)$/.test(ext) && /\bbr\b/.test(request.headers["accept-encoding"])) {
      body = zlib.brotliCompressSync(body);
      headers["Content-Encoding"] = "br";
    }
    response.writeHead(status, { ...headers, "Content-Length": body.length });
    response.end(body);
  });
  return new Promise(done => server.listen(port, "127.0.0.1", () => done(server)));
}
if (process.argv[1] === import.meta.filename) {
  const server = await serve(process.argv[2], +(process.argv[3] ?? 3966));
  console.log(`http://localhost:${server.address().port}/`);
}
