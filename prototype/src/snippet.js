// Show a passage as it looks in the post, from its lines of Markdown.
import { flatten, matches } from "./find.js";
import { body } from "./pages.js";
import { passages } from "./search.js";

export function snippet(post, passage, plan, posts) {
  const text = post.body, from = text.lastIndexOf("\n", passage.start - 1) + 1, stop = text.indexOf("\n", passage.end);
  const box = document.createElement("div");
  let source = text.slice(from, stop < 0 ? text.length : stop).replace(/\r/g, "");
  const raw = source;
  if ((text.slice(0, from).match(/^\s*```/gm)?.length ?? 0) % 2) source = "```\n" + source + "\n```";
  else if (/^\s*\|/.test(source)) {
    // A row needs a header to be a table. This one is hidden by the style sheet.
    const cells = source.trim().split("\n")[0].replace(/\\\||^\||\|$/g, "").split("|").length;
    source = "|" + " |".repeat(cells) + "\n|" + "-|".repeat(cells) + "\n" + source;
  }
  box.className = "snippet";
  box.dataset.line = from;
  box.innerHTML = body({ ...post, body: source }, posts);
  for (const media of box.querySelectorAll("img,video,audio,style")) media.replaceWith(media.alt ?? "");
  for (const h of box.querySelectorAll("[id]")) h.removeAttribute("id");
  // Every match was in a link target or other hidden markup, so show that.
  if (!matches(flatten(box), plan).length) {
    box.replaceChildren(document.createElement("code"));
    box.firstChild.textContent = raw;
  }
  clip(box, plan, 100, 180);
  return box;
}
// Keep the text near the best match.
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
