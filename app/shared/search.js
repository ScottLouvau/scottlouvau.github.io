// Rank notes by scanning their text, in the same order as the index does.
import { maxTitleWords, meetsCutoff, prepareQuery, scanHits, scorePassage } from "./raw-search.js";

// Round to 32 bits, as raw-search.js does.
const f = Math.fround;

// Words in a title count for a little more than in the text.
const titleWeight = f(1.1);
const titleScore = title => f(f(titleWeight * title.score) + title.coverage);

/** The separate passages that score best. Newest and earliest win ties. */
function best(rows, capacity) {
  rows.sort((a, b) => b.score - a.score || a.first - b.first);

  // Take each that does not overlap a better one.
  const out = [];
  for (const row of rows) {
    if (out.length === capacity) break;
    if (!out.some(o => row.first <= o.last && o.first <= row.last)) out.push(row);
  }
  return out;
}

// For a note whose title has no matches.
const none = { score: 0, coverage: 0, matched: 0 };

/** Every way to match the title, from the best, each with different words. */
function titles(hits, plan) {
  const found = [];
  const seen = new Set();

  for (let i = 0; i < hits.length; i++) {
    scorePassage(hits, i, 0, {
      limit: maxTitleWords,
      visit({ chosen, raw, coverage }) {
        const covered = plan.terms.map(() => 0);
        for (const { slot, weight } of chosen) covered[slot] = weight;
        found.push({ score: raw, coverage, covered, matched: chosen.length });
      },
    });
  }

  // Of those that leave the same words to the text, keep the best.
  found.sort((a, b) => titleScore(b) - titleScore(a));
  return found.filter(({ covered }) => !seen.has(`${covered}`) && seen.add(`${covered}`));
}

/** The best passages for each start in a text, given the matches in its title. */
function passagesOf(hits, plan, options, capacity) {
  // For each match, the best passage from there, over every way to match the title.
  const rows = hits.map((hit, start) => {
    let score = -Infinity;
    let last;
    for (const title of options) {
      const base = titleScore(title);
      scorePassage(hits, start, plan.terms.length, {
        covered: title.covered,
        matched: title.matched,
        visit({ raw, overlap, coverage, chosen }) {
          const combined = f(f(base + f(raw - overlap)) + coverage);
          if (combined > score) {
            score = combined;
            last = hits[chosen.at(-1).hit];
          }
        },
      });
    }
    return { score, first: hit.pos, last: last.pos, start: hit.start, end: last.end };
  });

  return best(rows, capacity);
}

/** Every match in a text, in order. */
const scan = (text, plan) => {
  const hits = [];
  scanHits([text], plan, hit => hits.push(hit));
  return hits;
};

/** The best passages of one searchable text, from the best, with offsets. */
export const passages = (text, plan, capacity) =>
  passagesOf(scan(text, plan), plan, [none], capacity);

/**
 * Rank notes, given as { title, text } in searchable form and newest first. Each
 * result has up to `capacity` passages, or none if only the title matches.
 */
export function search(notes, query, stats, capacity = 3) {
  const started = performance.now();
  let plan = prepareQuery(query, stats);

  // Which query words occur as they are, and the rare words that start with one.
  const found = { exact: plan.terms.map(() => false), rare: plan.terms.map(() => new Set()) };

  const seen = new Set();
  const matched = [];

  // Collect the matches in every note.
  if (plan.terms.length) {
    for (const note of notes) {
      const title = scan(note.title, plan);
      const body = scan(note.text, plan);
      if (!title.length && !body.length) continue;
      matched.push({ note, title, body });
      for (const hits of [title, body]) {
        for (const { entry, matches } of hits) {
          if (seen.has(entry)) continue;
          seen.add(entry);
          for (const { slot, prefix } of matches) {
            if (!prefix) found.exact[slot] = true;
            else if (!stats.groups.has(entry)) found.rare[slot].add(entry);
          }
        }
      }
    }
  }

  // Which words occur anywhere decides the weights, so weigh the hits again.
  plan = prepareQuery(query, stats, undefined, found);
  const weighed = new Map([...seen].map(entry => [entry, plan.matchesFor(entry)]));

  // Score the notes. One that matches only by title has no passages.
  const hits = matched
    .map(({ note, title, body }) => {
      for (const list of [title, body]) {
        for (const hit of list) hit.matches = weighed.get(hit.entry);
      }
      const options = title.length ? titles(title, plan) : [none];
      const passages = passagesOf(body, plan, options, capacity);
      const score = passages[0]?.score ?? titleScore(options[0]);
      return { note, passages, score, strong: meetsCutoff(score, plan) };
    })
    .sort((a, b) => b.score - a.score);

  return { plan, hits, strong: hits.filter(h => h.strong).length, ms: performance.now() - started };
}
