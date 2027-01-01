// A blog, searched without an index. All of it is in one compressed file, which loads when it is first
// needed. shared/app.js has the search box, results and links.
import { start } from "./shared/app.js";

const site = {
  labels: { post: "Search this post", list: "Search all posts" },
  drawn: true,
  // Someone who opens one post does not need the whole blog, but someone who
  // came from another page here probably does.
  eager: () => document.referrer.startsWith(location.origin + "/"),
  prepare: () => undefined,
  // The rest of what start() needs is in blog.js.
  async open() {
    Object.assign(site, await (await import("./blog.js")).open());
  },
};
start(site);
