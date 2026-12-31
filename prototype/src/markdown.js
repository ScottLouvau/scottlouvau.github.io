// Markdown to HTML, as a string, in Node and the browser.
// Covers CommonMark as people write it, GitHub's tables, task lists and bare
// links, and Obsidian's [[links]] and ![[embeds]]. Leaves out reference links
// and footnotes. Raw HTML passes through, since the content is the site's own.

const escape = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attribute = s => s.replace(/&(?!#?\w+;)/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const url = s => attribute(s.replace(/[^\x21-\x7e]+/g, encodeURIComponent).replace(/%(?![\da-f]{2})/gi, "%25"));
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
const unescape = s => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");

// Other names in angle brackets, as in Span<byte>, are text.
const TAGS = new Set(("a abbr audio b blockquote br button caption center cite code col colgroup dd del details dfn div dl dt em " +
  "figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i iframe img input ins kbd li main mark nav ol p picture pre q s samp " +
  "script section small source span strong style sub summary sup svg table tbody td tfoot th thead tr track u ul var video wbr").split(" "));
const INLINE = /^(a|abbr|b|br|cite|code|del|dfn|em|i|img|input|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|u|var|wbr)$/;

/** The id for a heading, given its text. */
export const headingId = text => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "heading";
export const textOf = html => html.replace(/<[^>]*>/g, "").replace(/&(lt|gt|quot|amp|nbsp);/g, (_, n) => ({ lt: "<", gt: ">", quot: '"', amp: "&", nbsp: "\u00a0" })[n]);

/**
 * `find(name)` looks up another note for a [[link]], a ref: address or a link
 * to an .md file. It returns { url, title }, or nothing if there is no such note.
 */
export function markdown(source, find = () => null) {
  const ids = new Map();
  return render(blocks(source.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")), false);

  // ---- Blocks. Each is { p } for a paragraph's content or { html }, and
  // `gap` says whether a blank line came before it.
  function render(list, tight) {
    return list.map(b => b.html ?? (tight ? b.p : `<p>${b.p}</p>`)).join("\n");
  }
  function blocks(lines) {
    const out = [];
    let gap = false, i = 0;
    const add = block => { out.push({ ...block, gap }); gap = false; };
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.trim()) { gap = true; i++; }
      else if (indent(line) >= 4) {
        const code = [];
        while (i < lines.length && (indent(lines[i]) >= 4 || !lines[i].trim())) code.push(strip(lines[i++], 4));
        const blank = !code.at(-1).trim();
        while (!code.at(-1).trim()) code.pop();
        add({ html: `<pre><code>${escape(code.join("\n"))}\n</code></pre>` });
        gap = blank;
      } else if ((m = FENCE.exec(line))) {
        const [, margin, fence, info] = m, code = [], end = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
        for (i++; i < lines.length && !end.test(lines[i]); i++) code.push(strip(lines[i], margin.length));
        i++;
        const language = info.trim().split(/\s/)[0];
        add({ html: `<pre><code${language ? ` class="language-${attribute(language)}"` : ""}>${escape(code.join("\n"))}${code.length ? "\n" : ""}</code></pre>` });
      } else if ((m = HEADING.exec(line))) {
        add(heading(m[1].length, m[2] ?? ""));
        i++;
      } else if (RULE.test(line)) { add({ html: "<hr>" }); i++; }
      else if (QUOTE.test(line)) {
        const inner = [];
        while (i < lines.length && (QUOTE.test(lines[i]) || (inner.at(-1)?.trim() && !starts(lines, i)))) inner.push(lines[i++].replace(QUOTE, ""));
        add({ html: `<blockquote>\n${render(blocks(inner), false)}\n</blockquote>` });
      } else if (ITEM.test(line)) i = list(lines, i, add);
      else if (isTable(lines, i)) i = table(lines, i, add);
      else if (htmlBlock(line, false)) {
        const end = /^ {0,3}<(script|style|pre)\b/i.exec(line), raw = [], close = end ? new RegExp(`</${end[1]}>`, "i") : /^ {0,3}<!--/.test(line) ? /-->/ : null;
        if (close) do raw.push(lines[i]); while (!close.test(lines[i++]) && i < lines.length);
        else while (i < lines.length && lines[i].trim()) raw.push(lines[i++]);
        add({ html: raw.join("\n") });
      } else {
        const text = [line.trimStart()];
        let level = 0;
        for (i++; i < lines.length; i++) {
          if ((m = /^ {0,3}(=+|-+)\s*$/.exec(lines[i]))) { level = m[1][0] === "=" ? 1 : 2; i++; break; }
          if (starts(lines, i)) break;
          text.push(lines[i].trimStart());
        }
        add(level ? heading(level, text.join("\n")) : { p: inline(text.join("\n").trimEnd()) });
      }
    }
    return out;
  }
  function heading(level, text) {
    const html = inline(text.trim()), id = headingId(textOf(html)), n = ids.get(id) ?? 0;
    ids.set(id, n + 1);
    return { html: `<h${level} id="${attribute(n ? `${id}-${n}` : id)}">${html}</h${level}>` };
  }
  function list(lines, i, add) {
    const kind = ITEM.exec(lines[i])[2], bullet = kind.at(-1), ordered = kind.length > 1, items = [];
    let loose = false, blank = false;
    for (let m; i < lines.length && (m = ITEM.exec(lines[i])) && m[2].at(-1) === bullet && m[2].length > 1 === ordered && !RULE.test(lines[i]);) {
      if (items.length && blank) loose = true;
      const space = m[3].replace(/\t/g, "    ").length, width = m[1].length + m[2].length + (space > 4 || !m[4] ? 1 : space);
      const inner = [(space > 4 ? " ".repeat(space - 1) : "") + m[4]];
      blank = false;
      for (i++; i < lines.length; i++) {
        if (!lines[i].trim()) { blank = true; inner.push(""); }
        else if (indent(lines[i]) >= width) { blank = false; inner.push(strip(lines[i], width)); }
        else if (!blank && !ITEM.test(lines[i]) && !starts(lines, i)) inner.push(lines[i].trimStart());
        else break;
      }
      while (inner.length > 1 && !inner.at(-1)) inner.pop();
      const task = /^\[([ xX])\] +(?=\S)/.exec(inner[0]);
      if (task) inner[0] = inner[0].slice(task[0].length);
      const children = blocks(inner);
      if (children.slice(1).some(c => c.gap)) loose = true;
      items.push({ children, task: task ? `<input type="checkbox" disabled${task[1] === " " ? "" : " checked"}> ` : "" });
    }
    const start = ordered && parseInt(kind) !== 1 ? ` start="${parseInt(kind)}"` : "", tag = ordered ? "ol" : "ul";
    add({ html: `<${tag}${start}>\n${items.map(({ children, task }) => `<li>${task}${render(children, !loose)}</li>`).join("\n")}\n</${tag}>` });
    // The blank line belongs between this list and what follows.
    return blank ? i - 1 : i;
  }
  function table(lines, i, add) {
    const align = cells(lines[i + 1]).map(c => /^:.*:$/.test(c) ? "center" : c.endsWith(":") ? "right" : c[0] === ":" ? "left" : "");
    const row = (line, tag) => {
      const found = cells(line);
      return `<tr>${align.map((a, n) => `<${tag}${a ? ` style="text-align: ${a}"` : ""}>${inline(found[n] ?? "")}</${tag}>`).join("")}</tr>`;
    };
    const head = row(lines[i], "th"), body = [];
    for (i += 2; i < lines.length && lines[i].trim() && !starts(lines, i, false); i++) body.push(row(lines[i], "td"));
    add({ html: `<table>\n<thead>\n${head}\n</thead>\n${body.length ? `<tbody>\n${body.join("\n")}\n</tbody>\n` : ""}</table>` });
    return i;
  }

  // ---- Text within a block. Emphasis marks stay as objects until the end.
  function inline(text, linked = false) {
    const out = [];
    let i = 0;
    for (TOKEN.lastIndex = 0; ;) {
      const m = TOKEN.exec(text), at = m ? m.index : text.length;
      if (at > i) out.push(escape(text.slice(i, at)));
      if (!m) break;
      const [all] = m, next = text[at + all.length] ?? " ", before = text[at - 1] ?? " ";
      i = at + all.length;
      let link;
      if (all[0] === "\\") out.push(all[1] === "\n" ? "<br>\n" : escape(all[1]));
      else if (all[0] === "`") {
        const end = new RegExp(`(?<!\`)${all}(?!\`)`, "g");
        end.lastIndex = i;
        const close = end.exec(text);
        if (close) {
          const code = text.slice(i, close.index).replace(/\n/g, " ");
          out.push(`<code>${escape(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code)}</code>`);
          i = close.index + all.length;
        } else out.push(all);
      } else if (/^ *\n/.test(all)) out.push(all.length > 2 ? "<br>\n" : "\n");
      else if (all[0] === "&") out.push(all);
      else if (/^<[a-z][a-z\d+.-]+:/i.test(all)) out.push(`<a href="${url(all.slice(1, -1))}">${escape(all.slice(1, -1))}</a>`);
      else if (all[0] === "<") out.push(all.startsWith("<!--") || TAGS.has(m[1]?.toLowerCase()) ? all : escape(all));
      else if (/^!?\[\[/.test(all)) out.push(wiki(all));
      else if (/^!?\[/.test(all) && (link = linkAt(text, at + all.length - 1))) {
        i = link.end;
        if (all[0] === "!") out.push(image(link.href, textOf(inline(link.label, true)), link.title));
        else {
          const href = target(link.href), title = link.title ? ` title="${attribute(link.title)}"` : "", label = inline(link.label, true);
          out.push(href == null || linked ? label : `<a href="${href}"${title}>${label}</a>`);
        }
      } else if (/^[hw]/i.test(all)) {
        let href = all.replace(/[?!.,:;*_~'"]+$/, "");
        while (href.endsWith(")") && href.split(")").length > href.split("(").length) href = href.slice(0, -1);
        if (linked || /[\p{L}\p{N}/]/u.test(before) || !/\.|\/\/\w/.test(href.slice(4))) out.push(escape(all));
        else { out.push(`<a href="${url(/^w/i.test(href) ? `https://${href}` : href)}">${escape(href)}</a>`); i = at + href.length; }
      } else if (/^[*_~]/.test(all)) {
        const left = !/\s/.test(next) && (!PUNCTUATION.test(next) || /\s/.test(before) || PUNCTUATION.test(before));
        const right = !/\s/.test(before) && (!PUNCTUATION.test(before) || /\s/.test(next) || PUNCTUATION.test(next));
        const word = all[0] === "_";
        out.push({ mark: all[0], n: all.length, size: all.length, opens: left && (!word || !right || PUNCTUATION.test(before)),
          closes: right && (!word || !left || PUNCTUATION.test(next)), start: "", end: "" });
      } else out.push(escape(all));
      TOKEN.lastIndex = i;
    }
    emphasize(out);
    return out.map(o => typeof o === "string" ? o : o.end + o.mark.repeat(o.n) + o.start).join("");
  }

  function target(href) {
    if (href.startsWith("ref:")) return note(decode(href.slice(4)))?.href;
    const found = /\.md(#|$)/.test(href) && !/^[a-z]+:|^\/\//i.test(href) && note(decode(href));
    return found ? found.href : url(href);
  }
  function note(name) {
    const [path, ...headings] = name.split("#"), last = headings.at(-1);
    // Blocks, as in #^a1b2, have no id of their own here.
    const hash = last && last[0] !== "^" ? `#${headingId(last)}` : "";
    if (!path) return hash && { href: hash, title: last };
    const found = find(path);
    return found && { href: url(found.url + hash), title: found.title };
  }
  function wiki(all) {
    const [name, ...rest] = all.replace(/^!?\[\[|\]\]$/g, "").split("|").map(s => s.replace(/\\$/, "").trim()), label = rest.join("|");
    if (all[0] === "!" && /\.\w+$/.test(name) && !/\.md$/i.test(name)) return image(name, label || name.split("/").at(-1).replace(/\.\w+$/, ""));
    const found = note(name);
    return found ? `<a href="${found.href}">${escape(label || found.title || name)}</a>` : escape(label || name);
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

const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})(.*)$/, HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/, QUOTE = /^ {0,3}> ?/, ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const TOKEN = /\\[!-/:-@[-`{-~\n]|`+| *\n|&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});|<[a-z][a-z\d+.-]+:[^\s<>]*>|<!--[^]*?-->|<\/?([a-z][a-z\d-]*)(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?>|!?\[\[[^\][\n]+\]\]|!?\[|(?:https?:\/\/|www\.)[^\s<]+|\*+|_+|~~/gi;

function indent(line) {
  let n = 0;
  for (const c of line) { if (c === " ") n++; else if (c === "\t") n += 4 - n % 4; else break; }
  return n;
}
function strip(line, columns) {
  let n = 0, i = 0;
  for (; n < columns && /[ \t]/.test(line[i] ?? ""); i++) n += line[i] === "\t" ? 4 - n % 4 : 1;
  return " ".repeat(Math.max(0, n - columns)) + line.slice(i);
}
const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
const isTable = (lines, i) => lines[i].includes("|") && /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(lines[i + 1] ?? "") &&
  lines[i + 1].includes("|") && cells(lines[i]).length === cells(lines[i + 1]).length;
// A tag that starts a block of raw HTML. Inline tags do only on their own line,
// and not in the middle of a paragraph.
function htmlBlock(line, inParagraph) {
  if (/^ {0,3}<!--/.test(line)) return true;
  const tag = /^ {0,3}<\/?([a-z][a-z\d]*)(?=[\s/>]|$)/i.exec(line)?.[1].toLowerCase();
  return TAGS.has(tag) && (!INLINE.test(tag) || (!inParagraph && /^\s*<[^<>]*>\s*$/.test(line)));
}
/** Whether a line ends the paragraph before it. */
function starts(lines, i, tables = true) {
  const line = lines[i], item = ITEM.exec(line);
  return !line.trim() || FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || htmlBlock(line, true) ||
    Boolean(item?.[4] && (item[2].length === 1 || parseInt(item[2]) === 1)) || (tables && isTable(lines, i));
}
// [label](address "title"), starting at the bracket.
const DESTINATION = /\(\s*(<[^<>\n]*>|(?:\\[^]|[^\s()\\]|\((?:\\[^]|[^\s()\\])*\))*)(?:\s+("(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'))?\s*\)/y;
function linkAt(text, open) {
  let depth = 0, i = open;
  for (; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "`") {
      const run = /^`+/.exec(text.slice(i))[0], close = text.indexOf(run, i + run.length);
      i = (close < 0 ? i : close) + run.length - 1;
    } else if (text[i] === "[") depth++;
    else if (text[i] === "]" && !--depth) break;
  }
  DESTINATION.lastIndex = i + 1;
  const m = i < text.length && DESTINATION.exec(text);
  return m && { label: text.slice(open + 1, i), href: unescape(m[1].replace(/^<|>$/g, "")), title: m[2] && unescape(m[2].slice(1, -1)), end: DESTINATION.lastIndex };
}
// Pair up emphasis marks, by the rules in the CommonMark spec.
function emphasize(out) {
  const marks = out.filter(o => typeof o !== "string");
  for (let c = 0; c < marks.length; c++) {
    const close = marks[c];
    while (close.closes && close.n) {
      let o = c - 1;
      for (; o >= 0; o--) {
        const open = marks[o];
        if (open.opens && open.n && open.mark === close.mark &&
          (!(open.closes || close.opens) || (open.size + close.size) % 3 || !(open.size % 3 || close.size % 3))) break;
      }
      if (o < 0) break;
      const open = marks[o], n = open.n > 1 && close.n > 1 ? 2 : 1, tag = close.mark === "~" ? "del" : n === 2 ? "strong" : "em";
      open.start = `<${tag}>${open.start}`;
      close.end += `</${tag}>`;
      open.n -= n;
      close.n -= n;
      for (let k = o + 1; k < c; k++) marks[k].opens = marks[k].closes = false;
    }
  }
}
