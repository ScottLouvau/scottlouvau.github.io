// Show a passage as it looks on the page, from its lines of Markdown. In here
// `render` turns Markdown into HTML the way the page does.
import { flatten, matches } from "./find.js";
import { collapse } from "./preview.js";
import { passages } from "./search.js";
import { searchable } from "./words.js";

/**
 * An element with the lines around a match, which goes from `start` to `end`.
 * `source` is part of a note, and `code` is whether `start` is in a fence.
 */
export function snippet(render, { source: text, start, end, code }, plan) {
  // Take whole lines.
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const stop = text.indexOf("\n", end);
  const box = document.createElement("div");
  const raw = collapse(text.slice(from, stop < 0 ? text.length : stop).replace(/\r/g, ""));

  // Make the lines work as Markdown by themselves.
  let source = code ? raw : outdent(raw);
  if (code) {
    source = "````\n" + source + "\n````";
  } else if (/^\s*\|/.test(source)) {
    // A row needs a header to be a table. This one is hidden by the style sheet.
    const cells = source
      .trim()
      .split("\n")[0]
      .replace(/\\\||^\||\|$/g, "")
      .split("|").length;
    source = "|" + " |".repeat(cells) + "\n|" + "-|".repeat(cells) + "\n" + source;
  }

  fill(box, render(source));
  box.dataset.source = raw;

  // Every match was in a link target or other hidden markup, so show that.
  if (!matches(flatten(box), plan).length) {
    box.replaceChildren(document.createElement("code"));
    box.firstChild.textContent = raw;
  }

  // Leave out what is far from the match, if the lines are long.
  clip(box, plan, 100, 180);
  return box;
}

/** Put HTML in a snippet, without what would load, play or change the style. */
function fill(box, html) {
  box.className = "snippet";
  // Nothing loads from inside a template.
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const media of template.content.querySelectorAll("img,video,audio,style")) {
    media.replaceWith(media.alt ?? "");
  }
  box.append(template.content);

  // These could be the same as ids on the page.
  for (const h of box.querySelectorAll("[id]")) h.removeAttribute("id");
}

/**
 * Without the items above it, an item deep in a list would look like code. Move
 * each line left by as much as the shallowest line up to there.
 */
export function outdent(source) {
  let shift = Infinity;
  return source
    .split("\n")
    .map(line => {
      // Measure the indentation. A tab goes on to the next multiple of four.
      let depth = 0;
      const text = line.replace(/^[ \t]+/, space => {
        for (const c of space) depth += c === "\t" ? 4 - (depth % 4) : 1;
        return "";
      });

      if (!text) return "";

      // Move the line left.
      shift = Math.min(shift, depth);
      return " ".repeat(depth - shift) + text;
    })
    .join("\n");
}

// Keep the text near the best match.
function clip(root, plan, before, after) {
  const flat = flatten(root);
  const { text } = flat;
  const [best] = passages(searchable(text), plan, 1);
  if (!best) return;

  // Cut at spaces, and not to save only a few characters.
  let from = best.start - before;
  let to = Math.max(best.end + before, best.start + after);
  from = from <= 20 ? 0 : text.indexOf(" ", from) + 1;
  to = to >= text.length - 20 ? text.length : text.lastIndexOf(" ", to);
  cut(root, flat, from, to);
}

/** Keep the text between two offsets, with … where something was cut. */
function cut(root, { nodes }, from, to) {
  for (const { node, start } of nodes) {
    const a = Math.max(0, from - start);
    const b = Math.min(node.data.length, to - start);
    if (a === 0 && b === node.data.length) continue;
    node.data =
      b <= a
        ? ""
        : (a > 0 ? "… " : "") + node.data.slice(a, b) + (b < node.data.length ? " …" : "");
  }

  // Remove elements that are empty now, from the inside out.
  for (const e of [...root.querySelectorAll("*")].reverse()) {
    if (!e.textContent && !e.matches("td,th,tr,thead,br,hr,input")) e.remove();
  }

  // Line breaks are only for between what is left, and one empty line is enough.
  const left = nodes.filter(({ node }) => root.contains(node) && node.data.trim());
  for (const br of root.querySelectorAll("br")) {
    const before = left[0]?.node.compareDocumentPosition(br) & Node.DOCUMENT_POSITION_FOLLOWING;
    const after = left.at(-1)?.node.compareDocumentPosition(br) & Node.DOCUMENT_POSITION_PRECEDING;
    if (!before || !after || br.matches(".gap + .gap")) br.remove();
  }
}
