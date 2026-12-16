// Resize each *open* tool, including a split window, without resetting it.
// Check hits after scrolling. Scrollable tables/panels are allowed, but their
// controls must still come into reach. No downloads or devices required.
import { chromium, firefox, webkit } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import catalog from "../tests/catalog.json" with { type: "json" };
import { trace } from "./audit-trace.mjs";

const engine = process.env.AUDIT_ENGINE || "chromium";
const selected = { chromium, firefox, webkit }[engine];
const sizes = (
  process.env.AUDIT_SIZES ||
  "1920x1080,1280x720,1001x700,900x620,761x540,720x480,640x400,520x400,1366x768"
)
  .split(",")
  .map((s) => s.split("x").map(Number));
const browser = await selected.launch(
  selected === chromium
    ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
    : {},
);
const errors = [],
  checked = [];
const asViewport = ([width, height]) => ({ width, height });

async function measure(home) {
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  const scope = home ? document.body : document.querySelector("dialog");
  const failures = [];
  const issues = new Map();
  const add = (key, value) => {
    if (!issues.has(key)) issues.set(key, new Set());
    issues.get(key).add(value);
  };
  const name = (el) =>
    el
      ? el.id ||
        el.getAttribute("aria-label") ||
        el.name ||
        el.title ||
        el.textContent.trim().replace(/\s+/g, " ").slice(0, 44) ||
        el.tagName
      : "outside window";
  const boxes = home
    ? [
        document.documentElement,
        ...document.querySelectorAll("nav,.toolbar,#collections,#shelf"),
      ]
    : [scope, ...scope.querySelectorAll(".head,#work")];
  for (const box of boxes) {
    const extra = box.scrollWidth - box.clientWidth;
    if (extra > 2)
      add(
        "horizontal overflow",
        (box.id || box.className || box.tagName) + " +" + extra,
      );
  }
  let buttons = 0,
    controls = 0,
    points = 0;
  const selector =
    "button,a[download],input:not([type=hidden]),select,textarea,summary,[role=button]";
  for (const el of scope.querySelectorAll(selector)) {
    if (
      el.closest("[hidden],[inert],details:not([open]) > :not(summary)") ||
      el.matches(":disabled,[aria-disabled=true]") ||
      (home && el.closest("dialog"))
    )
      continue;
    if (
      !el.getClientRects().length ||
      getComputedStyle(el).visibility !== "visible"
    )
      continue;
    const isButton = el.matches("button,a,summary,[role=button]");
    if (isButton) buttons++;
    controls++;
    el.scrollIntoView({
      block: "center",
      inline: "center",
      behavior: "instant",
    });
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) {
      add("empty control", name(el));
      continue;
    }
    if (
      isButton &&
      (el.scrollWidth > el.clientWidth + 2 ||
        el.scrollHeight > el.clientHeight + 2)
    )
      add("clipped control", name(el));
    const inside = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      return !el.contains(hit) &&
        !(
          el.classList.contains("open") &&
          hit?.closest(".pin")?.closest(".card") === el.closest(".card")
        )
        ? name(hit)
        : "";
    };
    const test = (u, v) => inside(r.x + r.width * u, r.y + r.height * v);
    const center = test(0.5, 0.5);
    points++;
    if (center) add("center blocked", name(el) + " by " + center);
    if (isButton && r.width > 20 && r.height > 20) {
      for (const x of [0.17, 0.5, 0.83])
        for (const y of [0.2, 0.5, 0.8]) {
          if (x === 0.5 && y === 0.5) continue;
          const edge = test(x, y);
          points++;
          if (edge) add("edge blocked", name(el) + " by " + edge);
        }
    }
  }
  for (const [message, items] of issues)
    failures.push([message, [...items].slice(0, 5), items.size]);
  return { controls, buttons, points, failures };
}
try {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: "block",
    viewport: asViewport(sizes[0]),
    permissions: [],
    acceptDownloads: false,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/i.test(r.url())) errors.push("Unexpected network request");
  });
  if (process.env.AUDIT_TRACE) await trace(page);
  await page.goto(pathToFileURL(resolve("docs/index.html")).href);
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await page.locator(".open b").allTextContents(), catalog);
  async function visit(tool, i) {
    if (i >= 0) {
      const btn = page.locator(".open").nth(i);
      await btn.click();
      await page.waitForSelector("dialog[open] #work :is(input,textarea)", {
        state: "attached",
      });
      assert.equal(await page.locator("#title").textContent(), tool);
      if (tool === "MunchRecall")
        await page.locator(".recall button:visible").first().waitFor();
      // Controls inside a closed disclosure may still report layout boxes
      // in Chromium. Expand each settings group like a user before measuring.
      if (tool !== "Syscall table")
        for (const summary of await page
          .locator("#work details:not([open]) > summary")
          .all())
          if (await summary.isVisible()) await summary.click();
    }
    const counts = { controls: 0, buttons: 0, points: 0 },
      issues = [];
    for (const size of sizes) {
      await page.setViewportSize(asViewport(size));
      const row = await page.evaluate(measure, i < 0);
      for (const key of Object.keys(counts)) counts[key] += row[key];
      if (row.failures.length) issues.push([size, row.failures]);
    }
    if (i >= 0) {
      await page.locator("#close").click();
      await page.waitForFunction(() => !document.querySelector("#work>*"));
    }
    const result = { tool, sizes: sizes.length, ...counts, issues };
    console.log(JSON.stringify(result));
    checked.push(result);
  }
  const only = process.env.AUDIT_ONLY?.split(",").map(Number);
  if (!only || only.includes(0)) await visit("Home", -1);
  for (const [i, tool] of catalog.entries())
    if (!only || only.includes(i + 1)) await visit(tool, i);
  await context.close();
  const failed = checked.filter((r) => r.issues.length).map((r) => r.tool);
  console.log(
    JSON.stringify({ engine, sizes, visits: checked.length, failed, errors }),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
} finally {
  await browser.close();
}
