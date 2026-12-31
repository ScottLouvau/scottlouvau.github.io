// node compare-posts.mjs <content folder> <Hugo output folder>
// Render every post in Chromium and compare its text, structure, links and
// heading IDs with a Hugo build of the same content. Hugo's curly quotes and
// other typography do not count.
// Run `npx playwright install chromium` once first.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { load } from "./build.mjs";
import { markdown } from "./src/markdown.js";
import { find, refs } from "./src/site.js";

const [content, hugo] = process.argv.slice(2), posts = load(content);
// Runs in the page. One entry per tag and run of text, without the wrappers
// that only one side adds.
function compare({ ours, html, url }) {
  const theirs = new DOMParser().parseFromString(html, "text/html").querySelector(".post-content");
  if (!theirs) return null;
  theirs.querySelectorAll("a.anchor").forEach(a => a.remove());
  const base = new URL(url, "https://relentlessoptimizer.com/");
  const outline = root => {
    const out = [];
    const text = s => {
      if (out.at(-1)?.startsWith("'")) out[out.length - 1] += s;
      else out.push("'" + s);
    };
    (function walk(node) {
      for (const e of node.childNodes) {
        if (e.nodeType === Node.TEXT_NODE) text(e.data);
        if (e.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = e.localName, skip = e.matches("div.highlight, pre span");
        if (skip) { walk(e); continue; }
        let line = `<${tag}`;
        if (/^h\d$/.test(tag)) line += ` id=${e.id}`;
        for (const name of ["href", "src"]) if (e.hasAttribute(name)) line += ` ${name}=${new URL(e.getAttribute(name), base).href}`;
        for (const name of ["alt", "title", "start"]) if (e.getAttribute(name)) line += ` ${name}=${e.getAttribute(name)}`;
        const align = e.style.textAlign || e.getAttribute("align");
        if (align) line += ` align=${align}`;
        out.push(line + ">");
        walk(e);
        out.push(`</${tag}>`);
      }
    })(root);
    const plain = s => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").replace(/–/g, "--").replace(/—/g, "---").replace(/«/g, "<<").replace(/»/g, ">>");
    // Space at the edge of a block does not show.
    const inline = s => /^<\/?(a|b|code|del|em|i|img|kbd|s|span|strong|sub|sup|u)\b/.test(s ?? "");
    let pre = 0;
    return out.map(plain).map((s, i) => {
      if (s === "<pre>") pre++;
      if (s === "</pre>") pre--;
      if (s[0] !== "'") return s;
      if (pre) return s.trimEnd();
      s = s.slice(1).replace(/\s+/g, " ");
      if (!inline(out[i - 1])) s = s.trimStart();
      if (!inline(out[i + 1])) s = s.trimEnd();
      return "'" + s;
    }).filter(s => s !== "'");
  };
  return [outline(new DOMParser().parseFromString(ours, "text/html").body), outline(theirs)];
}

// Longest common subsequence, as runs of what each side has instead.
function diff(a, b) {
  const w = b.length + 1, best = new Uint32Array((a.length + 1) * w), runs = [];
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  }
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
    const run = { ours: [], hugo: [] };
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j === b.length || i < a.length && best[(i + 1) * w + j] >= best[i * w + j + 1]) run.ours.push(a[i++]);
      else run.hugo.push(b[j++]);
    }
    runs.push(run);
  }
  return runs;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  let pages = 0, same = 0, differences = 0;
  for (const p of posts) {
    const file = path.join(hugo, p.url, "index.html");
    const both = fs.existsSync(file) && await page.evaluate(compare, { ours: markdown(refs(p.body), name => find(posts, name)), html: fs.readFileSync(file, "utf8"), url: p.url });
    if (!both) { console.log(`${p.path}: no post in the Hugo output`); continue; }
    pages++;
    const runs = diff(...both);
    if (!runs.length) { same++; continue; }
    differences += runs.length;
    console.log(`${p.path}: ${runs.length}`);
    for (const { ours, hugo } of runs) {
      const a = ours.join(" "), b = hugo.join(" ");
      let from = 0, end = 0;
      while (from < a.length && a[from] === b[from]) from++;
      while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
      const show = s => s.slice(Math.max(0, from - 40), Math.min(from + 200, s.length - Math.max(0, end - 40)));
      console.log(`  ours ${show(a)}\n  Hugo ${show(b)}`);
    }
  }
  console.log(`${same} of ${pages} posts match, ${differences} differences in the rest`);
} finally { await browser.close(); }
