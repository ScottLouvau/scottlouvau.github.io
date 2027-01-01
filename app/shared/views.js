// Posts, lists and search results, drawn from the parts a site supplies. See
// app.js for what `site` has.
import { flatten, mark, matches, show as again } from "./find.js";
import { snippet } from "./snippet.js";

const BATCH = 30; // Items to add at a time.
const shown = new Map(); // Items shown at each address, for going back.

/** Let a snippet open an address. */
function linked(box, href) {
  box.dataset.href = href;
  box.tabIndex = 0;
  box.setAttribute("role", "link");
  return box;
}

/** Add items a batch at a time, the next one when the end is near. */
async function feed({ main, back, current }, from, total, add) {
  const key = location.pathname + location.search;
  const end = document.createElement("div");
  main.append(end);

  const more = async count => {
    const to = Math.min(from + count, total);
    await add(from, to, end);
    if (!current()) return;
    shown.set(key, (from = to));
    if (from === total) return;

    // Ask for more once the end is within 1500 pixels of the window.
    const watcher = new IntersectionObserver(
      entries => {
        // Several can come at once, and the last is how it is now.
        if (!entries.at(-1).isIntersecting) return;
        watcher.disconnect();
        if (current()) {
          more(BATCH).catch(error => {
            if (current()) end.textContent = error.message;
          });
        }
      },
      { rootMargin: "0px 0px 1500px" },
    );
    watcher.observe(end);
  };

  // Going back shows as many items as before right away.
  await more(Math.max(BATCH, back ? (shown.get(key) ?? 0) - from : 0));
}

/** `more` continues a list that the server has sent. */
export async function list(view, more) {
  const { site, main, page, current, show } = view;
  const { html, items, from = 0 } = site.list(page);
  // Keep the last page in view until there is something to show.
  let first = await site.previews(items.slice(from, from + BATCH));
  if (!current()) return;
  if (!more) show("list", site.title(page), html);

  // Scrolling takes the place of links to the rest.
  main.querySelector(".rest")?.remove();
  await feed(view, from, items.length, async (a, b, end) => {
    // The first batch is here already, unless this one is larger.
    const boxes = first && b - a <= BATCH ? first : await site.previews(items.slice(a, b));
    first = null;
    if (!current()) return;

    items.slice(a, b).forEach((item, i) => {
      const article = document.createElement("article");
      article.innerHTML = site.entry(item, "", boxes[i]);
      end.before(article);
    });
  });
}

/** Show search results. Titles come first, and snippets once their text is here. */
export async function results(view) {
  const { site, main, query, current, show, paused } = view;
  const { rows, files, ms, detail } = await site.search(query);
  if (!current()) return;

  const plan = site.prepare(query);
  const marks = [];

  // Goes after the address of each result, to mark the same words there.
  const address = `?q=${encodeURIComponent(query)}`;
  const anyStrong = rows.some(r => r.strong);

  show("list", site.title({ type: "results", query }), '<p class="meta" role="status"></p>');

  // The line above the results changes as text arrives.
  const line = main.firstChild;
  const report = () => {
    line.textContent = [site.count(files), `${ms.toFixed(1)} ms`, ...(detail?.() ?? [])].join(
      " · ",
    );
  };
  report();

  const highlight = element => marks.push(...matches(flatten(element), plan).map(m => m.range));

  await feed(view, 0, rows.length, async (from, to, end) => {
    // Titles first, as the text can take a while.
    const batch = rows
      .slice(from, to)
      .map(row => {
        const article = document.createElement("article");
        article.innerHTML = site.entry(row.item, address);
        article.classList.toggle("weak", anyStrong && !row.strong);
        if (row.passages.length) {
          article.insertAdjacentHTML("beforeend", '<div class="snippet"></div>');
        }
        end.before(article);
        highlight(article.querySelector("h2"));
        return { row, box: article.querySelector(".snippet") };
      })
      .filter(({ box }) => box);

    mark("match", marks);

    // While someone is typing, do not fetch text yet.
    if (!from) await paused();
    if (!current()) return;
    const found = await site.passages(batch.map(({ row }) => row));
    if (!current()) return;

    report();

    batch.forEach(({ row: { item }, box }, i) => {
      // Passages that share a line would show the same text, so keep the best.
      const seen = new Set();
      const boxes = [];

      for (const passage of found[i]) {
        const filled = snippet(text => site.render(item, text), passage, plan);
        if (seen.has(filled.dataset.source)) continue;
        seen.add(filled.dataset.source);
        delete filled.dataset.source;
        boxes.push(linked(filled, `${item.url}${address}&at=${passage.at}`));
      }

      // Put them in place of the empty one.
      box.replaceWith(...boxes);
      boxes.forEach(highlight);
    });
    mark("match", marks);
  });
}

/** Show a post. With a query, mark its words and go to the passage at `at`. */
export async function post({ site, main, page, query, at, back, current, show, findHere }) {
  const { html, source, start } = await site.post(page, /^\d+$/.test(at) ? +at : null);
  if (!current()) return;
  show("post", site.title(page), html);

  if (!query) return;
  const passage = start !== undefined && !back;
  await findHere(passage ? { source, start } : "top");
  if (!passage || !current()) return;

  // Pictures above a passage push it down as they load. Stay until moved.
  const stop = new AbortController();
  const { signal } = stop;
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    addEventListener(type, () => stop.abort(), { signal, passive: true });
  }
  main.addEventListener(
    "load",
    () => {
      if (current()) again("top");
      else stop.abort();
    },
    { signal, capture: true },
  );
}
