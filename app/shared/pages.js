// The HTML of posts, lists and folders, as strings. The browser draws pages with this,
// and the build of a blog writes the same into files.
import { escape } from "./markdown.js";

const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19V5h6l2 3h10v11z"/></svg>';

const link = ({ name, url }) => `<a href="${url}">${escape(name)}</a>`;

/** The page for an address with nothing there. */
export const missing = '<h1 class="missing">404</h1>';

/** What the tab says. `own` is the title of the page, if it has one. */
export const title = (own, name) => (own ? `${own} | ${name}` : name);

/**
 * `library` is from library.js, and `date(time)` gives [machine readable, text]. An item
 * is a note with a `time`, or null, and sometimes an `author` to name.
 */
export function pages(library, date) {
  /** The line under a title, with where the item is. */
  function byline({ time, author }, place) {
    const [machine, text] = time === null ? [] : date(time);
    const parts = [
      text && `<time datetime="${machine}">${text}</time>`,
      place,
      author && escape(author),
    ];
    return `<p class="meta">${parts.filter(Boolean).join(" · ")}</p>`;
  }

  const trail = folders => folders.map(link).join(" / ");

  return {
    /**
     * An item in a list, with its title, byline and `preview`. `query` goes after the
     * address.
     */
    entry(item, query = "", preview = "") {
      // One link for the whole path of the folder, and none for the top.
      const path = item.folder.slice(0, -1).replaceAll("/", " / ");
      const place = path && link({ name: path, url: library.folders.get(item.folder).url });
      return `<h2><a href="${item.url}${query}">${escape(item.title)}</a></h2>\n${byline(item, place)}${preview && `\n${preview}`}`;
    },

    /** The page of an item, given its text as HTML. */
    post(item, body) {
      // A folder's own page is not inside that folder.
      const above = library.trail(item.folder).filter(f => f.url !== item.url);
      return `<article>\n<h1>${escape(item.title)}</h1>\n${byline(item, trail(above))}\n${body}\n</article>`;
    },

    /** What comes before the items in a folder, or nothing at the top. */
    head(path) {
      if (!path) return "";
      const folders = library.trail(path);
      const { name, folders: inner } = folders.pop();
      const head = `<div class="folder"><h1>${escape(name)}</h1> <nav>in ${trail(folders)}</nav></div>`;
      if (!inner.length) return head;

      // Link the first few folders. A button opens the tree for the rest.
      const links = inner.slice(0, 3).map(link);
      if (inner.length > 3) {
        links.push(
          `<button type="button" title="Show all ${inner.length} folders">${inner.length - 3} more…</button>`,
        );
      }
      return `${head}\n<nav class="folders">${FOLDER}${links.join(" · ")}</nav>`;
    },

    /**
     * One level of the tree of folders and notes. tree.js adds the rest when a folder is
     * opened, as there can be thousands of notes.
     */
    branch(path) {
      const { folders, notes } = library.folders.get(path);
      const inner = folders.map(f => {
        const id = escape(f.path).replace(/"/g, "&quot;");
        return `<li><details data-folder="${id}"><summary>${link(f)}</summary></details></li>`;
      });
      return `<ul>${inner.join("")}${notes.map(n => `<li>${link({ name: n.title, url: n.url })}</li>`).join("")}</ul>`;
    },
  };
}
