import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import raw from "../vendor/raw-search.cjs";
import { build, load } from "../build.mjs";
import { frontMatter, join, minutes, neighbors, order, parse, post, resolve, route, slug, smart, summary } from "../src/site.js";
import { regex, search } from "../src/search.js";
import { create } from "../src/simd.js";
import { encode, records } from "../src/solid.js";

const page = (title, extra = "", body = "Text.\n") => `---\ntitle: "${title}"\n${extra}---\n\n${body}`;

test("addresses match Hugo", () => {
  for (const [title, expected] of [
    ["Lessons Learned from Jellyfin, HandBrake, and H.265", "lessons-learned-from-jellyfin-handbrake-and-h.265"],
    ["Performance Tuning: From 1.5M to 50M DateTimes Parsed per second in C#", "performance-tuning-from-1.5m-to-50m-datetimes-parsed-per-second-in-c"],
    ["Perfect sleep score - on a camping pad?", "perfect-sleep-score-on-a-camping-pad"],
    ["GitHub Pages and Domain.com DNS", "github-pages-and-domain.com-dns"],
  ]) assert.equal(slug(title), expected);
  const url = (file, source) => post(file, source).url;
  // The front matter date wins over the folder's.
  assert.equal(url("life/2021/2021-01-01-x/index.md", page("A b", "date: 2021-02-03\n")), "/life/2021/02/03/a-b/");
  assert.equal(url("gaming/x/index.md", page("A", 'date: "2021-03-25T13:00:00"\n')), "/gaming/2021/03/25/a/");
  // Only the main sections have dated permalinks.
  assert.equal(url("van/x/index.md", page("A", "date: 2021-02-03\n")), "/van/x/");
  assert.equal(url("about.md", page("About")), "/about/");
  assert.equal(url("pacifica/_index.md", page("P")), "/pacifica/");
  assert.equal(url("KR/root/index.md", page("K", 'url: "/KR"\n')), "/KR/");
});

test("front matter", () => {
  const { meta, body } = frontMatter('---\r\ntitle: "A: b"\r\naliases:\r\n- "/x/"\r\n- /y/\r\n---\r\nBody\n---\nrest');
  assert.deepEqual(meta, { title: "A: b", aliases: ["/x/", "/y/"] });
  assert.equal(body, "Body\n---\nrest");
  assert.deepEqual(frontMatter("No header"), { meta: {}, body: "No header" });
});

test("typography", () => {
  assert.equal(smart(`"It's" 'so'... a -- b (“x”) rock 'n' roll`), "“It’s” ‘so’… a – b (“x”) rock ‘n’ roll");
  assert.equal(smart('an 11" iPad and "quotes"'), 'an 11" iPad and “quotes”');
  assert.equal(smart('see "1: +-+-" as output, "a-"'), "see “1: +-+-” as output, “a-”");
  const state = {};
  assert.equal(smart('"', state) + smart("bold", state) + smart('"', state), "“bold”");
});

test("routes, neighbors and refs", () => {
  const posts = [...Array.from({ length: 12 }, (_, i) => post(`code/p${i}/index.md`, page(`P${i}`, `date: 2021-01-${10 + i}\n`))),
    post("about.md", page("About")), post("van/_index.md", page("The Van")), post("van/a/index.md", page("A", 'aliases:\n- "/old/"\n'))].sort(order);
  assert.deepEqual([route(posts, "/").items.length, route(posts, "/").more], [10, true]);
  assert.deepEqual(route(posts, "/page/2/").items.map(p => p.title), ["P1", "P0"]);
  assert.equal(route(posts, "/page/3/"), null);
  assert.equal(route(posts, "/code").title, "Code");
  assert.deepEqual([route(posts, "/van/").title, route(posts, "/van/").items.length], ["The Van", 1]);
  assert.equal(route(posts, "/old/").post.url, "/van/a/");
  assert.equal(route(posts, "/files/x.zip"), null);
  const p5 = posts.find(p => p.title === "P5");
  assert.deepEqual([neighbors(posts, p5).older.title, neighbors(posts, p5).newer.title], ["P4", "P6"]);
  assert.equal(resolve(posts, "ref:Code/P5"), p5.url);
  assert.equal(resolve(posts, "ref:van/a/index.md#b"), "/van/a/#b");
  assert.equal(resolve(posts, "ref:none"), undefined);
});

test("summaries and reading time", () => {
  assert.equal(summary('## H\n\n| a |\n\n![x](y)\n\nSee [the "code"]({{< ref "a" >}}) **now**.\n\nMore'), "See the “code” now.");
  assert.equal(summary("*An _odd_ note*, 2 * 3 * 4"), "An odd note, 2 * 3 * 4");
  const long = "[a](b) " + "word ".repeat(70);
  assert.equal(summary(long).split(" ").length, 59);
  assert.equal(minutes("| word | - |\n".repeat(213)), 1);
  assert.equal(minutes("word ".repeat(214)), 2);
});

test("drafts and their files stay out of the build", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blog-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const add = (name, text) => { const f = path.join(root, "content", name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  add("code/a/index.md", page("Public", "date: 2021-01-01\n", "Hello é🦀\n"));
  add("code/a/img/a.png", "image");
  add("code/b/index.md", page("Secret", "date: 2021-01-02\ndraft: true\n", "hidden words"));
  add("code/b/img/b.png", "secret image");
  add("code/_index.md", page("Code"));
  add("code/shared/s.png", "shared");
  add("code/c/index.md", page("Later", "date: 2999-01-01\n"));
  const out = path.join(root, "out"), report = await build(path.join(root, "content"), out);
  assert.deepEqual([report.pages, report.copied], [3, 2]);
  const files = fs.readdirSync(out, { recursive: true });
  assert.ok(files.includes("code/2021/01/01/public/img/a.png") && !files.some(f => /secret|b\.png/i.test(f)));
  const blog = fs.readFileSync(path.join(out, files.find(f => f.endsWith(".ctx"))));
  assert.deepEqual([...records(blog)].map(r => parse(r).title), ["Later", "Public", "Code"]);
  assert.equal(load(path.join(root, "content")).length, 3);
});

test("solid stream", () => {
  for (const files of [[], [{ path: "a", source: "" }], [{ path: "é", source: "x\ny🦀".repeat(3000) }, { path: "b", source: "\ufeffz" }]]) {
    assert.deepEqual([...records(encode(Buffer.from(join(files))))], files.map(f => `${f.path}\n${f.source}`));
  }
});

test("SIMD and regex engines agree on random text", () => {
  const module = new WebAssembly.Module(fs.readFileSync(new URL("../src/scan.wasm", import.meta.url)));
  let seed = 7;
  const random = n => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 >>> 0) % n;
  const pieces = ["in", "In", "winter", "wint", "WINTERS", "i", "é", "éin", "iné", "café", "cafés", "🦀", "42", "2026", "20261221", "_", "-", " ", " ", " ", "\n", ".", "’", "@", "[", "`", "{", "/", ":", "\0"];
  const text = n => Array.from({ length: random(n) }, () => pieces[random(pieces.length)]).join("");
  for (let round = 0; round < 60; round++) {
    const posts = Array.from({ length: 1 + random(6) }, (_, i) => ({ path: String(i), title: text(6), body: text(200) }));
    const stats = raw.frequencyGroups(posts.flatMap(p => [p.title, p.body])), simd = create(module, posts);
    for (let i = 0; i < 40; i++) {
      const query = Array.from({ length: 1 + random(10) }, () => pieces[random(15)]).join(" ");
      const [a, b] = [regex, simd].map(e => search(posts, query, stats, e).hits);
      assert.deepEqual(a, b, query);
    }
  }
});
