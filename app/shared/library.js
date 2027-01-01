// The folders of a site, and how links find notes and files. In Node and the browser.
//
// A note is { path, folder, title, url }, where `path` has no extension and a folder is
// "a/b/", or "" at the top. It can have `aliases`, and `index` if it is about its folder.

/** The address of a path. */
export const address = path => "/" + path.split("/").map(encodeURIComponent).join("/");

// Puts "Note 2" before "Note 10".
const byLabel = new Intl.Collator("en", { numeric: true }).compare;

// Add to a list in a map.
const add = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));

/** Follow ./ and ../ from a folder. */
function resolve(folder, name) {
  const out = [];
  for (const part of (name[0] === "/" ? name : folder + name).split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/").toLowerCase();
}

/**
 * A function that finds what a link in a folder names. Each entry is { path, names,
 * value }. Like Obsidian, look beside the note, then from the top, then for the name
 * anywhere, preferring the same folder and then the shortest path.
 */
export function finder(entries) {
  const exact = new Map();
  const named = new Map();
  for (const entry of entries) {
    exact.set(entry.path.toLowerCase(), entry);
    for (const name of new Set(entry.names.map(n => n.toLowerCase()))) add(named, name, entry);
  }

  return (folder, name) => {
    const wanted = resolve("", name);
    const near = exact.get(resolve(folder, name)) ?? exact.get(wanted);
    if (near) return near.value;

    // A name with folders has to be the end of the path.
    return (named.get(wanted.split("/").at(-1)) ?? [])
      .filter(e => !wanted.includes("/") || `/${e.path.toLowerCase()}`.endsWith(`/${wanted}`))
      .sort(
        (a, b) =>
          b.path.startsWith(folder) - a.path.startsWith(folder) || a.path.length - b.path.length,
      )[0]?.value;
  };
}

/** `url` gives the address of a folder, if it does not follow its path. */
export function library(notes, url = address) {
  // Each folder is { path, name, url, folders, notes }, with what is directly inside.
  const all = new Map([["", { path: "", name: "Home", url: "/", folders: [], notes: [] }]]);
  function folder(path) {
    if (all.has(path)) return all.get(path);
    const above = path.replace(/[^/]+\/$/, "");
    const made = {
      path,
      name: path.slice(above.length, -1),
      url: url(path),
      folders: [],
      notes: [],
    };
    all.set(path, made);
    folder(above).folders.push(made);
    return made;
  }

  for (const note of notes) {
    const inside = folder(note.folder).notes;
    if (!note.index) inside.push(note);
  }
  for (const { folders, notes } of all.values()) {
    folders.sort((a, b) => byLabel(a.name, b.name));
    notes.sort((a, b) => byLabel(a.title, b.title));
  }

  const paths = new Map(notes.map(note => [note.path.toLowerCase(), note]));
  const find = finder(
    notes.map(note => ({
      path: note.path,
      names: [note.path.split("/").at(-1), note.title, ...(note.aliases ?? [])],
      value: note,
    })),
  );

  return {
    folders: all,
    /** The note at a path, which has to be exact apart from its case. */
    at: path => paths.get(path.toLowerCase()),
    /** A folder and those it is in, from the top. */
    trail(path) {
      const out = [all.get("")];
      for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
        out.push(all.get(path.slice(0, i + 1)));
      }
      return out;
    },
    /** The note that a link in `from` names, if there is one. */
    find: (from, name) => find(from.folder, name.replace(/\.(md|markdown)$/i, "")),
  };
}
