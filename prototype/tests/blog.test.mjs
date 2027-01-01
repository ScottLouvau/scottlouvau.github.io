import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, check, corpus, load, media, zip } from "../build.mjs";
import { headingId, markdown } from "../src/shared/markdown.js";
import { body, branch, content, preview } from "../src/pages.js";
import { frontMatter, libraryOf, neighbors, order, post, refs, route, slug, summary } from "../src/site.js";
import { unzip } from "../src/zip.js";

const find = (posts, name, from = { folder: "" }) => libraryOf(posts).find(from, name);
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
  const posts = [...Array.from({ length: 12 }, (_, i) => post(`Code/p${i}/index.md`, page(`P${i}`, `date: 2021-01-${10 + i}\n`))),
    post("about.md", page("About")), post("van/_index.md", page("The Van", "", "")), post("van/a/index.md", page("A", 'aliases:\n- "/old/"\n'))].sort(order);
  assert.deepEqual([route(posts, "/").items.length, route(posts, "/").more], [10, true]);
  assert.deepEqual(route(posts, "/page/2/").items.map(p => p.title), ["P1", "P0"]);
  assert.equal(route(posts, "/page/3/"), null);
  assert.equal(route(posts, "/code").title, "Code");
  assert.deepEqual([route(posts, "/van/").title, route(posts, "/van/").items.length], ["The Van", 1]);
  assert.equal(route(posts, "/old/").post.url, "/van/a/");
  assert.equal(route(posts, "/files/x.zip"), null);
  const p5 = posts.find(p => p.title === "P5");
  assert.deepEqual([neighbors(posts, p5).older.title, neighbors(posts, p5).newer.title], ["P4", "P6"]);
  for (const name of ["Code/P5", "p5", "code/p5/index.md", "../code/p5/index"]) assert.equal(find(posts, name), p5, name);
  assert.equal(find(posts, "./p5", p5), p5);
  assert.equal(find(posts, "The Van").url, "/van/");
  assert.equal(find(posts, "none"), undefined);
});

test("summaries", () => {
  assert.equal(summary('## H\n\n| a |\n\n![x](y)\n\nSee [the "code"]({{< ref "a" >}}) **now**.\n\nMore'), 'See the "code" now.');
  assert.equal(summary("*An _odd_ note*, 2 * 3 * 4"), "An odd note, 2 * 3 * 4");
  const long = "[a](b) " + "word ".repeat(70);
  assert.equal(summary(long).split(" ").length, 59);
});

function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blog-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

test("drafts and their files stay out of the build", async t => {
  const root = folder(t, {
    "content/code/a/index.md": page("Public", "date: 2021-01-01\n", "Hello é🦀 ![[a.png]] [b](b.zip)\n"), "content/code/a/img/a.png": "image",
    "content/code/b/index.md": page("Secret", "date: 2021-01-02\ndraft: true\n", "hidden words"), "content/code/b/img/b.png": "secret image",
    "content/code/_index.md": page("Code"), "content/code/shared/s.png": "not used",
    "content/code/c/index.md": page("Later", "date: 2999-01-01\naliases:\n- /old/\n"),
    "content/.obsidian/x.md": "settings", "static/LICENSE.txt": "MIT" });
  const out = path.join(root, "out"), read = name => fs.readFileSync(path.join(out, name), "utf8");
  const report = await build(path.join(root, "content"), out, { statics: path.join(root, "static") });
  assert.deepEqual([report.posts, report.files, report.problems], [3, 1, ["code/a/index.md: b.zip"]]);
  const files = fs.readdirSync(out, { recursive: true });
  assert.ok(files.includes("code/2021/01/01/public/img/a.png") && !files.some(f => /secret|[bs]\.png|obsidian/i.test(f)));
  assert.ok(files.includes("LICENSE.txt") && !read("blog.zip").includes("Secret") && !read("index.html").includes("Secret"));
  assert.match(read("index.html"), /<h2><a href="\/code\/2999\/01\/01\/later\/">Later<\/a><\/h2>/);
  const html = read("code/2021/01/01/public/index.html");
  assert.match(html, /<title>Public \| /);
  assert.match(html, /<meta name="description" content="Hello é🦀 b">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/[^/]+\/code\/2021\/01\/01\/public\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/[^/]+\/code\/2021\/01\/01\/public\/img\/a.png">/);
  assert.doesNotMatch(html, /%\w+%/);
  assert.equal(read("_redirects"), "/old/ /code/2999/01/01/later/ 301\n");
  assert.match(read("sitemap.xml"), /<loc>https:\/\/[^/]+\/code\/<\/loc>/);
  // Building again replaces an earlier build, but nothing else.
  fs.writeFileSync(path.join(out, "stale.html"), "");
  await build(path.join(root, "content"), out);
  assert.ok(!fs.existsSync(path.join(out, "stale.html")));
  await assert.rejects(build(path.join(root, "content"), path.join(root, "static")), /not empty/);
  fs.writeFileSync(path.join(root, "content/code/d.md"), page("Broken", "", '[x]({{< ref "Secret" >}})'));
  await assert.rejects(build(path.join(root, "content"), out), /code\/d.md links to Secret/);
});

test("notes with any name, and shared folders of files", t => {
  const root = folder(t, {
    "gaming/My Best Post.md": '---\ndate: 2024-05-07\naliases: [Other Name, "/old/"]\n---\n![[cat.jpg|300]] ![](../img/b%20c.png) ![](img/dog.webp) [pdf](/files/a.pdf) [[Second]] ![[near.png]]',
    "gaming/Second.md": page("Second", "date: 2024-05-08\n", "[[my best post|x]] [[other name]] [y](My%20Best%20Post.md) ![[gone.png]] <byte> [[Nowhere]] `[[Code]]`"),
    "gaming/Draft.md": page("D", "date: 2024-01-01\ndraft: true\n", "![[secret.png]]"),
    "Loose Note.md": "No front matter",
    "gaming/near.png": "", "img/cat.jpg": "", "img/b c.png": "", "img/dog.webp": "", "img/secret.png": "", "files/a.pdf": "" });
  const posts = load(root), { publish, missing } = media(root, posts), [second, best, loose] = posts;
  assert.deepEqual([best.title, best.url, loose.title, loose.url], ["My Best Post", "/gaming/2024/05/07/my-best-post/", "Loose Note", "/loose-note/"]);
  assert.deepEqual([...publish.keys()].sort(), ["/files/a.pdf", "/gaming/near.png", "/img/b c.png", "/img/cat.jpg", "/img/dog.webp"]);
  assert.deepEqual([...missing.keys()], ["gaming/Second.md: gone.png"]);
  const targets = p => [...body(p, posts).matchAll(/(?:src|href)="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(targets(best), ["/img/cat.jpg", "/img/b%20c.png", "/img/dog.webp", "/files/a.pdf", second.url, "/gaming/near.png"]);
  assert.deepEqual(targets(second).slice(0, 3), [best.url, best.url, best.url]);
  // Only what the browser could not work out goes into the ZIP.
  assert.deepEqual(best.files, { "cat.jpg": "/img/cat.jpg", "img/dog.webp": "/img/dog.webp" });
  assert.deepEqual(check(posts, url => url !== "/files/none.zip"), ["gaming/Second.md: no published note called Nowhere", "gaming/Second.md: <byte> is not HTML. Write \\<byte\\> to show it."]);
});

test("folders, and pages for them", () => {
  const posts = [post("Money/Retire Early/_index.md", page("How To", 'url: "/retire-early/"\n')), post("Money/Retire Early/Save.md", page("Save", "date: 2021-01-02\n")),
    post("Life/Van/_index.md", page("The Van", 'url: "/van/"\n', "")), post("Life/Van/Bed.md", page("Bed")), post("Life/Walk.md", page("Walk", "date: 2021-01-01\n"))].sort(order);
  assert.deepEqual([...libraryOf(posts).folders.values()].map(f => [f.path, f.name, f.url]).sort(), [["", "Home", "/"], ["Life/", "Life", "/life/"],
    ["Life/Van/", "Van", "/van/"], ["Money/", "Money", "/money/"], ["Money/Retire Early/", "Retire Early", "/retire-early/"]]);
  // The pane has the names of folders, and not the pages that are about them.
  assert.equal(branch("Money/", posts), '<ul><li><details data-folder="Money/Retire Early/"><summary><a href="/retire-early/">Retire Early</a></summary></details></li></ul>');
  assert.match(branch("Money/Retire Early/", posts), /^<ul><li><a href="\/money\/2021|^<ul><li><a href="[^"]*">Save<\/a><\/li><\/ul>$/);
  const html = url => content(route(posts, url), posts);
  assert.match(html("/van/"), /<h1>The Van<\/h1> <nav>in <a href="\/">Home<\/a> \/ <a href="\/life\/">Life<\/a><\/nav>/);
  assert.match(html("/life/"), /<nav class="folders">.*<a href="\/van\/">Van<\/a><\/nav>/);
  assert.match(html("/retire-early/"), /<h1>How To<\/h1>\n<p class="meta"><a href="\/">Home<\/a> \/ <a href="\/money\/">Money<\/a><\/p>/);
  const titles = url => route(posts, url).items.map(p => p.title);
  // Pages without a date are in their folder but not on the home page.
  assert.deepEqual([titles("/"), titles("/life/"), titles("/van/"), titles("/money/")], [["Save", "Walk"], ["Walk", "Bed"], ["Bed"], ["Save"]]);
  assert.equal(route(posts, "/retire-early/").type, "post");
  assert.equal(find(posts, "Retire Early").url, "/retire-early/");
});

test("bylines and previews", () => {
  const posts = [post("Code/A.md", page("A", 'date: 2021-01-02\nauthor: "Someone Else"\n', "# A\n\n**Bold** [[B]] ![pic](x.png)\n- item\n")), post("Code/B.md", page("B", "date: 2021-01-01\n", "word ".repeat(200)))];
  const html = content(route(posts, "/"), posts);
  assert.match(html, /<p class="meta"><time datetime="2021-01-02">January 2, 2021<\/time> · <a href="\/code\/">Code<\/a> · Someone Else<\/p>/);
  assert.ok(!/ min\b/.test(html) && !html.includes("Scott Louvau"));
  assert.equal(preview(posts[0], posts), `<div class="snippet opening"><p><strong>Bold</strong> <a href="${posts[1].url}">B</a> pic</p>\n<ul>\n<li>item</li>\n</ul></div>`);
  assert.match(preview(posts[1], posts), /^<div class="snippet opening"><p>(word ){79}word …<\/p><\/div>$/);
});

test("files used in raw HTML or without an extension", async t => {
  const root = folder(t, {
    "content/Code/A.md": page("A", "date: 2021-01-01\n", "[script](files/run) [about](/b/) [gone](/files/gone.zip) [static](/app/)\n\n<video controls>\n<source src=\"/files/a%20b.mp4\" type='video/mp4' />\n</video>\n\n<img src='../../../../../img/c.png'>\n\n`<img src=\"/img/d.png\">`"),
    "content/B.md": page("B"), "content/files/run": "x", "content/files/a b.mp4": "x", "content/img/c.png": "x", "content/img/d.png": "x",
    "static/app/index.html": "x", "static/files/kept.zip": "x", "static/_redirects": "/old.png /img/c.png 301" });
  const content = path.join(root, "content"), statics = path.join(root, "static"), out = path.join(root, "out");
  const report = await build(content, out, { statics });
  assert.deepEqual(report.problems, ["Code/A.md: nothing at /files/gone.zip"]);
  assert.deepEqual(["files/run", "files/a b.mp4", "img/c.png", "img/d.png", "files/kept.zip"].map(f => fs.existsSync(path.join(out, f))), [true, true, true, false, true]);
  assert.equal(fs.readFileSync(path.join(out, "_redirects"), "utf8"), "/old.png /img/c.png 301\n");
  assert.deepEqual((await corpus(content)).blog, fs.readFileSync(path.join(out, "blog.zip")));
  // The same address for two different files is a mistake.
  fs.mkdirSync(path.join(statics, "img"));
  fs.writeFileSync(path.join(statics, "img/c.png"), "other");
  await assert.rejects(build(content, out, { statics }), /\/img\/c.png is in both/);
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
    "a **b _c_** `d*` ~~e~~\nf  \ng": "<p>a <strong>b <em>c</em></strong> <code>d*</code> <del>e</del><br>\nf<br>\ng</p>",
    "2 * 3 * 4, snake_case_name, \\*x\\*, AT&T &amp; 1 < 2": "<p>2 * 3 * 4, snake_case_name, *x*, AT&amp;T &amp; 1 &lt; 2</p>",
    "a Span\\<byte\\> and <b>c</b>": "<p>a Span&lt;byte&gt; and <b>c</b></p>",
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
