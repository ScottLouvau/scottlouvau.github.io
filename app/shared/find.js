// Find words in what is on the page, and mark them without changing it.
import { frequencyGroups, prepareQuery, scanHits } from "./raw-search.js";
import { passages } from "./search.js";
import { searchable, words } from "./words.js";

// Elements with lines of their own.
const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,div,dt,dd,figcaption";

// Text with a newline between blocks, so words cannot join across them.
export function flatten(root) {
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  let block;
  for (let node; (node = walker.nextNode());) {
    const parent = node.parentElement;

    // Leave out what is not part of the text.
    if (parent?.closest("style,script,nav,.meta")) continue;

    // Separate blocks.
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
  // Join matches with nothing, a space or a hyphen between them.
  const spans = [];
  scanHits([searchable(text)], plan, ({ start, end }) => {
    const last = spans.at(-1);
    if (last && /^[ -]?$/.test(text.slice(last.end, start))) last.end = end;
    else spans.push({ start, end });
  });

  // The text node at an offset. Offsets only go up, so go on from the last one.
  let n = 0;
  const place = at => {
    while (nodes[n + 1]?.start < at) n++;
    return [nodes[n].node, Math.min(at - nodes[n].start, nodes[n].node.data.length)];
  };

  return spans.map(({ start, end }) => {
    const range = new Range();

    // The start could also be the end of the node before, so look one further.
    range.setStart(...place(start + 1).with(1, start - nodes[n].start));
    range.setEnd(...place(end));
    return { start, range };
  });
}

/** Highlight some ranges, or none. Style sheets use the name. */
export function mark(name, ranges) {
  if (ranges.length) globalThis.CSS?.highlights?.set(name, new Highlight(...ranges));
  else globalThis.CSS?.highlights?.delete(name);
}

// The words of a text, with their places.
const list = text => [...text.matchAll(words)];

/**
 * Where a passage of the source is in the text of the page. Formatting and
 * hidden addresses make them differ, so look for the longest run of the same
 * words. Of equal runs take the one nearest the same part of the note.
 */
export function locate(text, source, start) {
  // The first words of the passage, without the addresses of links.
  const wanted = list(source.slice(start, start + 400).replace(/\]\([^)\n]*\)/g, " "))
    .slice(0, 16)
    .map(m => m[0]);

  const page = list(text);
  const expected = (page.length * start) / source.length;
  let best = { run: 0 };

  // From each word of the page, count how many in a row are the same.
  page.forEach((word, i) => {
    let run = 0;
    while (run < wanted.length && page[i + run]?.[0] === wanted[run]) run++;
    const distance = Math.abs(i - expected);
    if (run && (run > best.run || (run === best.run && distance < best.distance))) {
      best = { run, distance, at: word.index };
    }
  });

  return best.at;
}

// The matches on this page, and which one is current. -1 is before the first.
let found = [];
let current = 0;

/**
 * Mark the words on this page. Returns how many there are. `go` says where to
 * go: "best" is the best match, "top" stays at the top, and { source, start }
 * puts that passage at the top of the window. Without a plan from `prepare`,
 * weigh words by how often they are on this page.
 */
export function find(query, prepare, go) {
  const flat = flatten(document.querySelector("main article"));

  const plan = prepare(query) ?? prepareQuery(query, frequencyGroups([[searchable(flat.text)]]));
  found = plan.terms.length ? matches(flat, plan) : [];
  mark(
    "match",
    found.map(f => f.range),
  );

  // The first match from an offset on.
  const next = at =>
    Math.max(
      0,
      found.findIndex(f => f.start >= at),
    );

  // Choose the current match.
  if (go === "top") {
    current = -1;
  } else if (go === "best") {
    const best = found.length && passages(searchable(flat.text), plan, 1)[0];
    current = best ? next(best.start) : 0;
  } else {
    current = next(locate(flat.text, go.source, go.start) ?? 0);
  }

  return show(go === "best" ? "middle" : go === "top" ? null : "top");
}

/** Go `by` matches forward, or back if it is negative. Wraps around at the ends. */
export function step(by) {
  if (found.length) {
    current =
      current < 0 && by < 0 ? found.length - 1 : (current + by + found.length) % found.length;
  }
  return show("middle");
}

/** Scroll to the current match again, after the page has moved. */
export function show(place) {
  const range = found[current]?.range;
  mark("current", range ? [range] : []);
  if (range && place) {
    // Open closed sections around the match, so that it can be seen.
    for (
      let box = range.startContainer.parentElement;
      (box = box?.closest("details:not([open])"));
    ) {
      box.open = true;
    }

    // Below the header, or in the middle of the window.
    const top = scrollY + range.getBoundingClientRect().top;
    scrollTo(
      0,
      place === "top"
        ? top - document.querySelector("header").offsetHeight - 16
        : top - innerHeight / 2,
    );
  }

  // What to say beside the search box.
  if (!found.length) return "No matches";
  return current < 0
    ? `${found.length} match${found.length === 1 ? "" : "es"}`
    : `${current + 1} of ${found.length}`;
}
