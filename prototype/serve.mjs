// node serve.mjs <folder> [port]
// A static host with Brotli that answers unknown pages with the shell.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";

const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", png: "image/png", jpg: "image/jpeg",
  webp: "image/webp", mp3: "audio/mpeg", mp4: "video/mp4", pdf: "application/pdf", zip: "application/zip", wasm: "application/wasm" };
export function serve(folder, port = 3966) {
  const root = path.resolve(folder);
  const server = http.createServer((request, response) => {
    let file = path.join(root, decodeURIComponent(new URL(request.url, "http://x").pathname));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      // A missing file is an error, but a missing page is up to the client.
      if (!String(request.headers.accept).includes("text/html")) { response.writeHead(404); return response.end(); }
      file = path.join(root, "index.html");
    }
    const ext = path.extname(file).slice(1);
    let body = fs.readFileSync(file);
    const headers = { "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": /\.[0-9a-f]{10}\./.test(file) ? "public, max-age=31536000, immutable" : "no-cache" };
    if (/^(html|js|css|wasm)$/.test(ext) && /\bbr\b/.test(request.headers["accept-encoding"])) {
      body = zlib.brotliCompressSync(body);
      headers["Content-Encoding"] = "br";
    }
    response.writeHead(200, { ...headers, "Content-Length": body.length });
    response.end(body);
  });
  return new Promise(done => server.listen(port, "127.0.0.1", () => done(server)));
}
if (process.argv[1] === import.meta.filename) {
  const server = await serve(process.argv[2], +(process.argv[3] ?? 3966));
  console.log(`http://localhost:${server.address().port}/`);
}
