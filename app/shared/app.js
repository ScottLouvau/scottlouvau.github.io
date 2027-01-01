// The search box, links and everything else that is the same on each site.
// Nothing here is needed to read a page, so the larger parts load when used.
//
// A site is an object with
//   labels        { post, list }, for the empty search box
//   delay         search after this long without typing, in ms
//   settle        fetch snippets after this long without typing, in ms
//   drawn         whether the server sends complete pages
//   eager()       whether to open right away, if `drawn`
//   open()        load what the rest needs
//   route(url)    the { type: "post" or "list", url, folder, ... } at an address, or
//                 nothing. `folder` is a path like "a/b/", or "" at the top
//   title(page)   for the tab
//   missing       HTML for an address with nothing there
//   post(page, at)  { html, source, start } of a post. `at` is from a snippet
//   list(page)    { html, items, from }, with the first `from` items in the HTML
//   previews(items)  HTML to show under each, or nothing
//   entry(item, query, preview)  HTML for an item. `query` goes after the address
//   branch(folder)  HTML of one level of the folder pane
//   search(query)  { rows, files, ms, detail } with every match from the best.
//                 A row is { item, passages, strong }
//   passages(rows)  a list for each row of { source, start, end, code, at }
//   render(item, markdown)  HTML
//   prepare(query)  a plan from raw-search.js, or nothing before open()
//   cancel()      stop fetching for a view that is going away (optional)
//   count(n)      as in "3 matching notes"
export function start(site) {
  const root = document.documentElement;
  const form = document.forms[0];
  const input = form.q;
  const status = form.querySelector("output");
  const main = document.querySelector("main");
  const steps = document.querySelectorAll("#steps button");
  const { delay = 0, settle = 0 } = site;

  // What the address asks for, and what is on the page.
  const parameter = name => new URLSearchParams(location.search).get(name);
  const words = () => parameter("q")?.trim() ?? "";
  const inPost = () => document.body.classList.contains("post");

  // Follow the system until the button says otherwise, and again once they agree.
  document.querySelector("#theme").onclick = () => {
    const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const next = (root.style.colorScheme || system) === "dark" ? "light" : "dark";
    root.style.colorScheme = next === system ? "" : next;
    try {
      if (next === system) localStorage.removeItem("pref-theme");
      else localStorage.setItem("pref-theme", next);
    } catch {} // Storage can be turned off.
  };

  // ---- The folder pane. This tab remembers whether it is open.
  const folders = document.querySelector("#folders");
  let pane, loading;
  const openPane = async shown => {
    loading ??= import("./tree.js").then(({ start }) => {
      pane = start({
        site,
        open,
        // Results come from many folders, so a search marks none.
        page() {
          const page = site.route(new URL(location));
          return words() && page?.type !== "post" ? null : page;
        },
        remember(shown) {
          try {
            sessionStorage.setItem("tree", shown ? "open" : "");
          } catch {} // Storage can be turned off.
        },
      });
    });
    await loading;
    await pane.show(shown);
  };

  folders.onclick = () => openPane(folders.getAttribute("aria-expanded") !== "true");

  // ---- Finding words on the page.
  let finder;
  const finding = async () => (finder ??= await import("./find.js"));

  /** Show how many matches there are, and turn the buttons on if there are any. */
  function report(result) {
    status.value = result;
    for (const button of steps) button.disabled = !/^\d/.test(result);
  }

  /** Mark the words of the query in this post. find.js describes `go`. */
  async function findHere(go) {
    const { find } = await finding();
    const query = words();
    if (!inPost()) return;
    const result = find(query, site.prepare, go);
    report(query ? result : "");
  }

  const step = by => {
    if (finder && words()) report(finder.step(by));
  };

  if (steps.length) {
    steps[0].onclick = () => step(-1);
    steps[1].onclick = () => step(1);
  }

  // ---- Drawing the current address.

  // Each view has a number, so that it can tell when another has taken its place.
  let opening, views;
  let turn = 0;

  // When the last key was typed.
  let typed = -Infinity;

  // Load the larger parts and what the site needs, once.
  const open = () =>
    (opening ??= Promise.all([import("./views.js"), site.open(), finding()]).then(([module]) => {
      views = module;
    }));

  /** Replace the page with another view. */
  function show(kind, title, html) {
    document.body.className = kind;
    input.placeholder = site.labels[kind];
    document.title = title;
    status.value = "";
    finder.mark("match", []);
    finder.mark("current", []);
    main.innerHTML = html;
    pane?.follow();
  }

  /** Show an error in place of the page. */
  function fail(error) {
    main.innerHTML = '<p class="error" role="alert"></p>';
    main.firstChild.textContent = error.message;
  }

  // Wait until there has been a pause in typing.
  const paused = () =>
    new Promise(done => setTimeout(done, Math.max(0, typed + settle - performance.now())));

  /** `back` shows as many items as before, so that the page can scroll there. */
  async function draw({ back = false, more = false } = {}) {
    const mine = ++turn;
    const current = () => mine === turn;
    site.cancel?.();
    try {
      await open();
      if (!current()) return;
      const page = site.route(new URL(location));
      const query = words();
      const view = {
        site,
        main,
        page,
        query,
        at: parameter("at"),
        back,
        current,
        show,
        findHere,
        paused,
      };

      if (page?.type === "post") await views.post(view);
      else if (query) await views.results(view);
      else if (page) await views.list(view, more);
      else show("list", site.title(page), site.missing);
    } catch (error) {
      if (current()) fail(error);
    }
  }

  // ---- The search box.

  // The query that was searched for last, and whether we are changing the address.
  let timer;
  let submitted = words();
  let quiet = false;

  /** Change the address without the handler below taking it for a link. */
  function go(url, replace) {
    quiet = true;
    history[replace ? "replaceState" : "pushState"](history.state, "", url);
    quiet = false;
  }

  /** Search for what is in the box. */
  function submit() {
    clearTimeout(timer);
    const query = input.value.trim();
    if (query === submitted) return;

    // While typing, replace the address, so that Back leaves the search.
    const replace = Boolean(submitted);
    submitted = query;
    go(query ? `/?q=${encodeURIComponent(query)}` : "/", replace);

    draw();
    scrollTo(0, 0);
  }

  /**
   * Something was typed. In a post, mark the words as they are. In a list, search
   * at once after a space and otherwise after a pause.
   */
  function changed(event) {
    clearTimeout(timer);
    if (event.isComposing) return;
    if (inPost()) {
      go(
        (input.value.trim() ? `?q=${encodeURIComponent(input.value)}` : location.pathname) +
          location.hash,
        true,
      );
      findHere("best");
      return;
    }

    typed = performance.now();
    if (event.data?.endsWith(" ")) {
      typed = -Infinity;
      submit();
    } else if (!input.value || !delay) {
      submit();
    } else {
      timer = setTimeout(submit, delay);
    }
  }

  input.addEventListener("input", changed);
  input.addEventListener("compositionend", () => changed({}));

  // In a post, Enter goes to the next match and the button searches everything.
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    typed = -Infinity;
    if (inPost()) step(event.shiftKey ? -1 : 1);
    else if (input.value.trim() !== submitted) submit();
    else main.querySelector("h2 a")?.focus();
  });

  // A slash goes to the search box.
  addEventListener("keydown", event => {
    if (
      event.key !== "/" ||
      event.target.closest("input, textarea") ||
      event.metaKey ||
      event.ctrlKey
    ) {
      return;
    }
    event.preventDefault();
    input.select();
  });

  // A snippet opens the post at that passage. It can have links of its own.
  function openSnippet(event) {
    const box = event.target.closest(".snippet");
    // The start of a post opens the post, as its title does.
    const href = box?.dataset.href ?? box?.closest("article").querySelector("h2 a")?.href;
    if (!href || event.target.closest("a") || (event.type === "click" && String(getSelection()))) {
      return;
    }

    event.preventDefault();
    if (event.metaKey || event.ctrlKey || event.button === 1) window.open(href);
    else location.href = href;
  }

  main.addEventListener("click", event => {
    // The button after the first few folders opens the pane for the rest.
    if (event.target.closest(".folders button")) openPane(true).then(() => pane.focus());
    else openSnippet(event);
  });

  // The middle button opens a new tab.
  main.addEventListener("auxclick", event => {
    if (event.button === 1) openSnippet(event);
  });

  main.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.matches(".snippet")) openSnippet(event);
  });

  // ---- Links. Files and unknown addresses go to the server, as does everything
  // in browsers without this API, where each page starts afresh.
  globalThis.navigation?.addEventListener("navigate", event => {
    const url = new URL(event.destination.url);
    if (
      quiet ||
      !views ||
      !event.canIntercept ||
      event.hashChange ||
      event.downloadRequest !== null ||
      event.navigationType === "reload"
    ) {
      return;
    }
    if (url.origin !== location.origin || !site.route(url)) return;

    // Going back keeps the place, and find.js scrolls to a passage.
    const back = event.navigationType === "traverse";
    const passage = url.searchParams.has("at") && !back;
    event.intercept({
      scroll: passage ? "manual" : "after-transition",
      async handler() {
        clearTimeout(timer);
        input.value = submitted = words();
        await draw({ back });
      },
    });
  });
  if (!globalThis.navigation) addEventListener("popstate", () => location.reload());

  // ---- Start.
  const back = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
  try {
    if (sessionStorage.getItem("tree") && matchMedia("(min-width: 900px)").matches) openPane(true);
  } catch {}
  if (words()) input.value = words();

  // If the server sent a complete page, only add to it.
  let first;
  if (!site.drawn) {
    first = draw({ back });
  } else if (inPost()) {
    first = words() && findHere(parameter("at") && !back ? "best" : "top");
    if (site.eager()) open();
  } else {
    first = draw({ back, more: true });
  }

  return Promise.resolve(first).then(() => {
    if (!site.drawn && location.hash && !words()) {
      document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    }
    performance.mark("site-ready");
  });
}
