import { frequencyGroups, prepareQuery } from "./raw-search.js";
import { minutes, neighbors, order, post, published, route, summary } from "./site.js";
import { highlight, lines, markdown, snippet } from "./render.js";
import { passages, search } from "./search.js";
import { unzip } from "./zip.js";

const main = document.querySelector("main"), input = document.querySelector("#query"), footer = document.querySelector("#stats");
const site = document.title;
let posts, stats, shown;

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c != null));
  return node;
}
const byline = p => el("p", { className: "meta" }, [p.time && day.format(p.time), `${minutes(p.body)} min`, p.author].filter(Boolean).join(" · "));
const crumbs = section => el("p", { className: "crumbs" }, el("a", { href: "/" }, "Home"),
  ...(section ? [" » ", el("a", { href: `/${section}/` }, section[0].toUpperCase() + section.slice(1))] : []));

function listPage({ base, page, items, more, title }) {
  const pager = el("nav", { className: "pager" },
    page > 1 ? el("a", { href: page === 2 ? base : `${base}page/${page - 1}/` }, "« Prev Page") : el("span"),
    more ? el("a", { href: `${base}page/${page + 1}/` }, "Next Page »") : null);
  return [title && crumbs(), title && el("h1", {}, title), ...items.map(p => el("article", { className: "entry" },
    el("h2", {}, el("a", { href: p.url }, p.title)), byline(p), el("p", {}, summary(p.body)))), pager];
}
function postPage(p) {
  const { older, newer } = neighbors(posts, p);
  return [el("article", { className: "post" }, crumbs(p.section), el("h1", {}, p.title), byline(p), markdown(p.body, posts)),
    el("nav", { className: "pager" },
      older ? el("a", { href: older.url }, el("small", {}, "« Previous post"), older.title) : el("span"),
      newer ? el("a", { href: newer.url }, el("small", {}, "Next post »"), newer.title) : null)];
}
// Passages that share a line would show the same text, so keep the best.
function distinct(text, found) {
  const seen = [];
  return found.map((p, i) => [p, i]).filter(([p]) => {
    const [from, to] = lines(text, p);
    return !seen.some(([a, b]) => from < b && a < to) && seen.push([from, to]);
  });
}
function resultsPage(query) {
  const { hits, strong, total, plan, ms } = search(posts, query, stats);
  const title = p => { const h = el("a", { href: `${p.url}?find=${encodeURIComponent(query)}` }, p.title); highlight(h, plan); return h; };
  const count = `${total} matching post${total === 1 ? "" : "s"}`;
  return [el("p", { className: "meta" }, el("span", { role: "status" }, count), ` · ${ms.toFixed(1)} ms`),
    ...hits.map(({ post, body, score }) => el("article", { className: score < plan.cutoff && strong ? "entry weak" : "entry" },
      el("h2", {}, title(post)), byline(post), ...distinct(post.body, body).map(([passage, i]) => {
        const url = `${post.url}?find=${encodeURIComponent(query)}&match=${i}`;
        const box = snippet(post.body, passage, plan, posts);
        box.append(el("a", { className: "jump", href: url, ariaLabel: `Go to this passage in ${post.title}` }));
        return box;
      })))];
}
// Mark the search terms in a post and return the passage to scroll to.
function find(query, match) {
  const article = main.querySelector("article"), plan = prepareQuery(query, stats);
  const { text, marks } = highlight(article, plan);
  if (match === null) return null;
  const best = passages(text, plan), passage = best[match] ?? best[0];
  const hit = passage && marks.find(m => m.start >= passage.start)?.mark;
  hit?.classList.add("found");
  return hit;
}

// Draw the current address.
function draw() {
  const query = new URLSearchParams(location.search).get("q");
  if (query) {
    main.replaceChildren(...resultsPage(query));
    document.title = `${query} | ${site}`;
    shown = null;
    return;
  }
  const page = route(posts, location.pathname);
  const content = !page ? [el("h1", { className: "missing" }, "404")] : page.type === "list" ? listPage(page) : postPage(page.post);
  main.replaceChildren(...content.filter(Boolean));
  const title = page?.type === "post" ? page.post.title : page ? page.title : "Page not found";
  document.title = title ? `${title} | ${site}` : site;
  document.body.classList.toggle("reading", page?.type === "post");
  shown = page;
  if (page?.type === "post" && location.pathname !== page.post.url) history.replaceState(history.state, "", page.post.url + location.search + location.hash);
}
// Scroll once per visit: back to where it was, to a match, or to a heading.
let settled = false;
function settle() {
  settled = true;
  const params = new URLSearchParams(location.search), words = params.get("find");
  const target = words && shown?.type === "post" ? find(words, params.get("match")) : null;
  if (history.state?.scroll != null) scrollTo(0, history.state.scroll);
  else if (target) target.scrollIntoView({ block: "center" });
  else if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  else scrollTo(0, 0);
}
function visit() {
  settled = false;
  input.value = new URLSearchParams(location.search).get("q") ?? "";
  draw();
  settle();
}

history.scrollRestoration = "manual";
let timer;
addEventListener("scroll", () => {
  clearTimeout(timer);
  timer = setTimeout(() => { if (settled) history.replaceState({ ...history.state, scroll: scrollY }, ""); }, 100);
}, { passive: true });
addEventListener("popstate", () => posts && visit());
document.addEventListener("click", event => {
  const a = event.target.closest("a[href]");
  if (!a || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(a.href);
  if (a.target || a.hasAttribute("download") || url.origin !== location.origin) return;
  if (url.hash && url.pathname === location.pathname && url.search === location.search) return;
  // Leave files, other apps on this domain and unknown pages to the server.
  if (!posts || !route(posts, url.pathname)) return;
  event.preventDefault();
  clearTimeout(timer);
  history.replaceState({ ...history.state, scroll: scrollY }, "");
  history.pushState(null, "", url);
  visit();
  main.focus({ preventScroll: true });
});
input.addEventListener("input", () => {
  const url = input.value.trim() ? `/?q=${encodeURIComponent(input.value)}` : "/";
  const searching = new URLSearchParams(location.search).has("q");
  history[searching ? "replaceState" : "pushState"](null, "", url);
  if (!posts) return;
  settled = true;
  draw();
  scrollTo(0, 0);
});
input.form.addEventListener("submit", event => { event.preventDefault(); main.querySelector(".entry a")?.focus(); });
addEventListener("keydown", event => {
  if (event.key === "/" && !event.target.closest("input,textarea") && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    input.select();
  }
});

input.value = new URLSearchParams(location.search).get("q") ?? "";
try {
  const response = await fetch("/blog.zip");
  if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
  const packed = await response.arrayBuffer(), started = performance.now();
  const files = await unzip(packed, name => name.endsWith(".md"));
  posts = files.map(f => post(f.name, f.source)).filter(published).sort(order);
  stats = frequencyGroups(posts.flatMap(p => [p.title, p.body]));
  footer.textContent = `${posts.length} pages · ${(packed.byteLength / 1000).toFixed(0)} KB read in ${(performance.now() - started).toFixed(0)} ms`;
  visit();
} catch (error) {
  main.replaceChildren(el("p", {}, `This site could not load. ${error}`));
}
