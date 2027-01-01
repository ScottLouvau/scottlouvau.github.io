// The blog, searched without an index. All of it is in one ZIP, which loads when
// it is first needed. shared/app.js has the search box, results and links.
import { start } from "./shared/app.js";

// Kept out of the HTML, where scrapers look.
document.querySelector("#email").href = ["mail", "to:", "scottlo", "@", "out", "look", ".", "com"].join("");

const site = {
  labels: { post: "Search this post", list: "Search all posts" },
  drawn: true,
  // Someone who opens one post does not need the whole blog, but someone who
  // came from another page here probably does.
  eager: () => document.referrer.startsWith(location.origin + "/"),
  prepare: () => undefined,
  // The rest of what start() needs is in blog.js.
  async open() { Object.assign(site, await (await import("./blog.js")).open()); },
};
start(site);
