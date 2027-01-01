// node browser-check.mjs <built folder>
// Compare every page as the build wrote it with the same page drawn by the
// browser, check its links, then try search, history, themes and no JavaScript.
// Run `npx playwright install chromium` once first.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";

const [built] = process.argv.slice(2), server = await serve(built, 0), home = `http://localhost:${server.address().port}`;
const pages = [...fs.readFileSync(path.join(built, "sitemap.xml"), "utf8").matchAll(/<loc>https?:\/\/[^/]+([^<]*)/g)].map(m => m[1]);
const long = pages.find(u => u.includes("performance-tuning")) ?? pages[0];
const browser = await chromium.launch(), errors = [];
const open = async (options = {}) => {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 }, ...options })).newPage();
  page.on("pageerror", e => errors.push(`${page.url()} ${e.message}`));
  return page;
};
const ready = page => page.waitForFunction(() => performance.getEntriesByName("site-ready").length);
const fetched = page => page.evaluate(() => performance.getEntriesByType("resource").some(r => r.name.endsWith("/blog.zip")));
try {
  const page = await open(), missing = new Set();
  await page.goto(home);
  await ready(page);
  await page.evaluate(() => { window.same = true; });
  for (const url of pages) {
    const found = await page.evaluate(async url => {
      const doc = new DOMParser().parseFromString(await (await fetch(url)).text(), "text/html"), main = doc.querySelector("main");
      // Scrolling takes the place of links to more pages.
      if (doc.body.className === "list") doc.querySelector(".pager")?.remove();
      if (url !== location.pathname) await navigation.navigate(url).finished;
      const clean = html => html.replace(/ (style|class)=""/g, "");
      const built = clean(main.innerHTML.trim()), drawn = clean(document.querySelector("main").innerHTML.trim());
      return { same: (doc.body.className === "list" ? drawn.startsWith(built) : drawn === built) && document.title === doc.title && document.body.className === doc.body.className,
        anchors: [...document.querySelectorAll("main a[href^='#']")].map(a => a.hash).filter(h => !document.getElementById(decodeURIComponent(h.slice(1)))),
        links: [...document.querySelectorAll("main a[href], main img, main source, main video[src]")].map(e => e.href || e.src)
          .filter(u => u.startsWith(location.origin)).map(u => decodeURIComponent(new URL(u).pathname)) };
    }, url);
    assert.ok(found.same, `${url} differs from the built page`);
    assert.deepEqual(found.anchors, [], url);
    for (const link of found.links) {
      const file = path.join(built, link);
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() && !fs.existsSync(path.join(file, "index.html"))) missing.add(`${url}: ${link}`);
    }
  }
  assert.ok(await page.evaluate(() => window.same), "following links should not reload the page");
  console.log(`${pages.length} pages match. Broken links:\n  ${[...missing].join("\n  ") || "none"}`);

  // Search everything, open a result at its best match, and go back.
  await page.goto(home);
  await ready(page);
  await page.keyboard.press("/");
  await page.keyboard.type("best time");
  assert.ok(page.url().endsWith("/?q=best%20time"));
  await page.evaluate(() => scrollTo(0, 500));
  const results = await page.locator("main h2").allTextContents();
  const link = page.locator("main article").nth(2).locator(".snippet").first();
  await link.click();
  await page.waitForFunction(() => document.querySelector("output").value);
  assert.ok(await page.evaluate(() => {
    const { top } = [...CSS.highlights.get("current")][0].getBoundingClientRect();
    return CSS.highlights.get("match").size > 1 && top > 0 && top < innerHeight;
  }));
  await page.goBack();
  await page.waitForFunction(() => document.body.className === "list" && scrollY > 300);
  assert.equal(await page.inputValue("input"), "best time");
  assert.deepEqual((await page.locator("main h2").allTextContents()).slice(0, results.length), results);

  // Every post is on the home page, a batch at a time.
  await page.goto(home);
  await ready(page);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(() => document.querySelectorAll("main article").length > 40);

  // One post on its own does not fetch the blog. Search it, then everything.
  const one = await open();
  await one.goto(home + long);
  await one.waitForTimeout(300);
  await one.locator("input").fill("span byte");
  await one.waitForFunction(() => /^\d+ of \d+$/.test(document.querySelector("output").value));
  const first = await one.evaluate(() => [scrollY, document.querySelector("output").value]);
  await one.keyboard.press("Enter");
  await one.waitForFunction(before => document.querySelector("output").value !== before, first[1]);
  assert.ok(first[0] > 0 && !(await fetched(one)));
  await one.reload();
  await one.waitForFunction(() => scrollY > 0 && document.querySelector("output").value);
  await one.getByRole("button", { name: "Search all posts" }).click();
  await one.waitForFunction(() => document.querySelector("[role=status]"));
  assert.ok(one.url().endsWith("/?q=span+byte") && await one.locator("main h2").count() > 1);
  // The next page fetches it after following a link from a post.
  const two = await open();
  await two.goto(home + long);
  await two.locator("[rel=next]").click();
  await ready(two);

  // The folder pane starts closed. In one post it has the top level, and fetches the
  // blog for the rest. Then it stays open and marks each page.
  const three = await open(), marked = () => three.waitForFunction(() => document.querySelector("#tree [aria-current]")?.getAttribute("href") === location.pathname);
  await three.goto(home + "/retire-early/");
  assert.ok(!(await three.locator("#tree").isVisible()) && await three.locator("#tree a").count() === 5);
  assert.ok(!(await fetched(three)));
  await three.locator("#folders").click();
  await marked();
  assert.ok(await three.locator("#tree").getByText("How We Budget", { exact: true }).isVisible());
  await three.locator("#tree").getByText("About", { exact: true }).click();
  await three.waitForFunction(() => location.pathname === "/about/" && document.querySelector("h1").textContent === "About");
  await marked();
  await three.locator('#tree details[data-folder="Gaming/"] summary').click({ position: { x: 8, y: 12 } });
  await three.locator("#tree").getByText("Return to SimTower").waitFor();
  await three.reload();
  await marked();
  // On a phone it closes once a link is used.
  await three.setViewportSize({ width: 390, height: 800 });
  await three.locator("#tree").getByText("Finance", { exact: true }).click();
  await three.waitForFunction(() => location.pathname === "/finance/" && document.querySelector("#tree").hidden);
  assert.ok(await three.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await three.locator(".opening").first().click({ position: { x: 5, y: 5 } });
  await three.waitForFunction(() => document.body.className === "post");

  // Themes last, and email works.
  const scheme = () => two.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await scheme();
  await two.locator("#theme").click();
  const dark = await scheme();
  await two.reload();
  assert.ok(light !== dark && await scheme() === dark);
  assert.match(await two.locator("#email").evaluate(a => a.href), /^mailto:\w+@\w+\.com$/);

  const plain = await open({ javaScriptEnabled: false });
  await plain.goto(home + long);
  assert.ok(await plain.locator("main h1").isVisible() && !(await plain.locator("input").isVisible()) && await plain.locator("#tree a").first().isVisible());
  await plain.locator("[rel=next]").click();
  assert.ok(await plain.locator("main h1").isVisible());
  assert.equal((await plain.goto(home + "/no-such-page/")).status(), 404);
  assert.deepEqual(errors, []);

  // A slow phone connection with an empty cache.
  for (const url of ["/", long]) {
    const slow = await open(), cdp = await slow.context().newCDPSession(slow);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: 2e5, uploadThroughput: 1e5 });
    await slow.goto(home + url);
    if (url === "/") await ready(slow);
    await slow.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length);
    const [paint, all, bytes] = await slow.evaluate(() => [performance.getEntriesByName("first-contentful-paint")[0]?.startTime, performance.getEntriesByName("site-ready")[0]?.startTime,
      [...performance.getEntriesByType("resource"), performance.getEntriesByType("navigation")[0]].filter(r => !/\.(png|jpe?g|webp|ico|svg)$/.test(r.name)).reduce((n, r) => n + r.encodedBodySize, 0)]);
    console.log(`1.6 Mbps, 300 ms: ${url} shown in ${paint?.toFixed(0)} ms${all ? `, blog ready in ${all.toFixed(0)} ms` : ""}, ${bytes} bytes without images`);
  }
} finally {
  await browser.close();
  server.close();
}
