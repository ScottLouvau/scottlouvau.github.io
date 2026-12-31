import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, load, zip } from "../build.mjs";
import { headingId, markdown } from "../src/markdown.js";
import { find, frontMatter, minutes, neighbors, order, post, refs, route, slug, summary } from "../src/site.js";
import { unzip } from "../src/zip.js";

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
  for (const name of ["Code/P5", "p5", "code/p5/index.md", "../p5/index"]) assert.equal(find(posts, name), p5, name);
  assert.equal(find(posts, "The Van").url, "/van/");
  assert.equal(find(posts, "none"), undefined);
});

test("summaries and reading time", () => {
  assert.equal(summary('## H\n\n| a |\n\n![x](y)\n\nSee [the "code"]({{< ref "a" >}}) **now**.\n\nMore'), 'See the "code" now.');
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
  add("code/a/index.md", page("Public", "date: 2021-01-01\n", "Hello é🦀 ![[a.png]] [b](b.zip)\n"));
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
  const blog = await unzip(new Uint8Array(fs.readFileSync(path.join(out, "blog.zip"))).buffer);
  assert.deepEqual(blog.map(f => post(f.name, f.source).title), ["Later", "Public", "Code"]);
  assert.match(blog[1].source, /!\[\[img\/a.png\]\]/);
  assert.deepEqual(report.missing, ["code/a/index.md: b.zip"]);
  assert.equal(load(path.join(root, "content")).length, 3);
  add("code/d/index.md", page("Broken", "", "[[Secret]]"));
  await assert.rejects(build(path.join(root, "content"), out), /code\/d\/index.md links to Secret/);
});

test("ZIP files", async () => {
  const files = [{ path: "a.md", source: "" }, { path: "é/b.md", source: "x\ny🦀".repeat(3000) }, { path: "c.md", source: "\r\nz" }];
  const read = async (data, keep) => (await unzip(new Uint8Array(data).buffer, keep)).map(f => ({ path: f.name, source: f.source }));
  assert.deepEqual(await read(zip(files)), files);
  assert.deepEqual(await read(zip([])), []);
  assert.deepEqual(await read(zip(files), name => name === "c.md"), [files[2]]);
  await assert.rejects(read(Buffer.from("not a zip, but long enough to look at")), /not a ZIP/);
});

test("Markdown", () => {
  const cases = {
    "a **b _c_** `d*` ~~e~~\nf  \ng": "<p>a <strong>b <em>c</em></strong> <code>d*</code> <del>e</del>\nf<br>\ng</p>",
    "2 * 3 * 4, snake_case_name, \\*x\\*, AT&T &amp; 1 < 2": "<p>2 * 3 * 4, snake_case_name, *x*, AT&amp;T &amp; 1 &lt; 2</p>",
    "a Span<byte> and <b>c</b>": "<p>a Span&lt;byte&gt; and <b>c</b></p>",
    "- a\n  - b\n- [x] c": '<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul></li>\n<li><input type="checkbox" disabled checked> c</li>\n</ul>',
    "3. a\n\n4. b": '<ol start="3">\n<li><p>a</p></li>\n<li><p>b</p></li>\n</ol>',
    "| a | b |\n| - | -: |\n| `x` | y \\| z |": '<table>\n<thead>\n<tr><th>a</th><th style="text-align: right">b</th></tr>\n</thead>\n<tbody>\n<tr><td><code>x</code></td><td style="text-align: right">y | z</td></tr>\n</tbody>\n</table>',
    "```js\n<a> *b*\n```\n\n---": '<pre><code class="language-js">&lt;a&gt; *b*\n</code></pre>\n<hr>',
    "# A, b!\n# A b": '<h1 id="a-b">A, b!</h1>\n<h1 id="a-b-1">A b</h1>',
    '[a *b*](c(d).html "e") ![f](g h.png)': '<p><a href="c(d).html" title="e">a <em>b</em></a> ![f](g h.png)</p>',
    "see www.a.com/x_y_z, (https://b.org/c).": '<p>see <a href="https://www.a.com/x_y_z">www.a.com/x_y_z</a>, (<a href="https://b.org/c">https://b.org/c</a>).</p>',
    '<div class="x">\n*a*\n</div>\n\n*b*': '<div class="x">\n*a*\n</div>\n<p><em>b</em></p>',
  };
  for (const [source, html] of Object.entries(cases)) assert.equal(markdown(source), html);
  assert.equal(headingId(" What's `h.265`? "), "whats-h265");
});

test("Obsidian links and embeds", () => {
  const note = name => name === "My Note" || name === "my-note.md" ? { url: "/my-note/", title: "My Note" } : undefined;
  const html = source => markdown(source, note).replace(/^<p>|<\/p>$|( loading="lazy")/g, "");
  assert.equal(html("[[My Note]]"), '<a href="/my-note/">My Note</a>');
  assert.equal(html("[[My Note#Some Part|here & there]]"), '<a href="/my-note/#some-part">here &amp; there</a>');
  assert.equal(html("[[#Some Part]] [[My Note#^a1b2c3]]"), '<a href="#some-part">Some Part</a> <a href="/my-note/">My Note</a>');
  assert.equal(html("[x](my-note.md#b) [y]({{< ref \"My Note\" >}})".replace(/.*/, refs)), '<a href="/my-note/#b">x</a> <a href="/my-note/">y</a>');
  assert.equal(html("[[Nowhere]] [[#]] `[[My Note]]`"), "Nowhere # <code>[[My Note]]</code>");
  assert.equal(html("![[img/a b.png|300x200]]"), '<img src="img/a%20b.png" alt="" width="300" height="200">');
  assert.equal(html("![[a.png]] ![A cat|300](a.png)"), '<img src="a.png" alt="a"> <img src="a.png" alt="A cat" width="300">');
  assert.equal(html("![[clip.mp4]]"), '<video src="clip.mp4" controls></video>');
  assert.match(html("| a |\n| - |\n| [[My Note\\|b]] |"), /<td><a href="\/my-note\/">b<\/a><\/td>/);
});
