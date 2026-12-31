// node compare.mjs <content folder> <Hugo output folder>
// Check addresses and listing details against a Hugo build of the same content.
import fs from "node:fs";
import path from "node:path";
import { load } from "./build.mjs";
import { minutes, route, summary } from "./src/site.js";

const [content, hugo] = process.argv.slice(2), posts = load(content);
const read = file => fs.readFileSync(path.join(hugo, file), "utf8");
const text = html => html.replace(/<[^>]*>/g, "").replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
  .replace(/&(\w+);/g, (m, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", ndash: "–", mdash: "—" })[n] ?? m)
  .replace(/\s+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").replace(/–/g, "--").replace(/—/g, "---").trim();
let checked = 0, different = 0;
const check = (what, ours, theirs) => {
  checked++;
  if (ours !== theirs) { different++; console.log(`${what}\n  ours ${ours}\n  Hugo ${theirs}`); }
};

const live = new Set([...read("sitemap.xml").matchAll(/<loc>https?:\/\/[^/<]+([^<]*)/g)].map(m => decodeURIComponent(m[1])));
for (const p of posts) check(`${p.path} is in the sitemap`, live.has(p.url), true);
for (const url of live) if (!route(posts, url)) console.log(`Hugo only: ${url}`);

for (let page = 1; ; page++) {
  const file = page === 1 ? "index.html" : `page/${page}/index.html`;
  if (!fs.existsSync(path.join(hugo, file))) { check("listing pages", route(posts, `/page/${page}/`), null); break; }
  const items = route(posts, `/page/${page}/`)?.items ?? [];
  const entries = read(file).match(/<article[^]*?<\/article>/g);
  check(`${file} entries`, items.length, entries.length);
  entries.slice(0, items.length).forEach((html, i) => {
    const p = items[i];
    check(`${p.path} address`, p.url, decodeURIComponent(/href="?(?:https?:\/\/[^/]+)?([^"\s>]+)/.exec(html)[1]));
    check(`${p.path} title`, text(p.title), text(/<h2>[^]*?<\/h2>/.exec(html)[0]));
    check(`${p.path} minutes`, minutes(p.body), +/(\d+) min/.exec(text(html))[1]);
    check(`${p.path} summary`, text(summary(p.body).replace(/&/g, "&amp;").replace(/</g, "&lt;")), text(/<p>[^]*$/.exec(html)[0]));
  });
}
console.log(`${different} of ${checked} checks differ`);
