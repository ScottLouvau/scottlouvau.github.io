// Find words in what is on the page, and mark them without changing it.
import { frequencyGroups, prepareQuery, scanHits } from "./raw-search.js";
import { passages } from "./search.js";

const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,div,dt,dd,figcaption";

// Text with a newline between blocks, so words cannot join across them.
export function flatten(root) {
  const nodes = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "", block;
  for (let node; (node = walker.nextNode());) {
    const parent = node.parentElement;
    if (parent?.closest("style,script,nav,.meta")) continue;
    const own = parent?.closest(BLOCK) ?? null;
    if (nodes.length && own !== block) text += "\n";
    block = own;
    nodes.push({ node, start: text.length });
    text += node.data;
  }
  return { nodes, text };
}

/** A range for each match, joining neighbors, in the order they appear. */
export function matches({ nodes, text }, plan) {
  const spans = [];
  scanHits([text], plan, ({ start, end }) => {
    const last = spans.at(-1);
    if (last && /^[ -]?$/.test(text.slice(last.end, start))) last.end = end;
    else spans.push({ start, end });
  });
  let n = 0;
  const place = at => {
    while (nodes[n + 1]?.start < at) n++;
    return [nodes[n].node, Math.min(at - nodes[n].start, nodes[n].node.data.length)];
  };
  return spans.map(({ start, end }) => {
    const range = new Range();
    range.setStart(...place(start + 1).with(1, start - nodes[n].start));
    range.setEnd(...place(end));
    return { start, range };
  });
}
export function mark(name, ranges) {
  if (ranges.length) globalThis.CSS?.highlights?.set(name, new Highlight(...ranges));
  else globalThis.CSS?.highlights?.delete(name);
}

let found = [], current = 0;
/** Mark the words in this post and go to the best match. Returns how many. */
export function find(query, { scroll = true } = {}) {
  const article = document.querySelector("main article");
  const flat = flatten(article), plan = prepareQuery(query, frequencyGroups([flat.text]));
  found = plan.terms.length ? matches(flat, plan) : [];
  mark("match", found.map(f => f.range));
  const best = found.length && passages(flat.text, plan, 1)[0];
  current = best ? Math.max(0, found.findIndex(f => f.start >= best.start)) : 0;
  return show(scroll);
}
export function step(by) {
  current = (current + by + found.length) % (found.length || 1);
  return show(true);
}
function show(scroll) {
  const range = found[current]?.range;
  mark("current", range ? [range] : []);
  if (range && scroll) scrollTo(0, scrollY + range.getBoundingClientRect().top - innerHeight / 2);
  return found.length ? `${current + 1} of ${found.length}` : "No matches";
}
