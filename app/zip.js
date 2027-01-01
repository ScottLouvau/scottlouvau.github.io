// Read a ZIP file. The browser does the decompression.
const text = new TextDecoder();

/** The names and contents of the files `keep` accepts, as text. */
export async function unzip(buffer, keep = () => true) {
  const view = new DataView(buffer),
    files = [];
  // The directory is at the end, before a comment of up to 64 KB.
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a ZIP file");
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n; n--) {
    const method = view.getUint16(at + 10, true),
      size = view.getUint32(at + 20, true),
      start = view.getUint32(at + 42, true);
    const nameLength = view.getUint16(at + 28, true),
      name = text.decode(new Uint8Array(buffer, at + 46, nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!keep(name)) continue;
    if (method !== 0 && method !== 8)
      throw new Error(`${name} uses an unsupported kind of compression`);
    const data = new Blob([
      new Uint8Array(
        buffer,
        start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true),
        size,
      ),
    ]);
    const stream = method
      ? data.stream().pipeThrough(new DecompressionStream("deflate-raw"))
      : data;
    files.push(new Response(stream).text().then(source => ({ name, source })));
  }
  return Promise.all(files);
}
