// What counts as a word. This mirrors words.rs and markdown.rs in
// core/search-index, and tests/parity.test.mjs compares them.

// Characters in words, and those that encoded data can have as well.
const WORD = "\\p{Alphabetic}\\p{M}\\p{N}";
const RUN = `${WORD}+/_-`;

/** Runs of letters, marks and digits, for text as people see it. */
export const words = new RegExp(`[${WORD}]+`, "gu");

/** Lowercase for ASCII letters alone, as in the index. */
export const fold = text => text.replace(/[A-Z]/g, c => c.toLowerCase());

// Too long to be a word.
const long = new RegExp(`[${WORD}]{16,}`, "gu");
// Could be encoded data.
const ascii = new RegExp(`(?<![${RUN}])[A-Za-z0-9+/_-]+(?![${RUN}])`, "gu");
// Past ASCII and not in a word.
const other = new RegExp(`[^\\0-\\x7f${WORD}]+`, "gu");

const decoder = new TextDecoder("utf-8", { fatal: true });

/** Whether a run is encoded data, before its punctuation splits it into words. */
function encoded(run, at, text) {
  if (at >= 7 && fold(text.slice(at - 7, at)) === "base64,") return true;
  if (/^\d+$/.test(run)) return false;

  // Padding with = is a sign of Base64.
  const end = at + run.length;
  const padding = text[end] !== "=" ? 0 : text[end + 1] === "=" ? 2 : 1;
  // Any word character next to the padding makes this something else.
  if (
    padding &&
    (run.length + padding) % 4 === 0 &&
    text.slice(end + padding, end + padding + 2).search(words) !== 0
  ) {
    return true;
  }

  // Without padding, only mixed case looks like it.
  if (run.length < 4 || !/^.+[A-Z]/.test(run) || !/[a-z]/.test(run)) return false;
  if (run.length > 15) return run.match(/[a-z][A-Z]/g)?.length >= 2;

  // Short runs without padding have to decode to text.
  const url = /[-_]/.test(run);
  if (run.length % 4 === 1 || (url && /[+/]/.test(run))) return false;
  const standard = url ? run.replace(/-/g, "+").replace(/_/g, "/") : run;
  const bytes = atob(standard);

  // Encoding the bytes again has to give the same.
  if (btoa(bytes).replace(/=+$/, "") !== standard) return false;

  try {
    return !/\p{Cc}/u.test(decoder.decode(Uint8Array.from(bytes, c => c.charCodeAt())));
  } catch {
    return false;
  }
}

const blank = text => " ".repeat(text.length);

/**
 * Text of the same length with only the words that can be found. Curly quotes,
 * dashes, encoded data and words of more than 15 characters become spaces. All
 * that is left past ASCII is letters, so scanning it is simple and fast.
 */
export function searchable(text) {
  text = text
    .replace(ascii, (run, at) => (encoded(run, at, text) ? blank(run) : run))
    .replace(long, blank);
  return /[^\0-\x7f]/.test(text) ? text.replace(other, blank) : text;
}

/** Where the text of a note starts, after any byte order mark and front matter. */
export function bodyStart(source) {
  const start = /^\ufeff*/.exec(source)[0].length;

  // It starts with --- and a line that is not blank, and ends with --- or ...
  const front = /^---[^\S\n]*\n(?![^\S\n]*\n)(?:[^]*?\n)??(?:---|\.\.\.)[^\S\n]*(?:\n|$)/.exec(
    source.slice(start),
  );

  return start + (front?.[0].length ?? 0);
}

/** Blank out the addresses of inline links, which end on the same line. */
function hideLinks(text) {
  // Text before `kept` has been copied.
  let out = "";
  let kept = 0;
  let at = 0;
  while ((at = text.indexOf("](", at)) >= 0) {
    const from = (at += 2);

    // Look for the parenthesis that closes this one.
    for (let depth = 1, escaped = false; at < text.length;) {
      const c = text[at++];
      if (c === "\n") break;
      if (escaped) {
        escaped = false;
      } else if (c === "\\") {
        escaped = true;
      } else if (c === "(") {
        depth++;
      } else if (c === ")" && !--depth) {
        out += text.slice(kept, from) + " ".repeat(at - 1 - from);
        kept = at - 1;
        break;
      }
    }
  }
  return out + text.slice(kept);
}

/** The same for Markdown, without the addresses of links. */
export const searchableNote = source => searchable(hideLinks(source));

const number = /^\p{Nd}+$/u;
/** The words of a query, folded. Numbers split into groups of four digits. */
export const terms = query =>
  (searchable(query).match(words) ?? []).flatMap(word =>
    number.test(word) ? word.match(/.{1,4}/gu) : fold(word),
  );
