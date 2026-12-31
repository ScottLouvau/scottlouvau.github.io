// Copied from subtitle-service/web/raw-search.js in the subtitle-search repo.
"use strict";

const minPrefixBytes = 4;
const maxSpanWords = 16;
const words = /[A-Za-z0-9\u0080-\u{10FFFF}]+/gu;
const fold = text => text.replace(/[A-Z]/g, ch => ch.toLowerCase());

// Mirror the body scorer in core/search-index/src/ranking.rs. The player and
// editor have one transcript, so estimate rarity from its own vocabulary.
const prefixWeightFactor = 0.5;
const coverageWeight = 4;
const orderWeight = 2;
const proximity = [2, 1.5, 1.5, 1];

// Mirror Rust: reward up to three adjacent pairs shared with the query.
const adjacencyBonus = pairs => Math.max(0, Math.min(2, pairs - 1));

function scorePassage(hits, start, queryLength) {
  const chosen = [];
  const used = new Set();
  let span;
  let sum = 0, bonus = 0, coverage = 0;
  for (let i = start; i < hits.length; i++) {
    const {pos, matches} = hits[i];
    if (pos - hits[start].pos >= maxSpanWords) break;
    const match = matches.find(m => !used.has(m.slot));
    if (!match) continue;
    used.add(match.slot);
    sum += match.weight;
    coverage += match.coverage;
    chosen.push({pos, hit: i, ...match});

    // Keep the strongest span bonus even when a distant term adds coverage.
    let weight = match.weight;
    let ordered = true;
    let pairs = 0;
    for (let j = chosen.length - 2; j >= 0; j--) {
      weight += chosen[j].weight;
      ordered &&= chosen[j].slot < chosen[j + 1].slot;
      if (chosen[j].slot + 1 === chosen[j + 1].slot && chosen[j].pos + 1 === chosen[j + 1].pos) pairs++;
      const gaps = pos - chosen[j].pos + 1 - (chosen.length - j);
      const base = proximity[Math.min(gaps, proximity.length - 1)];
      const multiplier = ordered ? base * orderWeight + adjacencyBonus(pairs) : base;
      if (weight * (multiplier - 1) > bonus) {
        bonus = weight * (multiplier - 1);
        span = {weight, base, ordered, extra: ordered ? adjacencyBonus(pairs) : 0};
      }
    }
  }
  if (span && chosen.length < queryLength) {
    span.fraction = chosen.length / queryLength;
    bonus *= span.fraction;
  }
  const end = chosen.at(-1).pos;
  return {score: sum + bonus + coverage, end, chosen, sum, coverage, bonus, span};
}

// Match Categories::build in core/search-index/src/dictionary.rs.
// Only the three non-rare groups survive preparation.
function frequencyGroups(lines) {
  const counts = new Map();
  let total = 0, peak = 1;
  for (const text of lines) {
    for (const raw of text.match(words) ?? []) {
      const word = /[A-Z]/.test(raw) ? fold(raw) : raw;
      const n = (counts.get(word) ?? 0) + 1;
      counts.set(word, n);
      peak = Math.max(peak, n);
      total++;
    }
  }
  let limits = [40000, 1000, 100].map(n => Math.ceil(total / n));
  // Mirror the fixed ranking scale in search-index/src/dictionary.rs.
  // Mirror dictionary.rs. Prefix matches add counts before scoring.
  const referencePeak = 2 ** 28;
  let estimates = [13, 8.5, 4.2, 1.7].map(score => Math.round(referencePeak * 2 ** (1 - score)));
  if (total < 80000) {
    const values = [...new Set(counts.values())].sort((a, b) => a - b);
    if (values.length <= 4) {
      limits = values.slice(1);
      estimates = values.length ? values : [1];
    } else {
      estimates = [0, 1/3, 2/3, 1].map(x => Math.round(2 * (peak / 2) ** x));
      limits = estimates.slice(1).map((n, i) => Math.ceil(Math.sqrt(n * estimates[i])));
    }
  }
  const groups = new Map();
  for (const [word, count] of counts) {
    let group = 0;
    while (group < limits.length && count >= limits[group]) group++;
    if (group) groups.set(word, group);
  }
  return {groups, estimates, peak: total < 80000 ? peak : referencePeak, total, sorted: [...groups.keys()].sort()};
}

function completions(sorted, term) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= term) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < sorted.length && sorted[end].startsWith(term)) end++;
  return sorted.slice(lo, end);
}

// Same boundaries as words, including non-ASCII characters but excluding "_".
function wordCode(code) {
  return code >= 128 || (code >= 48 && code <= 57) || ((code | 32) >= 97 && (code | 32) <= 122);
}

function queryRegex(terms) {
  // Terms come from words, so none contain regex metacharacters. Longest
  // first lets an exact short term coexist with a longer prefix.
  const alternatives = [...new Set(terms)].sort((a, b) => b.length - a.length);
  const pattern = alternatives.join("|");
  return pattern.length > 8192 ? new RegExp(words) : /[^\x00-\x7f]/.test(pattern)
    ? new RegExp(pattern.replace(/[a-z]/g, c => '[' + c + c.toUpperCase() + ']'), "g")
    : new RegExp(pattern, "gi");
}

function scanHits(lines, plan, visit) {
  const {search, livePrefix, matchesFor} = plan;
  let pos = 0, limit = 0;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index];
    let cursor = 0;
    let match;
    while ((match = search.exec(text))) {
      if (wordCode(text.charCodeAt(match.index - 1))) continue;
      let end = search.lastIndex;
      if (wordCode(text.charCodeAt(end))) {
        // A short ASCII term must end here unless it is the live prefix.
        if (match[0].length < minPrefixBytes && !livePrefix && /^[a-z0-9]+$/i.test(match[0])) continue;
        while (wordCode(text.charCodeAt(end))) end++;
      }
      search.lastIndex = end;
      const raw = text.slice(match.index, end);
      const entry = /[A-Z]/.test(raw) ? fold(raw) : raw;
      const matches = matchesFor(entry);
      if (!matches.length) continue;
      pos = countGap(text, cursor, match.index, pos, limit);
      visit({pos, index, raw, entry, matches, start: match.index, end});
      limit = pos + maxSpanWords;
      pos++;
      cursor = end;
    }
    pos = countGap(text, cursor, text.length, pos, limit);
  }
}

// Once two hits are a full window apart, their exact distance is irrelevant.
function countGap(text, start, end, pos, limit) {
  let inside = false;
  for (let i = start; i < end && pos < limit; i++) {
    const word = wordCode(text.charCodeAt(i));
    if (word && !inside) pos++;
    inside = word;
  }
  return pos;
}

function prepareQuery(query, stats, livePrefix) {
  const terms = (query.match(words) ?? []).map(fold);
  const peak = Math.max(1, stats.peak);
  const rarity = count => 1 + Math.max(0, Math.log2(peak / count));
  const fallback = stats.estimates[0];
  const frequency = word => stats.estimates[stats.groups.get(word) ?? 0];
  const rank = raw => rarity(frequency(fold(raw)));
  const maximum = rarity(Math.max(1, stats.minimum ?? fallback));
  const encoder = new TextEncoder();
  const frequencies = terms.map(frequency);
  const weights = frequencies.map(rarity);
  // In mixed queries, scale coverage and phrase weight from 1/4 at peak
  // frequency to full credit at 1/8 of peak, as in Rust.
  const mixed = frequencies.some(count => count && count < peak / 8);
  const scales = frequencies.map(count => mixed && count ? Math.min(1, rarity(count) / 4) : 1);
  const coverage = scales.reduce((sum, scale) => sum + coverageWeight * scale, 0);
  const exact = new Map(), prefixes = [];
  for (const [slot, term] of terms.entries()) {
    const scale = scales[slot];
    if (!exact.has(term)) exact.set(term, []);
    exact.get(term).push({slot, weight: weights[slot] * scale, coverage: coverageWeight * scale});
    if (term !== livePrefix && encoder.encode(term).length < minPrefixBytes) continue;
    const count = completions(stats.sorted, term).reduce((n, word) => n + frequency(word), 0);
    prefixes.push({term, slot, weight: prefixWeightFactor * rarity(count || fallback) * scale,
      coverage: coverageWeight * scale, prefix: true});
  }
  // Cache only query terms. A prefix may have arbitrarily many rare completions.
  function findMatches(word) {
    const matches = [...(exact.get(word) ?? [])];
    for (const prefix of prefixes) {
      if (word !== prefix.term && word.startsWith(prefix.term)) matches.push(prefix);
    }
    return matches.sort((a, b) => b.weight - a.weight);
  }
  const known = new Map(terms.map(term => [term, findMatches(term)]));
  const matchesFor = word => known.get(word) ?? findMatches(word);
  const common = terms.length > 1 && frequencies.every(n => n >= peak / 8);
  const sum = weights.reduce((a, b, i) => a + b * scales[i], 0);
  const phraseMultiplier = terms.length === 1 ? 1 : orderWeight * proximity[0] + adjacencyBonus(terms.length - 1);
  // A single term has no proximity bonus. Accept even its weakest prefix.
  const cutoff = terms.length === 1 ? coverageWeight + prefixWeightFactor
    : coverage + sum * (common ? phraseMultiplier : 1);
  const perfectScore = coverage + sum * phraseMultiplier;
  return {terms, livePrefix, search: queryRegex(terms), matchesFor, rank, maximum,
    weights, scales, sum, coverage, phraseMultiplier, cutoff, perfectScore};
}

function scoreStart(hits, start, plan) {
  const {terms, perfectScore} = plan;
  const last = start + terms.length - 1;
  if (hits[last]?.pos === hits[start].pos + terms.length - 1 &&
      terms.every((term, i) => hits[start + i].entry === term)) {
    return {last, score: perfectScore, perfect: true};
  }
  const {score, chosen} = scorePassage(hits, start, terms.length);
  return {last: chosen.at(-1).hit, score, perfect: false};
}

// The service concatenates this classic script with ranking.js.
if (typeof module !== "undefined") {
  module.exports = {frequencyGroups, prepareQuery, scanHits, scoreStart, maxSpanWords, completions, fold};
}
