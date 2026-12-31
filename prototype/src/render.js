// Markdown to DOM, and highlights on top of the result.
import { marked } from "marked";
import raw from "../vendor/raw-search.cjs";
import { refs, resolve, smart } from "./site.js";
import { passages } from "./search.js";

const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,div,dt,dd,figcaption";

function* textNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) yield walker.currentNode;
}

// The content is the site's own, so raw HTML passes through as it does in Hugo.
export function markdown(source, posts) {
  const template = document.createElement("template");
  template.innerHTML = marked.parse(refs(source), { gfm: true });
  const root = template.content;
  let block, state;
  for (const node of textNodes(root)) {
    if (node.parentElement?.closest("code,pre,style,script")) continue;
    const own = node.parentElement?.closest(BLOCK) ?? null;
    if (own !== block || !state) { block = own; state = {}; }
    node.data = smart(node.data, state);
  }
  const used = new Map();
  for (const h of root.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    // Goldmark drops punctuation but keeps each space as a hyphen.
    const id = h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "heading";
    const n = used.get(id) ?? 0;
    used.set(id, n + 1);
    h.id ||= n ? `${id}-${n}` : id;
  }
  for (const table of root.querySelectorAll("table")) {
    const box = document.createElement("div");
    box.className = "scroll";
    table.replaceWith(box);
    box.append(table);
  }
  for (const img of root.querySelectorAll("img")) {
    img.loading = "lazy";
    if (img.alt) img.alt = smart(img.alt);
  }
  // Hugo gives bare www. links https.
  for (const a of root.querySelectorAll('a[href^="http://www."]')) {
    if (a.getAttribute("href") === "http://" + a.textContent) a.href = "https://" + a.textContent;
  }
  link(root, posts);
  return root;
}
// Links to posts that have not arrived yet stay inert until the next call.
export function link(root, posts) {
  for (const a of root.querySelectorAll('a[href^="ref:"], a[data-ref]')) {
    const ref = a.dataset.ref ?? decodeURI(a.getAttribute("href")), url = resolve(posts, ref);
    if (url) { a.href = url; delete a.dataset.ref; }
    else { a.dataset.ref = ref; a.removeAttribute("href"); }
  }
}

// Text with a newline between blocks, so words cannot join across them.
function flatten(root) {
  const nodes = [];
  let text = "", block;
  for (const node of textNodes(root)) {
    if (node.parentElement?.closest("style,script")) continue;
    const own = node.parentElement?.closest(BLOCK) ?? null;
    if (nodes.length && own !== block) text += "\n";
    block = own;
    nodes.push({ node, start: text.length });
    text += node.data;
  }
  return { nodes, text };
}

// Wrap every matching word, splitting where formatting changes inside one.
export function highlight(root, plan) {
  const { nodes, text } = flatten(root), spans = [], marks = [];
  raw.scanHits([text], plan, ({ start, end }) => {
    const last = spans.at(-1);
    if (last && /^[ -]?$/.test(text.slice(last.end, start))) last.end = end;
    else spans.push({ start, end });
  });
  let s = 0;
  for (const { node, start } of nodes) {
    const end = start + node.data.length;
    while (spans[s]?.end <= start) s++;
    let rest = node, at = start;
    for (let i = s; spans[i]?.start < end; i++) {
      const from = Math.max(spans[i].start, at), to = Math.min(spans[i].end, end);
      if (from > at) rest = rest.splitText(from - at);
      const next = to < end ? rest.splitText(to - from) : null;
      const mark = document.createElement("mark");
      rest.replaceWith(mark);
      mark.append(rest);
      marks.push({ mark, start: from });
      if (!next) break;
      rest = next;
      at = to;
    }
  }
  return { text, marks };
}

export function lines(body, { start, end }) {
  const stop = body.indexOf("\n", end);
  return [body.lastIndexOf("\n", start - 1) + 1, stop < 0 ? body.length : stop];
}
// Render the source lines around a passage, then keep the text near the best
// match in the result.
export function snippet(body, passage, plan, posts) {
  const [from, stop] = lines(body, passage);
  const before = body.slice(0, from), box = document.createElement("div");
  let source = body.slice(from, stop).replace(/\r/g, "");
  if ((before.match(/^\s*```/gm)?.length ?? 0) % 2) source = "```\n" + source + "\n```";
  else if (/^\s*\|/.test(source)) {
    // A row needs a header to be a table. This one is hidden by the style sheet.
    const cells = source.trim().split("\n")[0].replace(/\\\||^\||\|$/g, "").split("|").length;
    source = "|" + " |".repeat(cells) + "\n|" + "-|".repeat(cells) + "\n" + source;
  }
  box.className = "snippet";
  box.append(markdown(source, posts));
  for (const media of box.querySelectorAll("img,video,audio,style")) media.replaceWith(media.alt ?? "");
  for (const h of box.querySelectorAll("[id]")) h.removeAttribute("id");
  const { marks } = highlight(box, plan);
  // Every match was in a link target or other hidden markup, so show that.
  if (!marks.length) {
    box.replaceChildren(document.createElement("code"));
    box.firstChild.textContent = source;
    highlight(box, plan);
  }
  clip(box, plan, 100, 180);
  return box;
}
function clip(root, plan, before, after) {
  const { nodes, text } = flatten(root), [best] = passages(text, plan, 1);
  if (!best) return;
  let from = best.start - before, to = Math.max(best.end + before, best.start + after);
  from = from <= 20 ? 0 : text.indexOf(" ", from) + 1;
  to = to >= text.length - 20 ? text.length : text.lastIndexOf(" ", to);
  for (const { node, start } of nodes) {
    const a = Math.max(0, from - start), b = Math.min(node.data.length, to - start);
    if (a === 0 && b === node.data.length) continue;
    node.data = b <= a ? "" : (a > 0 ? "… " : "") + node.data.slice(a, b) + (b < node.data.length ? " …" : "");
  }
  for (const e of [...root.querySelectorAll("*")].reverse()) if (!e.textContent && !e.matches("td,th,tr,thead,br,hr")) e.remove();
}
