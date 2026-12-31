// node bench.mjs <content folder> [queries.tsv]
// Check both engines against each other and time them on the whole blog.
import fs from "node:fs";
import raw from "./vendor/raw-search.cjs";
import { load } from "./build.mjs";
import { regex, search } from "./src/search.js";
import { create } from "./src/simd.js";

const [content, file] = process.argv.slice(2);
const posts = load(content), stats = raw.frequencyGroups(posts.flatMap(p => [p.title, p.body]));
const module = new WebAssembly.Module(fs.readFileSync(new URL("src/scan.wasm", import.meta.url)));
let time = performance.now();
const simd = create(module, posts);
console.log(`setup ${(performance.now() - time).toFixed(1)} ms`);
const queries = file ? fs.readFileSync(file, "utf8").split("\n").slice(1).map(l => l.split("\t")[0]).filter(Boolean)
  : ["the", "and the", "optimize performance", "how much you need to retire", "elevator shafts", "wordle best starting guess",
    "a b c d e f g h", "github", "C#", "café “naïve”", "zzzz", "i", "steam deck oled charging speed", "401k roth ira conversion"];
const key = r => JSON.stringify(r.hits.map(h => [h.post.path, h.score, h.body]));
const median = list => list.sort((a, b) => a - b)[list.length >> 1];
const totals = [[], []];
for (const query of [...new Set(queries)]) {
  if (key(search(posts, query, stats, regex)) !== key(search(posts, query, stats, simd))) throw new Error(`results differ for ${query}`);
  const ms = [regex, simd].map(engine => median(Array.from({ length: 41 }, () => search(posts, query, stats, engine).ms)));
  ms.forEach((t, i) => totals[i].push(t));
  if (!file) console.log(ms.map(t => t.toFixed(2).padStart(6)).join(" "), query);
}
console.log(`${totals[0].length} queries agree. Median regex ${median(totals[0]).toFixed(2)} ms, SIMD ${median(totals[1]).toFixed(2)} ms. ` +
  `Slowest ${Math.max(...totals[0]).toFixed(2)} and ${Math.max(...totals[1]).toFixed(2)} ms.`);
