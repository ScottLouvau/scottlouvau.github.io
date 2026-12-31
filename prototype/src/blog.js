// The whole blog in memory, for searching it and following links at once.
import { findHere } from "./app.js";
import { flatten, mark, matches } from "./find.js";
import { byline, content, placeholder, title } from "./pages.js";
import { prepareQuery, frequencyGroups } from "./raw-search.js";
import { search as rank } from "./search.js";
import { NAME, order, post, published, route } from "./site.js";
import { snippet } from "./snippet.js";
import { unzip } from "./zip.js";

const main = document.querySelector("main"), input = document.forms[0].q;
let posts, stats;

export const ready = (async () => {
  const response = await fetch("/blog.zip");
  if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
  const files = await unzip(await response.arrayBuffer(), name => /\.(md|json)$/.test(name));
  const places = JSON.parse(files.find(f => f.name === "files.json")?.source ?? "{}");
  posts = files.filter(f => f.name.endsWith(".md")).map(f => ({ ...post(f.name, f.source), files: places[f.name] })).filter(published).sort(order);
  stats = frequencyGroups(posts.flatMap(p => [p.title, p.body]));
  if (new URLSearchParams(location.search).get("q") && !document.body.classList.contains("post")) draw();
  performance.mark("blog-ready");
})();

/** Show results for words as they are typed on a listing. */
export function search(query) {
  const searching = new URLSearchParams(location.search).has("q");
  typing = true;
  history[searching ? "replaceState" : "pushState"](null, "", query.trim() ? `/?q=${encodeURIComponent(query)}` : "/");
  typing = false;
  draw();
  scrollTo(0, 0);
}

// Draw the current address.
function draw() {
  const query = new URLSearchParams(location.search).get("q")?.trim(), page = route(posts, location.pathname), post = page?.type === "post";
  document.body.className = page?.type ?? "list";
  input.placeholder = placeholder(page);
  mark("match", []);
  mark("current", []);
  if (query && !post) return results(query);
  main.innerHTML = content(page, posts);
  document.title = title(page);
}
function results(query) {
  const { hits, strong, total, plan, ms } = rank(posts, query, stats), marks = [];
  document.title = `${query} | ${NAME}`;
  main.innerHTML = `<p class="meta" role="status">${total} matching post${total === 1 ? "" : "s"} · ${ms.toFixed(1)} ms</p>`;
  for (const { post, body, score } of hits) {
    const article = document.createElement("article"), link = document.createElement("a"), heading = document.createElement("h2");
    article.classList.toggle("weak", score < plan.cutoff && strong > 0);
    link.href = `${post.url}?q=${encodeURIComponent(query)}`;
    link.textContent = post.title;
    heading.append(link);
    article.append(heading);
    article.insertAdjacentHTML("beforeend", byline(post));
    // Passages that share a line would show the same text, so keep the best.
    const seen = new Set();
    for (const passage of body) {
      const box = snippet(post, passage, plan, posts);
      if (seen.has(box.dataset.line)) continue;
      seen.add(box.dataset.line);
      article.append(box);
    }
    main.append(article);
    marks.push(...matches(flatten(article), plan));
  }
  mark("match", marks.map(m => m.range));
}

// Take over links to pages we have. Files, other apps on this domain and unknown
// addresses go to the server, as does everything in browsers without this API.
let typing = false;
globalThis.navigation?.addEventListener("navigate", event => {
  const url = new URL(event.destination.url);
  if (typing || !event.canIntercept || event.hashChange || event.downloadRequest !== null || event.navigationType === "reload" || !posts) return;
  const page = route(posts, url.pathname), here = url.pathname === location.pathname;
  if (!page || (here && page.type === "post" && event.navigationType === "replace")) return;
  // A match is the place to scroll to, unless going back.
  const toMatch = page.type === "post" && url.searchParams.get("q") && event.navigationType !== "traverse";
  event.intercept({
    scroll: toMatch ? "manual" : "after-transition",
    async handler() {
      input.value = url.searchParams.get("q") ?? "";
      draw();
      if (page.type === "post") await findHere({ scroll: Boolean(toMatch) });
      else document.forms[0].querySelector("output").value = "";
    },
  });
});
if (!globalThis.navigation) addEventListener("popstate", () => location.reload());
