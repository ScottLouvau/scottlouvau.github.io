// The whole blog as one compressed file.

const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));

/** Compress { name, files, posts }, with each post as [path, source]. */
export const pack = async blog =>
  new Uint8Array(await through(JSON.stringify(blog), new CompressionStream("gzip")).arrayBuffer());

/** Undo `pack`. Some servers send a file like this with a header that undoes it already. */
export async function unpack(data) {
  const [a, b] = new Uint8Array(data, 0, 2);
  const packed = a === 0x1f && b === 0x8b;
  const text = packed ? through(data, new DecompressionStream("gzip")) : new Response(data);
  return JSON.parse(await text.text());
}
