// node browser-check.mjs <content folder> <built folder>
// Visit every page in Chromium, check its links, then try search and history.
// Run `npx playwright install chromium` once first.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { load } from "./build.mjs";
import { serve } from "./serve.mjs";
import { route } from "./src/site.js";

const [content, built] = process.argv.slice(2), posts = load(content);
const server = await serve(built, 0), home = `http://localhost:${server.address().port}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1040, height: 900 } }), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const open = async url => {
    await page.goto(home + url);
    await page.waitForFunction(() => document.querySelector("#stats").textContent);
  };
  await open("/");
  const missing = new Set();
  for (const p of posts) {
    await page.evaluate(url => { history.pushState(null, "", url); dispatchEvent(new PopStateEvent("popstate")); }, p.url);
    const found = await page.evaluate(() => ({
      title: document.querySelector("h1").textContent,
      refs: [...document.querySelectorAll("a[data-ref]")].map(a => a.dataset.ref),
      anchors: [...document.querySelectorAll("main a[href^='#']")].map(a => a.hash)
        .filter(h => !document.getElementById(decodeURIComponent(h.slice(1)))),
      links: [...document.querySelectorAll("main a[href], main img, main source")].map(e => e.href || e.src)
        .filter(u => u.startsWith(location.origin)).map(u => new URL(u).pathname),
    }));
    assert.equal(found.title, p.title);
    assert.deepEqual([found.refs, found.anchors], [[], []], p.path);
    for (const url of found.links) {
      if (!route(posts, url) && !fs.existsSync(path.join(built, decodeURIComponent(url)))) missing.add(`${p.path}: ${url}`);
    }
  }
  console.log(`${posts.length} pages. Links to files outside the build:\n  ${[...missing].join("\n  ")}`);

  await open("/");
  await page.evaluate(() => scrollTo(0, 900));
  await page.waitForTimeout(200);
  await page.locator(".entry h2 a").nth(8).click();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.goBack();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => scrollY), 900);
  await page.keyboard.press("/");
  await page.keyboard.type("steam deck");
  assert.ok(page.url().endsWith("/?q=steam%20deck"));
  const titles = () => page.locator(".entry > h2").allTextContents(), regex = await titles();
  assert.ok(regex.length);
  await page.getByRole("button", { name: "regex" }).click();
  assert.deepEqual(await titles(), regex);
  await page.locator(".jump").first().click();
  await page.waitForTimeout(100);
  assert.ok(await page.evaluate(() => { const r = document.querySelector(".found").getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; }));
  await page.goBack();
  assert.equal(await page.inputValue("#query"), "steam deck");
  await open("/no-such-page/");
  assert.equal(await page.textContent("h1"), "404");
  assert.deepEqual(errors, []);

  // A slow phone connection with an empty cache.
  const slow = await browser.newContext(), tab = await slow.newPage(), cdp = await slow.newCDPSession(tab);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: 2e5, uploadThroughput: 1e5 });
  await tab.addInitScript(() => new MutationObserver(() => {
    if (document.querySelector("main article")) window.first ??= performance.now();
    if (document.querySelector("#stats")?.textContent) window.all ??= performance.now();
  }).observe(document, { childList: true, subtree: true }));
  await tab.goto(home);
  await tab.waitForFunction(() => window.first && window.all);
  console.log(await tab.evaluate(() => `1.6 Mbps, 300 ms: home page in ${first.toFixed(0)} ms, everything in ${all.toFixed(0)} ms`));
} finally {
  await browser.close();
  server.close();
}
