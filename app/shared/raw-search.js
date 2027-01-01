// Find and score words by scanning text, with no index. This mirrors
// dictionary.rs and ranking.rs in core/search-index. Every text here has been
// through searchable() in words.js.
import { fold, terms as split } from "./words.js";

// Limits and weights, as in ranking.rs.
export const minPrefixBytes = 4;
export const maxSpanWords = 16;
export const maxTitleWords = 32;
export const prefixWeight = 0.5;
export const coverageWeight = 4;
export const orderWeight = 2;
export const proximity = [2, 1.5, 1.5, 1];

const commonLimit = 4; // Rarity at one eighth of the peak frequency.
const smallCollection = 80000;

// The index ranks with 32-bit numbers. Round alike, so that ties agree.
const f = Math.fround;

// ---- How often words occur.

/**
 * Group words by how common they are, leaving out the rarest. `documents`
 * yields a list of texts for each document.
 */
export function frequencyGroups(documents) {
  // For each word, its count and the last document that had it.
  const counts = new Map();
  let total = 0;
  let peak = 1;
  let id = 0;

  const count = word => {
    const entry = counts.get(word);
    // An index also has a marker for each word and document, so count those.
    if (!entry) {
      counts.set(word, { n: 2, last: id });
    } else {
      entry.n += entry.last === id ? 1 : 2;
      entry.last = id;
    }
  };

  // Count the words. Long numbers count as groups of four digits.
  for (const texts of documents) {
    id++;
    for (const text of texts) {
      for (const raw of text.match(/[A-Za-z0-9\x80-\uffff]+/g) ?? []) {
        if (raw.length > 4 && isNumber(raw)) {
          for (const group of raw.match(/.{1,4}/gu)) count(group);
        } else {
          count(/[A-Z]/.test(raw) ? fold(raw) : raw);
        }
      }
    }
  }

  for (const { n } of counts.values()) {
    total += n;
    peak = Math.max(peak, n);
  }

  const small = total < smallCollection;
  const referencePeak = 2 ** 28;

  // In a large collection, these shares of the total separate the groups.
  let limits = [40000, 1000, 100].map(n => Math.ceil(total / n));
  // Estimates stand in for the counts of each group.
  let estimates = [13, 8.5, 4.2, 1.7].map(score => Math.round(referencePeak * 2 ** (1 - score)));

  // A small one divides its own range of counts, or has a group for each count if
  // there are only a few.
  if (small) {
    const values = [...new Set([...counts.values()].map(c => c.n))].sort((a, b) => a - b);
    if (values.length <= 4) {
      limits = values.slice(1);
      estimates = values.length ? values : [1];
    } else {
      estimates = [0, 1 / 3, 2 / 3, 1].map(x => Math.round(2 * (peak / 2) ** x));
      limits = estimates.slice(1).map((n, i) => Math.ceil(Math.sqrt(n * estimates[i])));
    }
  }

  // Words without a group are in the rarest one, so leave those out.
  const groups = new Map();
  for (const [word, { n }] of counts) {
    let group = 0;
    while (group < limits.length && n >= limits[group]) group++;
    if (group) groups.set(word, group);
  }

  return {
    groups,
    estimates,
    peak: small ? peak : referencePeak,
    small,
    total,
    sorted: [...groups.keys()].sort(),
  };
}

/** Words that start with `term` and are longer. */
export function completions(sorted, term) {
  // Find the first word after `term`.
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= term) lo = mid + 1;
    else hi = mid;
  }

  // Those that start with it come next.
  let end = lo;
  while (end < sorted.length && sorted[end].startsWith(term)) end++;
  return sorted.slice(lo, end);
}

// ---- Queries.
const encoder = new TextEncoder();

/**
 * What a query looks for, and what each word is worth. Without `found`, assume
 * that every word occurs. With it, as `search` in search.js makes it, weigh words
 * as the index does, where missing ones count for nothing.
 */
export function prepareQuery(query, stats, livePrefix, found) {
  const terms = split(query);
  const { estimates, groups } = stats;
  const peak = Math.max(1, stats.peak);

  // A word is worth one point less each time its count doubles.
  const rarity = count => f(1 + Math.max(0, f(Math.log2(f(f(peak) / f(count))))));

  const frequency = word => estimates[groups.get(word) ?? 0];

  // Longer words, and the one being typed, also match words that start with them.
  const prefixed = terms.map(
    term => term === livePrefix || encoder.encode(term).length >= minPrefixBytes,
  );

  // What each query word is worth, as a whole word and as the start of another.
  const weights = terms.map((term, slot) => {
    const common = prefixed[slot] ? completions(stats.sorted, term) : [];
    const rare = found?.rare[slot].size ?? 0;
    // In a large collection any number of rare completions counts as one.
    const sum =
      common.reduce((n, word) => n + frequency(word), 0) + (stats.small ? rare * estimates[0] : 0);
    return [
      !found || found.exact[slot] ? rarity(frequency(term)) : 0,
      prefixed[slot] && (!found || common.length || rare)
        ? f(prefixWeight * rarity(Math.max(sum, estimates[0])))
        : 0,
    ];
  });

  // Next to a rarer word, a common one gives less for its weight and presence.
  const worth = ([exact, prefix]) => exact || f(prefix / prefixWeight);
  const mixed = weights.some(w => worth(w) > commonLimit);
  const scales = weights.map(w =>
    mixed && worth(w) > 0 && worth(w) < commonLimit ? f(worth(w) / commonLimit) : 1,
  );
  const coverages = scales.map(s => f(coverageWeight * s));

  weights.forEach((pair, slot) =>
    pair.forEach((w, kind) => {
      pair[kind] = f(w * scales[slot]);
    }),
  );

  // For a word of the text, find the query words it matches.
  const exact = new Map();
  const prefixes = [];
  terms.forEach((term, slot) => {
    if (!exact.has(term)) exact.set(term, []);
    exact.get(term).push({ slot, weight: weights[slot][0], coverage: coverages[slot] });
    if (prefixed[slot]) {
      prefixes.push({
        term,
        slot,
        weight: weights[slot][1],
        coverage: coverages[slot],
        prefix: true,
      });
    }
  });

  function findMatches(word) {
    const matches = [...(exact.get(word) ?? [])];
    for (const prefix of prefixes) {
      if (word !== prefix.term && word.startsWith(prefix.term)) matches.push(prefix);
    }
    return matches.sort((a, b) => b.weight - a.weight || a.slot - b.slot);
  }

  // Remember only the query's own words, as a prefix can have many completions.
  const known = new Map(terms.map(term => [term, findMatches(term)]));

  // The most that a passage can score, and how much a strong one needs.
  const unseen = rarity(stats.small ? 1 : estimates[0]);
  const add = (a, b) => f(a + b);
  const sum = weights.map(([e, p]) => e || p || unseen).reduce(add, 0);
  const coverage = coverages.reduce(add, 0);
  const phraseMultiplier =
    terms.length === 1 ? 1 : orderWeight * proximity[0] + adjacencyBonus(terms.length - 1);
  const common = terms.length > 1 && weights.every(([e]) => e > 0 && e <= commonLimit);

  return {
    terms,
    livePrefix,
    search: queryRegex(terms),
    matchesFor: word => known.get(word) ?? findMatches(word),
    weights,
    scales,
    sum,
    coverage,
    phraseMultiplier,
    rank: word => rarity(frequency(fold(word))),
    maximum: rarity(Math.max(1, stats.minimum ?? estimates[0])),
    // A single term has no proximity bonus. Accept even its weakest prefix.
    cutoff:
      terms.length === 1
        ? coverageWeight + prefixWeight
        : coverage + sum * (common ? phraseMultiplier : 1),
    perfectScore: coverage + sum * phraseMultiplier,
  };
}

/** Include ties even if the same terms were added in a different order. */
export const meetsCutoff = (score, plan) => score >= plan.cutoff * (1 - 8 * 2 ** -23);

/** A pattern for everywhere that a query word could be. scanHits checks each place. */
function queryRegex(terms) {
  if (!terms.length) return /(?!)/g;
  // Longest first, so that a short word can be the start of a longer one.
  const pattern = [...new Set(terms)].sort((a, b) => b.length - a.length).join("|");

  // A very long query looks at every word. The i flag would fold letters past
  // ASCII, which the index does not, so spell out both cases if there are any.
  return pattern.length > 8192
    ? /[A-Za-z0-9\x80-\uffff]+/g
    : /[^\0-\x7f]/.test(pattern)
      ? new RegExp(
          pattern.replace(/[a-z]/g, c => "[" + c + c.toUpperCase() + "]"),
          "g",
        )
      : new RegExp(pattern, "gi");
}

// ---- Scanning.

// Whether a character is part of a word, in text from searchable().
const wordCode = code =>
  code >= 128 || (code >= 48 && code <= 57) || ((code | 32) >= 97 && (code | 32) <= 122);

// Any decimal digit, not only 0 to 9.
const digitCode = code =>
  code < 128 ? code >= 48 && code <= 57 : /\p{Nd}/u.test(String.fromCharCode(code));

function isNumber(text, start = 0, end = text.length) {
  for (let i = start; i < end; i++) if (!digitCode(text.charCodeAt(i))) return false;
  return true;
}

/** Visit each match with its offsets and its place among the words, in order. */
export function scanHits(lines, { search, livePrefix, matchesFor }, visit) {
  // `pos` is the number of words so far. Past `limit` it no longer matters.
  let pos = 0;
  let limit = 0;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index];
    let cursor = 0;
    let match;
    search.lastIndex = 0;
    while ((match = search.exec(text))) {
      const start = match.index;
      const digit = digitCode(text.charCodeAt(start));

      // The match is not at the start of a word.
      if (wordCode(text.charCodeAt(start - 1))) {
        search.lastIndex = start + 1;
        if (!digit) continue;
        // Only a group of a number starts inside a run.
        let run = start;
        while (wordCode(text.charCodeAt(run - 1))) run--;
        if ((start - run) % 4 || !isNumber(text, run, start)) continue;
      }

      // Take in the rest of the word.
      let end = start + match[0].length;
      if (wordCode(text.charCodeAt(end))) {
        // A short word has to end here, unless it is still being typed.
        if (
          !digit &&
          match[0].length < minPrefixBytes &&
          !livePrefix &&
          /^[a-z0-9]+$/i.test(match[0])
        ) {
          search.lastIndex = end;
          continue;
        }
        while (wordCode(text.charCodeAt(end))) end++;
      }

      // A number splits into groups of four digits.
      if (digit && isNumber(text, start, end)) end = Math.min(end, start + 4);
      // With letters after the digits, the run is one word.
      else if (digit && wordCode(text.charCodeAt(start - 1))) continue;

      search.lastIndex = end;
      const raw = text.slice(start, end);
      const entry = /[A-Z]/.test(raw) ? fold(raw) : raw;
      const matches = matchesFor(entry);
      if (!matches.length) continue;

      // Count the words that were passed on the way here.
      pos = countGap(text, cursor, start, pos, limit);
      visit({ pos, index, raw, entry, matches, start, end });
      limit = pos + maxTitleWords;
      pos++;
      cursor = end;
    }

    pos = countGap(text, cursor, text.length, pos, limit);
  }
}

// Count words up to the next match. Past a full window the distance is irrelevant.
function countGap(text, start, end, pos, limit) {
  for (let i = start; i < end && pos < limit;) {
    if (!wordCode(text.charCodeAt(i))) {
      i++;
      continue;
    }
    const from = i;
    while (i < end && wordCode(text.charCodeAt(i))) i++;

    // A long number counts as several words.
    pos += i - from > 4 && isNumber(text, from, i) ? Math.ceil((i - from) / 4) : 1;
  }
  return pos;
}

// ---- Scoring.
// Reward up to three adjacent pairs shared with the query.
export const adjacencyBonus = pairs => Math.max(0, Math.min(2, pairs - 1));

/**
 * Score the passage from hits[start]. `covered` has the weight that the title
 * already gave each word, and `matched` is how many words that is. `visit` sees
 * the passage after each word. Returns it with the last one.
 */
export function scorePassage(
  hits,
  start,
  queryLength,
  { covered, matched = 0, limit = maxSpanWords, visit } = {},
) {
  const chosen = [];
  const first = hits[start].pos;
  let sum = 0;
  let overlap = 0;
  let coverage = 0;
  let points = 0;
  let span, result;

  // Add hits in order, while they are close enough to the first.
  for (let i = start; i < hits.length && hits[i].pos - first < limit; i++) {
    const { pos, matches } = hits[i];
    let match;
    let shared = Infinity;
    // Of equal weights, prefer a word that the title does not have.
    for (const m of matches) {
      if (match && match.weight > m.weight) break;
      if (chosen.some(c => c.slot === m.slot)) continue;
      const both = covered ? Math.min(covered[m.slot], m.weight) : 0;
      if (both < shared) {
        match = m;
        shared = both;
      }
      if (!both) break;
    }
    if (!match) continue;

    // Only words that the title lacks add to the coverage.
    chosen.push({ pos, hit: i, ...match });
    sum = f(sum + match.weight);
    overlap = f(overlap + shared);
    if (!shared) {
      matched++;
      coverage = f(coverage + match.coverage);
    }

    // Keep the strongest span even when a distant word adds to the sum.
    let weight = match.weight;
    let ordered = true;
    let pairs = 0;
    for (let j = chosen.length - 2; j >= 0; j--) {
      weight = f(weight + chosen[j].weight);
      ordered &&= chosen[j].slot < chosen[j + 1].slot;
      if (chosen[j].slot + 1 === chosen[j + 1].slot && chosen[j].pos + 1 === chosen[j + 1].pos) {
        pairs++;
      }

      // The number of other words in between.
      const gaps = pos - chosen[j].pos + 1 - (chosen.length - j);
      const base = proximity[Math.min(gaps, 3)];
      const multiplier = ordered ? base * orderWeight + adjacencyBonus(pairs) : base;
      if (f(weight * (multiplier - 1)) > points) {
        points = f(weight * (multiplier - 1));
        span = { weight, base, ordered, extra: ordered ? adjacencyBonus(pairs) : 0 };
      }
    }

    // A close pair should not outweigh having all the words.
    const fraction = span && matched < queryLength ? f(matched / queryLength) : undefined;
    const bonus = fraction === undefined ? points : f(points * fraction);

    result = {
      chosen,
      sum,
      overlap,
      coverage,
      bonus,
      span: span && { ...span, fraction },
      raw: f(sum + bonus),
      end: pos,
    };
    result.score = f(result.raw + coverage);
    visit?.(result);
  }
  return result;
}

/** As above, but with a shortcut for a whole phrase of any length. */
export function scoreStart(hits, start, plan) {
  const { terms, perfectScore } = plan;
  const last = start + terms.length - 1;

  // The words of the query in a row need no search for the best span.
  if (
    hits[last]?.pos === hits[start].pos + terms.length - 1 &&
    terms.every((term, i) => hits[start + i].entry === term)
  ) {
    return { last, score: perfectScore, perfect: true };
  }

  const { score, chosen } = scorePassage(hits, start, terms.length);
  return { last: chosen.at(-1).hit, score, perfect: false };
}
