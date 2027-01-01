// The pane with the folders and notes, beside the page or above it if there is no room.
// app.js loads this when it is first opened.

/**
 * `open()` loads what `site` needs, `page()` is what the address shows, if that is one
 * place, and `remember(shown)` keeps it for the next page.
 */
export function start({ site, open, page, remember }) {
  const tree = document.querySelector("#tree");
  const toggle = document.querySelector("#folders");
  const footer = document.querySelector("footer");

  // Whether the tree fits beside the page. style.css uses the same width.
  const wide = matchMedia("(min-width: 900px)");
  let ready = false;

  /** Add what is in a folder, when it is first opened. */
  function fill(details) {
    if (details.children.length === 1) {
      details.insertAdjacentHTML("beforeend", site.branch(details.dataset.folder));
    }
  }

  /** Mark the page being shown, and open the folders it is in. */
  function follow() {
    if (tree.hidden || !ready) return;
    tree.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const { url, folder } = page() ?? {};
    if (!url) return;

    // Open the folders on the way down.
    for (let i = folder.indexOf("/"); i >= 0; i = folder.indexOf("/", i + 1)) {
      const path = CSS.escape(folder.slice(0, i + 1));
      const details = tree.querySelector(`details[data-folder="${path}"]`);
      fill(details);
      details.open = true;
    }

    const link = [...tree.querySelectorAll("li a")].find(a => a.getAttribute("href") === url);
    if (!link) return;
    link.setAttribute("aria-current", "page");
    link.scrollIntoView({ block: "nearest" });
  }

  async function show(shown) {
    tree.hidden = !shown;
    toggle.setAttribute("aria-expanded", shown);
    remember(shown);
    // A list that grows keeps the footer out of reach, so it comes along.
    if (footer) (shown ? tree : document.body).append(footer);
    if (!shown) return;

    // The page can have the top level already.
    try {
      await open();
    } catch {
      return; // Those links still work.
    }
    if (!tree.querySelector("ul")) tree.insertAdjacentHTML("afterbegin", site.branch(""));
    ready = true;
    follow();
  }

  // This event does not bubble.
  tree.addEventListener(
    "toggle",
    async ({ target }) => {
      if (!target.open) return;
      try {
        await open();
        fill(target);
      } catch {
        if (target.children.length > 1) return;
        target.insertAdjacentHTML("beforeend", '<p class="error">Could not load this folder.</p>');
      }
    },
    true,
  );

  // Without room beside the page, close the tree once a link is used.
  tree.addEventListener("click", event => {
    if (event.target.closest("a") && !wide.matches) show(false);
  });

  /** Go to the page that is marked. */
  function focus() {
    if (!wide.matches) scrollTo(0, 0);
    tree.querySelector("[aria-current]")?.focus({ preventScroll: true });
  }

  return { show, follow, focus };
}
