// Rank posts by scanning their Markdown. Scoring is shared with the Obsidian
// plugin in subtitle-search and follows its worker, raw-worker.js.
import raw from "../vendor/raw-search.cjs";
const { prepareQuery, scanHits, scoreStart, maxSpanWords } = raw;
export const RESULTS = 30, PASSAGES = 3;

// Collects hits in text order, keeping the strongest disjoint passages.
export class Passages {
  constructor(plan, capacity) {
    this.plan = plan;
    this.capacity = capacity;
    this.width = Math.max(maxSpanWords, plan.terms.length);
    this.pending = [];
    this.best = [];
  }
  add(hit) {
    while (this.pending.length && hit.pos - this.pending[0].pos >= this.width) this.score();
    this.pending.push(hit);
  }
  score() {
    const { pending, best, capacity } = this;
    const { last, score } = scoreStart(pending, 0, this.plan);
    const start = pending[0].start, end = pending[last].end;
    pending.shift();
    if (best.length === capacity && score <= best.at(-1).score) return;
    if (best.some(b => start < b.end && b.start < end && b.score >= score)) return;
    this.best = [...best.filter(b => start >= b.end || b.start >= end), { start, end, score }]
      .sort((a, b) => b.score - a.score).slice(0, capacity);
  }
  finish() {
    while (this.pending.length) this.score();
    return this.best;
  }
}
export function passages(text, plan, capacity = PASSAGES) {
  const found = new Passages(plan, capacity);
  scanHits([text], plan, hit => found.add(hit));
  return found.finish();
}

export const regex = {
  name: "regex",
  // Best title and body passages by post, in the order given.
  *scan(posts, plan) {
    for (const p of posts) yield [passages(p.title, plan, 1), passages(p.body, plan)];
  },
};

// Posts are newest first, which also settles ties.
export function search(posts, query, stats, engine = regex) {
  const started = performance.now(), plan = prepareQuery(query, stats), hits = [];
  if (plan.terms.length) {
    let i = 0;
    for (const [title, body] of engine.scan(posts, plan)) {
      const post = posts[i++];
      if (!title.length && !body.length) continue;
      hits.push({ post, body, score: (title[0]?.score ?? 0) * 1.1 + (body[0]?.score ?? 0) });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return { plan, hits: hits.slice(0, RESULTS), total: hits.length,
    strong: hits.filter(h => h.score >= plan.cutoff).length, ms: performance.now() - started };
}
