// On every page. The rest loads only when it is needed.
const root = document.documentElement, form = document.forms[0], input = form.q, status = form.querySelector("output");
const inPost = () => document.body.classList.contains("post");
const words = () => new URLSearchParams(location.search).get("q") ?? "";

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
// Kept out of the HTML, where scrapers look.
document.querySelector("#email").href = ["mail", "to:", "scottlo", "@", "out", "look", ".", "com"].join("");

let loading;
const blog = () => loading ??= import("./blog.js").then(async m => { await m.ready; return m; });
export async function findHere(options) {
  const query = words();
  input.value = query;
  if (!query && !status.value) return;
  const { find } = await import("./find.js"), result = find(query, options);
  status.value = query.trim() ? result : "";
}

input.addEventListener("input", async () => {
  if (!inPost()) return (await blog()).search(input.value);
  history.replaceState(history.state, "", (input.value.trim() ? `?q=${encodeURIComponent(input.value)}` : location.pathname) + location.hash);
  findHere();
});
// In a post, Enter goes to the next match and the button searches every post.
input.addEventListener("keydown", async event => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  if (!inPost()) document.querySelector("main h2 a")?.focus();
  else if (words()) status.value = (await import("./find.js")).step(event.shiftKey ? -1 : 1);
});
addEventListener("keydown", event => {
  if (event.key !== "/" || event.target.closest("input, textarea") || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  input.select();
});

if (inPost()) findHere();
else if (words()) input.value = words();
// Someone who opens one post does not need the whole blog, but someone who came
// from another page here probably does.
if (!inPost() || document.referrer.startsWith(location.origin + "/")) blog();
