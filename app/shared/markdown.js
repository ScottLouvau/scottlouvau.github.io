// Markdown to HTML, as a string, in Node and the browser.
// Covers CommonMark as people write it, GitHub's tables, task lists and bare
// links, and Obsidian's [[links]], ![[embeds]] and line breaks, where every
// newline in a paragraph shows. Leaves out reference links and footnotes. Raw
// HTML passes through, since the content is the site's own.

/** Make text safe between tags. */
export const escape = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// For an attribute in double quotes. Keeps entities that are already there.
const attribute = s =>
  s
    .replace(/&(?!#?\w+;)/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");

// For an href or src. Encodes spaces, what is past ASCII and stray % signs.
const url = s =>
  attribute(s.replace(/[^\x21-\x7e]+/g, encodeURIComponent).replace(/%(?![\da-f]{2})/gi, "%25"));

// Undo percent-encoding, or leave text alone if it is not valid.
const decode = s => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// A backslash before punctuation means the character itself.
const unescape = s => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");

// An empty line between blocks.
const GAP = '<br class="gap">';

// Tags that start a block of HTML, which runs to the next blank line.
const BLOCKS = new Set(
  (
    "address article aside blockquote center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 " +
    "header hr iframe legend li link main menu nav ol p pre script search section style summary table tbody td textarea tfoot th thead tr ul"
  ).split(" "),
);

/** The id for a heading, given its text. */
export const headingId = text =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-") || "heading";

/** The text of some HTML, without tags and with the common entities decoded. */
export const textOf = html =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(
      /&(lt|gt|quot|amp|nbsp);/g,
      (_, n) => ({ lt: "<", gt: ">", quot: '"', amp: "&", nbsp: "\u00a0" })[n],
    );

/**
 * Turn Markdown into HTML.
 *
 * `find(name)` looks up another note for a [[link]] or a link to an .md file. It returns { url, title }, or nothing if there is no such note.
 * `file(address)` gives the final address of an image or any other link.
 * `gaps` shows an empty line wherever the source has one between blocks. Pages
 * leave that to the margins of their style sheet.
 */
export function markdown(source, find = () => null, file = src => src, { gaps = false } = {}) {
  // How many headings have each id, so that repeated ones get a number.
  const ids = new Map();

  return render(blocks(source.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")), false);

  // ---- Blocks. Each is { p } for a paragraph's content or { html }, and
  // `gap` says whether a blank line came before it.

  /** Join blocks. A tight list leaves out the <p> in its items. */
  function render(list, tight) {
    return list
      .map((b, i) => (gaps && i && b.gap ? GAP : "") + (b.html ?? (tight ? b.p : `<p>${b.p}</p>`)))
      .join("\n");
  }

  /** Split lines into blocks. Lists and quotes call this again for what is in them. */
  function blocks(lines) {
    const out = [];
    let gap = false;
    let i = 0;
    const add = block => {
      out.push({ ...block, gap });
      gap = false;
    };

    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.trim()) {
        gap = true;
        i++;
      } else if (indent(line) >= 4) {
        // Indented code. Blank lines count as part of it, except at the end.
        const code = [];
        while (i < lines.length && (indent(lines[i]) >= 4 || !lines[i].trim())) {
          code.push(strip(lines[i++], 4));
        }
        const blank = !code.at(-1).trim();
        while (!code.at(-1).trim()) code.pop();
        add({ html: `<pre><code>${escape(code.join("\n"))}\n</code></pre>` });
        gap = blank;
      } else if ((m = FENCE.exec(line))) {
        // Fenced code, up to a fence that is at least as long or the end of the
        // text. Its lines lose the indentation of the opening fence.
        const [, margin, fence, info] = m;
        const code = [];
        const end = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
        for (i++; i < lines.length && !end.test(lines[i]); i++) {
          code.push(strip(lines[i], margin.length));
        }
        i++;

        const language = info.trim().split(/\s/)[0];
        add({
          html: `<pre><code${language ? ` class="language-${attribute(language)}"` : ""}>${escape(code.join("\n"))}${code.length ? "\n" : ""}</code></pre>`,
        });
      } else if ((m = HEADING.exec(line))) {
        add(heading(m[1].length, m[2] ?? ""));
        i++;
      } else if (RULE.test(line)) {
        add({ html: "<hr>" });
        i++;
      } else if (QUOTE.test(line)) {
        // A quote, without its > marks. A paragraph inside can go on without them.
        const inner = [];
        while (
          i < lines.length &&
          (QUOTE.test(lines[i]) || (inner.at(-1)?.trim() && !starts(lines, i)))
        ) {
          inner.push(lines[i++].replace(QUOTE, ""));
        }
        add({ html: `<blockquote>\n${render(blocks(inner), false)}\n</blockquote>` });
      } else if (ITEM.test(line)) {
        i = list(lines, i, add);
      } else if (isTable(lines, i)) {
        i = table(lines, i, add);
      } else if (htmlBlock(line, false)) {
        // Raw HTML. Scripts, styles, <pre> and comments go on to their closing
        // mark, and everything else to a blank line.
        const end = /^ {0,3}<(script|style|pre)\b/i.exec(line);
        const raw = [];
        const close = end
          ? new RegExp(`</${end[1]}>`, "i")
          : /^ {0,3}<!--/.test(line)
            ? /-->/
            : null;

        if (close) {
          do raw.push(lines[i]);
          while (!close.test(lines[i++]) && i < lines.length);
        } else {
          while (i < lines.length && lines[i].trim()) raw.push(lines[i++]);
        }

        add({ html: raw.join("\n") });
      } else {
        // A paragraph. A line of = or - under it makes it a heading.
        const text = [line.trimStart()];
        let level = 0;
        for (i++; i < lines.length; i++) {
          if ((m = /^ {0,3}(=+|-+)\s*$/.exec(lines[i]))) {
            level = m[1][0] === "=" ? 1 : 2;
            i++;
            break;
          }
          if (starts(lines, i)) break;
          text.push(lines[i].trimStart());
        }

        add(level ? heading(level, text.join("\n")) : { p: inline(text.join("\n").trimEnd()) });
      }
    }

    return out;
  }

  /** A heading, with an id that no other heading here has. */
  function heading(level, text) {
    const html = inline(text.trim());
    const id = headingId(textOf(html));
    const n = ids.get(id) ?? 0;
    ids.set(id, n + 1);
    return { html: `<h${level} id="${attribute(n ? `${id}-${n}` : id)}">${html}</h${level}>` };
  }

  /** Read a list from line `i`, add it, and return the line after it. */
  function list(lines, i, add) {
    const kind = ITEM.exec(lines[i])[2];
    const bullet = kind.at(-1);
    const ordered = kind.length > 1;
    const items = [];
    let loose = false;
    let blank = false;

    // Each turn reads one item. Another kind of bullet starts another list.
    for (
      let m;
      i < lines.length &&
      (m = ITEM.exec(lines[i])) &&
      m[2].at(-1) === bullet &&
      m[2].length > 1 === ordered &&
      !RULE.test(lines[i]);
    ) {
      if (items.length && blank) loose = items.at(-1).gap = true;

      // Later lines belong to the item if they are indented as far as its text.
      const space = m[3].replace(/\t/g, "    ").length;
      const width = m[1].length + m[2].length + (space > 4 || !m[4] ? 1 : space);
      const inner = [(space > 4 ? " ".repeat(space - 1) : "") + m[4]];

      // Collect those lines. Text right below also goes on with the item's
      // paragraph, even if it is not indented.
      blank = false;
      for (i++; i < lines.length; i++) {
        if (!lines[i].trim()) {
          blank = true;
          inner.push("");
        } else if (indent(lines[i]) >= width) {
          blank = false;
          inner.push(strip(lines[i], width));
        } else if (!blank && !ITEM.test(lines[i]) && !starts(lines, i)) {
          inner.push(lines[i].trimStart());
        } else {
          break;
        }
      }

      // Blank lines at the end are not part of the item.
      while (inner.length > 1 && !inner.at(-1)) inner.pop();

      // A task starts with [ ] or [x].
      const task = /^\[([ xX])\] +(?=\S)/.exec(inner[0]);
      if (task) inner[0] = inner[0].slice(task[0].length);

      // Blank lines between the blocks of any item make the whole list loose.
      const children = blocks(inner);
      if (children.slice(1).some(c => c.gap)) loose = true;
      items.push({
        children,
        task: task ? `<input type="checkbox" disabled${task[1] === " " ? "" : " checked"}> ` : "",
      });
    }

    const start = ordered && parseInt(kind) !== 1 ? ` start="${parseInt(kind)}"` : "";
    const tag = ordered ? "ol" : "ul";
    add({
      html: `<${tag}${start}>\n${items.map(({ children, task, gap }) => `<li>${task}${render(children, !loose)}${gaps && gap ? GAP : ""}</li>`).join("\n")}\n</${tag}>`,
    });

    // The blank line belongs between this list and what follows.
    return blank ? i - 1 : i;
  }

  /** Read a table from line `i`, add it, and return the line after it. */
  function table(lines, i, add) {
    const align = cells(lines[i + 1]).map(c =>
      /^:.*:$/.test(c) ? "center" : c.endsWith(":") ? "right" : c[0] === ":" ? "left" : "",
    );

    // Every row gets as many cells as the header.
    const row = (line, tag) => {
      const found = cells(line);
      return `<tr>${align.map((a, n) => `<${tag}${a ? ` style="text-align: ${a}"` : ""}>${inline(found[n] ?? "")}</${tag}>`).join("")}</tr>`;
    };

    const head = row(lines[i], "th");
    const body = [];
    for (i += 2; i < lines.length && lines[i].trim() && !starts(lines, i, false); i++) {
      body.push(row(lines[i], "td"));
    }

    add({
      html: `<table>\n<thead>\n${head}\n</thead>\n${body.length ? `<tbody>\n${body.join("\n")}\n</tbody>\n` : ""}</table>`,
    });
    return i;
  }

  // ---- Text within a block. Emphasis marks stay as objects until the end.

  /** Text to HTML. `linked` is whether it is inside a link, as links do not nest. */
  function inline(text, linked = false) {
    const out = [];
    let i = 0;

    // TOKEN finds everything that could be special. What is between is plain text.
    for (TOKEN.lastIndex = 0; ;) {
      const m = TOKEN.exec(text);
      const at = m ? m.index : text.length;
      if (at > i) out.push(escape(text.slice(i, at)));
      if (!m) break;

      const [all] = m;
      const next = text[at + all.length] ?? " ";
      const before = text[at - 1] ?? " ";
      i = at + all.length;
      let link;

      // In order, these are escapes, code, line breaks, entities, <links>, tags,
      // [[wiki links]], [links] and images, bare links, and marks for emphasis.
      if (all[0] === "\\") {
        out.push(all[1] === "\n" ? "<br>\n" : escape(all[1]));
      } else if (all[0] === "`") {
        // Code ends at a run of as many backticks.
        const end = new RegExp(`(?<!\`)${all}(?!\`)`, "g");
        end.lastIndex = i;
        const close = end.exec(text);
        if (close) {
          const code = text.slice(i, close.index).replace(/\n/g, " ");
          out.push(`<code>${escape(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code)}</code>`);
          i = close.index + all.length;
        } else {
          out.push(all);
        }
      } else if (/^ *\n/.test(all)) {
        out.push("<br>\n");
      } else if (all[0] === "&") {
        out.push(all);
      } else if (/^<[a-z][a-z\d+.-]+:/i.test(all)) {
        out.push(`<a href="${url(all.slice(1, -1))}">${escape(all.slice(1, -1))}</a>`);
      } else if (all[0] === "<") {
        out.push(all);
      } else if (/^!?\[\[/.test(all)) {
        out.push(wiki(all));
      } else if (/^!?\[/.test(all) && (link = linkAt(text, at + all.length - 1))) {
        i = link.end;
        if (all[0] === "!") {
          out.push(image(file(link.href), textOf(inline(link.label, true)), link.title));
        } else {
          const href = target(link.href);
          const title = link.title ? ` title="${attribute(link.title)}"` : "";
          const label = inline(link.label, true);
          out.push(linked ? label : `<a href="${href}"${title}>${label}</a>`);
        }
      } else if (/^[hw]/i.test(all)) {
        // A bare link leaves out punctuation at its end, and a ) without its (.
        let href = all.replace(/[?!.,:;*_~'"]+$/, "");
        while (href.endsWith(")") && href.split(")").length > href.split("(").length) {
          href = href.slice(0, -1);
        }

        if (linked || /[\p{L}\p{N}/]/u.test(before) || !/\.|\/\/\w/.test(href.slice(4))) {
          out.push(escape(all));
        } else {
          out.push(
            `<a href="${url(/^w/i.test(href) ? `https://${href}` : href)}">${escape(href)}</a>`,
          );
          i = at + href.length;
        }
      } else if (/^[*_~]/.test(all)) {
        // Whether the marks can open or close emphasis depends on what is beside
        // them.
        const left =
          !/\s/.test(next) &&
          (!PUNCTUATION.test(next) || /\s/.test(before) || PUNCTUATION.test(before));
        const right =
          !/\s/.test(before) &&
          (!PUNCTUATION.test(before) || /\s/.test(next) || PUNCTUATION.test(next));
        // Underscores do neither inside a word, as in snake_case.
        const word = all[0] === "_";
        out.push({
          mark: all[0],
          n: all.length,
          size: all.length,
          opens: left && (!word || !right || PUNCTUATION.test(before)),
          closes: right && (!word || !left || PUNCTUATION.test(next)),
          start: "",
          end: "",
        });
      } else {
        out.push(escape(all));
      }

      TOKEN.lastIndex = i;
    }
    emphasize(out);
    return out
      .map(o => (typeof o === "string" ? o : o.end + o.mark.repeat(o.n) + o.start))
      .join("");
  }

  /** The final address of a link. */
  function target(href) {
    const found = /\.md(#|$)/.test(href) && !/^[a-z]+:|^\/\//i.test(href) && note(decode(href));
    return found ? found.href : url(file(href));
  }

  /**
   * Look up a note by name, which can end in #heading. Without a name, the heading
   * is in this note.
   */
  function note(name) {
    const [path, ...headings] = name.split("#");
    const last = headings.at(-1);
    // Blocks, as in #^a1b2, have no id of their own here.
    const hash = last && last[0] !== "^" ? `#${headingId(last)}` : "";
    if (!path) return hash && { href: hash, title: last };

    const found = find(path);
    return found && { href: url(found.url + hash), title: found.title };
  }

  /** HTML for a [[link]] or an ![[embed]], given with its brackets. */
  function wiki(all) {
    // A label comes after a |, which is written \| in a table.
    const [name, ...rest] = all
      .replace(/^!?\[\[|\]\]$/g, "")
      .split("|")
      .map(s => s.replace(/\\$/, "").trim());
    const label = rest.join("|");

    if (all[0] === "!" && /\.\w+$/.test(name) && !/\.md$/i.test(name)) {
      return image(
        file(name),
        label ||
          name
            .split("/")
            .at(-1)
            .replace(/\.\w+$/, ""),
      );
    }

    const found = note(name);
    return found
      ? `<a href="${found.href}">${escape(label || found.title || name)}</a>`
      : escape(label || name);
  }
}

// Obsidian puts a size after the name, as in ![[a.png|300]] or ![A|300x200](a.png).
function image(src, alt, title) {
  const size = /(?:^|\|)\s*(\d+)(?:x(\d+))?\s*$/.exec(alt);
  const box = size ? ` width="${size[1]}"${size[2] ? ` height="${size[2]}"` : ""}` : "";
  if (size) alt = alt.slice(0, size.index);
  if (/\.(mp4|webm|mov|m4v)$/i.test(src)) return `<video src="${url(src)}"${box} controls></video>`;
  if (/\.(mp3|m4a|ogg|wav|flac)$/i.test(src)) return `<audio src="${url(src)}" controls></audio>`;
  return `<img src="${url(src)}" alt="${attribute(alt)}"${title ? ` title="${attribute(title)}"` : ""}${box} loading="lazy">`;
}

// The first line of each kind of block.
const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;

// What counts as punctuation beside emphasis.
const PUNCTUATION = /[\p{P}\p{S}]/u;

// What `inline` looks for. It lists them in the same order, with HTML comments
// among the tags.
const TOKEN =
  /\\[!-/:-@[-`{-~\n]|`+| *\n|&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});|<[a-z][a-z\d+.-]+:[^\s<>]*>|<!--[^]*?-->|<\/?([a-z][a-z\d-]*)(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?>|!?\[\[[^\][\n]+\]\]|!?\[|(?:https?:\/\/|www\.)[^\s<]+|\*+|_+|~~/gi;

/**
 * The columns of white space at the start of a line. A tab goes on to the next
 * multiple of four.
 */
function indent(line) {
  let n = 0;
  for (const c of line) {
    if (c === " ") n++;
    else if (c === "\t") n += 4 - (n % 4);
    else break;
  }
  return n;
}

/**
 * Take some columns of white space off the start of a line. Can take a part of a
 * tab.
 */
function strip(line, columns) {
  let n = 0;
  let i = 0;
  for (; n < columns && /[ \t]/.test(line[i] ?? ""); i++) n += line[i] === "\t" ? 4 - (n % 4) : 1;
  return " ".repeat(Math.max(0, n - columns)) + line.slice(i);
}

/** The cells of a table row. \| is a | inside a cell. */
const cells = line =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map(c => c.trim().replace(/\\\|/g, "|"));

/**
 * Whether a table starts here, which takes a header above a row of dashes with as
 * many cells.
 */
const isTable = (lines, i) =>
  lines[i].includes("|") &&
  /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(lines[i + 1] ?? "") &&
  lines[i + 1].includes("|") &&
  cells(lines[i]).length === cells(lines[i + 1]).length;

// Other tags start a block only on their own line, and not within a paragraph.
function htmlBlock(line, inParagraph) {
  if (/^ {0,3}<!--/.test(line)) return true;
  const tag = /^ {0,3}<\/?([a-z][a-z\d]*)(?=[\s/>]|$)/i.exec(line)?.[1].toLowerCase();
  return BLOCKS.has(tag) || Boolean(tag && !inParagraph && /^\s*<[^<>]*>\s*$/.test(line));
}

/** Whether a line ends the paragraph before it. */
function starts(lines, i, tables = true) {
  const line = lines[i];
  const item = ITEM.exec(line);
  return (
    !line.trim() ||
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    htmlBlock(line, true) ||
    Boolean(item?.[4] && (item[2].length === 1 || parseInt(item[2]) === 1)) ||
    (tables && isTable(lines, i))
  );
}

// [label](address "title"), starting at the bracket.
const DESTINATION =
  /\(\s*(<[^<>\n]*>|(?:\\[^]|[^\s()\\]|\((?:\\[^]|[^\s()\\])*\))*)(?:\s+("(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'))?\s*\)/y;

/** Read a link from its opening bracket. Returns nothing if it is not one. */
function linkAt(text, open) {
  let depth = 0;
  let i = open;

  // Find the ] that closes the label, past other brackets and code.
  for (; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
    } else if (text[i] === "`") {
      const run = /^`+/.exec(text.slice(i))[0];
      const close = text.indexOf(run, i + run.length);
      i = (close < 0 ? i : close) + run.length - 1;
    } else if (text[i] === "[") {
      depth++;
    } else if (text[i] === "]" && !--depth) {
      break;
    }
  }

  // The address in parentheses has to follow right away.
  DESTINATION.lastIndex = i + 1;
  const m = i < text.length && DESTINATION.exec(text);

  return (
    m && {
      label: text.slice(open + 1, i),
      href: unescape(m[1].replace(/^<|>$/g, "")),
      title: m[2] && unescape(m[2].slice(1, -1)),
      end: DESTINATION.lastIndex,
    }
  );
}

// Pair up emphasis marks, by the rules in the CommonMark spec.
function emphasize(out) {
  const marks = out.filter(o => typeof o !== "string");
  for (let c = 0; c < marks.length; c++) {
    const close = marks[c];
    while (close.closes && close.n) {
      // Look back for the nearest mark that this one can close.
      let o = c - 1;
      for (; o >= 0; o--) {
        const open = marks[o];
        if (
          open.opens &&
          open.n &&
          open.mark === close.mark &&
          (!(open.closes || close.opens) ||
            (open.size + close.size) % 3 ||
            !(open.size % 3 || close.size % 3))
        ) {
          break;
        }
      }
      if (o < 0) break;

      // Two marks on both sides make it strong. Marks that are left over can pair
      // up again.
      const open = marks[o];
      const n = open.n > 1 && close.n > 1 ? 2 : 1;
      const tag = close.mark === "~" ? "del" : n === 2 ? "strong" : "em";
      open.start = `<${tag}>${open.start}`;
      close.end += `</${tag}>`;
      open.n -= n;
      close.n -= n;

      // Marks in between that did not pair up stay as text.
      for (let k = o + 1; k < c; k++) marks[k].opens = marks[k].closes = false;
    }
  }
}
