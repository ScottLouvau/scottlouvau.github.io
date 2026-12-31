// Run scan.wasm over every post in one pass, then score as search.js does.
import raw from "../vendor/raw-search.cjs";
import { Passages, PASSAGES, regex } from "./search.js";

const encoder = new TextEncoder(), decoder = new TextDecoder("utf-8", { ignoreBOM: true });
const wordByte = b => b >= 128 || (b >= 48 && b <= 57) || ((b | 32) >= 97 && (b | 32) <= 122);
const MAX_TERMS = 8, PADDING = 32;

/** Posts must stay the same for as long as the engine is used. */
export function create(module, posts) {
  const { memory, clear, term, scan, __heap_base: base } = new WebAssembly.Instance(module).exports;
  // Titles and bodies end to end. A newline keeps their words apart.
  const fields = posts.flatMap(p => [p.title, p.body]).map(text => encoder.encode(text + "\n"));
  const length = fields.reduce((n, f) => n + f.length, 0);
  const start = base.value, hits = start + length + PADDING & ~7, end = hits + 8 * (length / 2 + 1);
  memory.grow(Math.max(0, Math.ceil((end - memory.buffer.byteLength) / 65536)));
  const bytes = new Uint8Array(memory.buffer, start, length + PADDING), found = new Uint32Array(memory.buffer, hits);
  const ends = [];
  let at = 0;
  for (const field of fields) { bytes.set(field, at); ends.push(at += field.length); }

  function word(from) {
    let to = from, ascii = true;
    for (; wordByte(bytes[to]); to++) ascii &&= bytes[to] < 128;
    // Terms are lowercase ASCII or contain other characters, like raw-search's fold.
    const text = ascii ? String.fromCharCode(...bytes.subarray(from, to)) : decoder.decode(bytes.subarray(from, to));
    return { end: to, entry: raw.fold(text) };
  }
  const chars = (from, to) => decoder.decode(bytes.subarray(from, to)).length;

  return {
    name: "SIMD",
    *scan(all, plan) {
      const terms = [...new Set(plan.terms)];
      if (all !== posts || terms.length > MAX_TERMS || plan.livePrefix) return yield* regex.scan(all, plan);
      clear();
      terms.forEach((text, slot) => {
        const b = encoder.encode(text);
        term(slot, b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24, b.length);
      });
      const count = scan(start, length, hits);
      let i = 0, from = 0;
      const field = (index, capacity) => {
        const passages = new Passages(plan, capacity), to = ends[index];
        for (; i < count && found[2 * i] < to; i++) {
          const at = found[2 * i], { end, entry } = word(at), matches = plan.matchesFor(entry);
          if (matches.length) passages.add({ pos: found[2 * i + 1], entry, matches, start: at, end });
        }
        const best = passages.finish(), first = from;
        from = to;
        // Convert UTF-8 offsets to string offsets only for what is shown.
        return best.map(({ start, end, score }) => {
          const a = chars(first, start);
          return { start: a, end: a + chars(start, end), score };
        });
      };
      for (let p = 0; p < posts.length; p++) yield [field(2 * p, 1), field(2 * p + 1, PASSAGES)];
    },
  };
}
