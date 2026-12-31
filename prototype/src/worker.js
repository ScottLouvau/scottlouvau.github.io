// Decode off the main thread, handing over posts as they finish.
import { records } from "./solid.js";
import raw from "../vendor/raw-search.cjs";

onmessage = async ({ data: url }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    const packed = new Uint8Array(await response.arrayBuffer());
    const started = performance.now(), all = [];
    let batch = [], sent = started;
    for (const record of records(packed)) {
      batch.push(record);
      if (performance.now() - sent < 30) continue;
      postMessage({ records: batch });
      all.push(...batch);
      batch = [];
      sent = performance.now();
    }
    all.push(...batch);
    const decoded = performance.now() - started;
    const stats = raw.frequencyGroups(all);
    postMessage({ records: batch, done: { stats, bytes: packed.length, decoded } });
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
