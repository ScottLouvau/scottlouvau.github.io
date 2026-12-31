// Copied from other/experiments/context-model/decode.mjs in the subtitle-search
// repo, without its seekable archive reader. That README explains the model.
// Changing any constant or the order of arithmetic changes the format. Tables
// use only + - * / on doubles, because Math.exp may differ between engines.
const LO = -12, STEPS = 4096, SCALE = STEPS / 24;
const squashTable = new Float64Array(STEPS + 1); // logistic function on [-12, 12]
const stretchTable = new Float64Array(4096);     // its inverse, by 12-bit probability
{
  const exp = x => {
    let y = 1, term = 1;
    for (let i = 1; i < 12; i++) y += term *= x / 1024 / i;
    for (let i = 0; i < 10; i++) y *= y;
    return y;
  };
  for (let i = 0; i <= STEPS; i++) squashTable[i] = 1 / (1 + exp(-(LO + i / SCALE)));
  for (let i = 0, j = 0; i < 4096; i++) {
    const p = (i + 0.5) / 4096;
    while (j < STEPS - 1 && squashTable[j + 1] < p) j++;
    stretchTable[i] = LO + (j + (p - squashTable[j]) / (squashTable[j + 1] - squashTable[j])) / SCALE;
  }
}
const squash = x => {
  const f = (Math.max(-11.99, Math.min(11.99, x)) - LO) * SCALE, i = f | 0;
  return squashTable[i] + (squashTable[i + 1] - squashTable[i]) * (f - i);
};

const CONTEXTS = 6;
const INPUTS = CONTEXTS + 1; // plus the match model
const LEVELS = 8;            // each input has a weight per confidence level
const ROW = INPUTS * LEVELS;
const LIMIT = 15;            // observations before a counter's rate stops falling
const PROBES = 32;           // slots searched before evicting one
const NEW = 0x8000;          // a slot with even odds, never seen
const RATE = 0.02;           // mixer learning rate
const LINK_BITS = 18;
const levelOf = Uint8Array.from({ length: LIMIT + 1 }, (_, n) =>
  n < 4 ? n : n < 7 ? 4 : n < 15 ? 5 : 6);

export class Model {
  constructor(bits, history) {
    // Bit counters for every context, in one open-addressed table. A value has
    // a 12-bit chance of a one above a 4-bit count, and is zero in an empty
    // slot. Checks are only meaningful for occupied slots.
    this.values = new Uint16Array(1 << bits);
    this.checks = new Uint8Array(1 << bits);
    this.weights = [0, 1].map(() => new Float64Array(256 * ROW).fill(0.3));
    this.matchProb = new Uint16Array(64).fill(49152);
    this.text = new Uint8Array(history);
    this.links = new Int32Array(1 << LINK_BITS).fill(-1);
    this.hash = new Int32Array(CONTEXTS);
    this.slot = new Int32Array(CONTEXTS);
    this.input = new Float64Array(INPUTS);
    this.column = new Int32Array(INPUTS);
    this.length = 0;
    this.log = null;
    this.begin();
  }
  // Contexts never look back past the start of a block. Matches can.
  begin() {
    this.start = this.length;
    this.line = this.above = this.length;
    this.word = this.source = this.matched = 0;
    this.contexts();
  }
  // Every block from now on starts from the current state.
  freeze() {
    this.begin();
    this.saved = [...this.weights, this.matchProb].map(x => x.slice());
    this.savedLength = this.length;
    this.log = [];
  }
  // Undo a block's changes in time proportional to its length.
  rollback() {
    const { log } = this;
    for (let i = log.length - 3; i >= 0; i -= 3) {
      if (log[i] < 0) this.links[~log[i]] = log[i + 1];
      else { this.values[log[i]] = log[i + 1]; this.checks[log[i]] = log[i + 2]; }
    }
    log.length = 0;
    [...this.weights, this.matchProb].forEach((x, i) => x.set(this.saved[i]));
    this.length = this.savedLength;
    this.begin();
  }
  contexts() {
    const { text, hash, length, start } = this, mul = Math.imul;
    const at = k => length - k >= start ? text[length - k] : k === 1 ? 10 : 0;
    const one = this.last = at(1), two = one | at(2) << 8, three = two | at(3) << 16;
    // The byte at the coming column of the previous line, if it was that long.
    const above = this.above < this.line ? text[this.above] : 0;
    // Offsets keep the kinds of context apart.
    hash[0] = 0x1b873593;
    hash[1] = mul(one + 0x1000000, 0x2545f491);
    hash[2] = mul(two + 0x2000000, 0x3c6ef373);
    hash[3] = mul(three, 0x27d4eb2d) ^ 0x5bd1e995;
    hash[4] = mul(this.word, 0x297a2d39) ^ 0x7f4a7c15;
    hash[5] = mul(one | above << 8 | 0x5000000, 0x4b1d3f27);
  }
  // Find or claim the slot for a context, logging its old contents. The index
  // and check use separate hash bits. Equal checks count as a match, so a
  // collision is missed about once in 256 comparisons.
  find(hash) {
    const { values, checks, log } = this, mask = values.length - 1, check = hash >>> 24;
    let j = hash & mask, probes = 1;
    while (values[j] && checks[j] !== check && probes < PROBES) { j = j + 1 & mask; probes++; }
    const evict = values[j] && checks[j] !== check;
    if (evict) {
      // Take the least used slot, or the first of those that tie.
      j = hash & mask;
      for (let i = 1; i < PROBES; i++) {
        const k = hash + i & mask;
        if ((values[k] & 15) < (values[j] & 15)) j = k;
      }
    }
    if (log) log.push(j, values[j], checks[j]);
    if (evict || !values[j]) { values[j] = NEW; checks[j] = check; }
    return j;
  }
  push(byte) {
    const { text } = this;
    text[this.length++] = byte;
    if (byte === 10) { this.above = this.line; this.line = this.length; }
    else if (this.above < this.line) this.above++;
    const c = byte >= 65 && byte <= 90 ? byte + 32 : byte;
    if (c >= 97 && c <= 122 || c >= 128 || c === 39) this.word = Math.imul(this.word + c, 0x2f0b4c47);
    else this.word = 0;
    this.contexts();
    if (this.matched && text[this.source] === byte) {
      this.source++;
      if (this.matched < 63) this.matched++;
    } else this.matched = 0;
    const n = this.length;
    if (n < 5) return;
    const four = text[n - 1] | text[n - 2] << 8 | text[n - 3] << 16 | text[n - 4] << 24;
    const key = Math.imul(four ^ Math.imul(text[n - 5] + 1, 0x9e3779b1), 0x85ebca6b) >>> 32 - LINK_BITS;
    const source = this.links[key];
    if (!this.matched && source >= 0) {
      let len = 0;
      while (len < 32 && len < source && text[source - 1 - len] === text[n - 1 - len]) len++;
      if (len >= 5) { this.source = source; this.matched = len; }
    }
    this.log?.push(~key, source, 0);
    this.links[key] = n;
  }
  byte(coder) {
    const { values, weights: [w0, w1], matchProb, hash, slot, input, column, matched } = this;
    const guess = matched ? 256 | this.text[this.source] : 0;
    const row1 = this.last * ROW;
    let node = 1; // a leading one, then the bits of this byte so far
    for (let k = 7; k >= 0; k--) {
      const row0 = node * ROW, salt = Math.imul(node, 0x9e3779b1);
      let sum0 = 0, sum1 = 0;
      for (let i = 0; i < CONTEXTS; i++) {
        let x = hash[i] + salt | 0;
        x = Math.imul(x ^ x >>> 15, 0x2c1b3c6d);
        x = Math.imul(x ^ x >>> 13, 0x85ebca6b);
        const value = values[slot[i] = this.find(x ^ x >>> 16)], level = levelOf[value & 15];
        const c = column[i] = i * LEVELS + level;
        const s = input[i] = level ? stretchTable[value >>> 4] : 0;
        sum0 += w0[row0 + c] * s;
        sum1 += w1[row1 + c] * s;
      }
      const live = guess >> k + 1 === node, expected = guess >> k & 1;
      const s = live ? stretchTable[matchProb[matched] >>> 4] * (expected ? 1 : -1) : 0;
      const c = CONTEXTS * LEVELS + (matched >> 3);
      input[CONTEXTS] = s;
      column[CONTEXTS] = c;
      sum0 += w0[row0 + c] * s;
      sum1 += w1[row1 + c] * s;
      const p = Math.floor(squash((sum0 + sum1) / 2) * 65536);
      const bit = coder.bit(Math.max(24, Math.min(65512, p)));
      const step0 = (bit - squash(sum0)) * RATE, step1 = (bit - squash(sum1)) * RATE;
      for (let i = 0; i < INPUTS; i++) {
        w0[row0 + column[i]] += step0 * input[i];
        w1[row1 + column[i]] += step1 * input[i];
      }
      const goal = bit ? 65535 : 0;
      for (let i = 0; i < CONTEXTS; i++) {
        // Widen the chance to 16 bits, at the middle of its step.
        const j = slot[i], n = values[j] & 15, old = values[j] & 0xfff0 | 8;
        values[j] = old + Math.trunc((goal - old) / (n + 1.6)) & 0xfff0 | Math.min(n + 1, LIMIT);
      }
      if (live) matchProb[matched] += Math.trunc(((bit === expected ? 65535 : 0) - matchProb[matched]) / 64);
      node = node << 1 | bit;
    }
    this.push(node & 255);
    return node & 255;
  }
  decode(data, length) {
    const coder = new Coder(data), out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = this.byte(coder);
    return out;
  }
}

// Carryless range decoder. p is the chance of a one in 1/65536 units.
export class Coder {
  constructor(data) {
    this.data = data;
    this.position = this.value = this.low = 0;
    this.high = 0xffffffff;
    for (let i = 0; i < 4; i++) this.shift();
  }
  // Trailing zeros are not stored.
  shift() { this.value = (this.value << 8 | (this.data[this.position++] ?? 0)) >>> 0; }
  bit(p) {
    const range = this.high - this.low;
    const middle = this.low + Math.floor(range / 65536) * p + Math.floor(range % 65536 * p / 65536);
    const bit = this.value <= middle ? 1 : 0;
    if (bit) this.high = middle; else this.low = middle + 1;
    while ((this.low ^ this.high) >>> 24 === 0) {
      this.shift();
      this.low = this.low << 8 >>> 0;
      this.high = (this.high << 8 | 255) >>> 0;
    }
    return bit;
  }
}
