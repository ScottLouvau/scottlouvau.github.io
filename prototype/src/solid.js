// The whole blog as one context-model stream. Unlike the archives in
// subtitle-search it cannot seek, but it can be read while it decodes.
import { Model, Coder } from "../vendor/context-model.mjs";
const BITS = 20;

// Runs the decoder's own model, but supplies the bits instead of reading them.
export function encode(bytes) {
  const model = new Model(BITS, bytes.length), out = [];
  let low = 0, high = 0xffffffff, byte = 0, k = 8;
  const coder = {
    bit(p) {
      const bit = byte >> --k & 1, range = high - low;
      const middle = low + Math.floor(range / 65536) * p + Math.floor(range % 65536 * p / 65536);
      if (bit) high = middle; else low = middle + 1;
      while ((low ^ high) >>> 24 === 0) {
        out.push(high >>> 24);
        low = low << 8 >>> 0;
        high = (high << 8 | 255) >>> 0;
      }
      return bit;
    },
  };
  for (byte of bytes) { k = 8; model.byte(coder); }
  // The reader sees zeros past the end. high always starts within range.
  for (let s = 24; s >= 0; s -= 8) out.push(high >>> s & 255);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.length, true);
  return Uint8Array.from([...size, ...out]);
}

// Yields each NUL-terminated record as soon as it is complete.
export function* records(packed) {
  const length = new DataView(packed.buffer, packed.byteOffset).getUint32(0, true);
  const model = new Model(BITS, length), coder = new Coder(packed.subarray(4));
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let start = 0;
  for (let i = 0; i < length; i++) {
    if (model.byte(coder) !== 0) continue;
    yield text.decode(model.text.subarray(start, i));
    start = i + 1;
  }
}
