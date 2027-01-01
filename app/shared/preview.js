// The first lines of a note, as they look on the page. This works on the HTML as text, so
// that a build without a browser can make the same previews.
import { escape } from "./markdown.js";

// About five lines on the page. Nothing is cut to save only a few characters.
const ROOM = 400;
const SPARE = 20;

/** Links to a heading of a note need its address when they are shown on another page. */
export const elsewhere = (html, url) => html.replace(/(<a href=")(?=#)/g, `$1${url}`);

/** HTML for the start of a note, or nothing if it has no text. */
export function opening(render, text, title) {
  const html = trim(render(firstLines(text, title)));
  return html && `<div class="snippet opening">${html}</div>`;
}

/** Up to five lines with text, without pictures, rules or a repeated title. */
export function firstLines(text, title) {
  if (/^---\s*\n\S/.test(text)) return ""; // Front matter goes on past the part we have.

  const out = [];
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    // Leave out pictures and rules, and the title if nothing came before it.
    if (/^\s*(!\[.*[)\]]|-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    if (!count && line.replace(/^#+\s+/, "").trim() === title) continue;

    if (line.trim() && ++count > 5) break;
    out.push(line);
  }
  return collapse(out.join("\n"));
}

/** Leave at most one empty line in a row. */
export const collapse = source => source.replace(/\n(?:[ \t]*\n){2,}/g, "\n\n");

// What loads, plays, runs or changes the style, with everything inside. The end can be
// past the part we have.
const LEFT_OUT =
  /<!--[^]*?(?:-->|$)|<(style|script|video|audio|iframe|object|svg|template|textarea|title|select)\b[^]*?(?:<\/\1\s*>|$)/gi;

// A tag, an entity, or the text up to the next of either.
const PART = /<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|&(?:#\w+|\w+);|[<&]|[^<&]+/gi;

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;

// These can be empty and still matter.
const KEEP = /^(td|th|tr|thead)$/;

/**
 * Keep about the first five lines of some HTML. Notes can contain any HTML, so this closes
 * what is open and leaves out end tags of nothing, and a preview cannot spill into the page
 * around it.
 */
export function trim(html) {
  const parts = [...html.replace(LEFT_OUT, "").matchAll(PART)].map(([all, end, name, rest]) => {
    name = name?.toLowerCase();
    if (!name) return { text: all === "<" ? "&lt;" : all };
    // Its text stands in for a picture.
    if (name === "img")
      return { text: /\salt="([^"]*)"/i.exec(rest)?.[1].replace(/</g, "&lt;") ?? "" };
    // An id could be the same as one on the page.
    const tag = `<${end}${name}${rest.replace(/\sid\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")}>`;
    return { tag, name, end: Boolean(end) };
  });

  const length = text => (/^&[#\w]+;$/.test(text) ? 1 : text.length);
  const total = parts.reduce((n, { text }) => n + (text ? length(text) : 0), 0);
  let room = total > ROOM + SPARE ? ROOM : Infinity;

  // The tags that are open, with where each is in `out`, and how many of `out` had text
  // or something else to see by then.
  const out = [];
  const open = [];
  let seen = 0;
  const close = () => {
    const { name, at, before } = open.pop();
    // Leave out elements with nothing in them.
    if (seen === before && !KEEP.test(name)) out.length = at;
    else out.push(`</${name}>`);
  };

  for (const { text, tag, name, end } of parts) {
    if (text !== undefined) {
      const size = length(text);
      if (size > room) {
        // Stop at a space, in this text or before it.
        const cut = size === 1 ? "" : text.slice(0, Math.max(0, text.lastIndexOf(" ", room)));
        // Without any of it, the … goes after the last element that had text.
        while (!cut && open.length && open.at(-1).before === seen) close();
        out.push(cut, " …");
        seen++;
        break;
      }
      room -= size;
      out.push(text);
      if (text.trim()) seen++;
    } else if (end) {
      // Close what is open inside it too. </p> without <p> would make an empty one.
      if (open.some(o => o.name === name)) {
        while (open.at(-1).name !== name) close();
        close();
      }
    } else if (VOID.test(name)) {
      out.push(tag);
      if (name === "input" || name === "hr") seen++;
    } else {
      open.push({ name, at: out.length, before: seen });
      out.push(tag.replace(/\/>$/, ">"));
    }
  }
  while (open.length) close();

  // Line breaks are only for between what is left, and one empty line is enough.
  const kept = out
    .join("")
    .replace(/(<br class="gap">\s*)+/g, "$1")
    .replace(/(\s*<br[^>]*>\s*)+(?=(\s*<\/[^>]*>)*\s*$)/, "")
    .replace(/^(\s*<br[^>]*>)+\s*/, "");

  // Punctuation alone is not worth showing.
  return /[\p{L}\p{N}]/u.test(kept.replace(/<[^>]*>|&\w+;/g, "")) ? kept : "";
}
