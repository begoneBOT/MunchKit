// Test the portable study file between two isolated sites in desktop Chrome.
// A second HTML file can supply the real mirror. All network requests are blocked.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const repo = process.cwd();
const out = await mkdtemp(join(tmpdir(), "munchkit-study-transfer-"));
console.log("Study transfer evidence in", out);
const sites = [
  "https://begonebot.github.io/MunchKit/",
  "https://munchai.com/kit/",
];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const html = await readFile(join(repo, "docs/index.html"));
const build = sha(html);
const mirrorPath = process.argv[2];
const mirror = mirrorPath ? await readFile(mirrorPath) : html;
if (mirrorPath) {
  const expected = html
    .toString()
    .replaceAll('content="' + sites[0], 'content="' + sites[1]);
  const normalized = mirror
    .toString()
    .replace("<!--email_off-->", "")
    .replace("<!--/email_off-->", "");
  assert.ok(
    normalized === expected && expected !== html.toString(),
    "Only the link addresses and the mirror's credit markers may differ",
  );
}
const at = (url) => (url === sites[1] ? mirror : html);
const report = {
  offline: true,
  liveSitesContacted: false,
  build,
  mirrorBuild: sha(mirror),
  htmlBytes: html.length,
  served: [],
  unexpectedRequests: [],
  pageErrors: [],
  screenshots: [],
};
const browser = await chromium.launch({
  channel: process.env.MK_CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  report.browser = browser.version();
  const context = await browser.newContext({
    offline: true,
    permissions: [],
    acceptDownloads: true,
    serviceWorkers: "block",
    viewport: { width: 1440, height: 980 },
    timezoneId: "America/Phoenix",
  });
  context.setDefaultTimeout(18000);
  context.on("page", (page) =>
    page.on("pageerror", (error) => report.pageErrors.push(error.message)),
  );
  await context.route("**/*", async (route) => {
    const req = route.request();
    if (
      req.resourceType() === "document" &&
      req.method() === "GET" &&
      sites.includes(req.url())
    ) {
      report.served.push(req.url());
      return route.fulfill({
        body: at(req.url()),
        contentType: "text/html; charset=utf-8",
        headers: { "cache-control": "no-store" },
      });
    }
    report.unexpectedRequests.push(req.url());
    return route.abort();
  });
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const click = (p, name) => button(p, name).click();
  const saved = (p) =>
    p.getByText("Saved in this browser", { exact: true }).waitFor();
  const field = (p, name) => p.getByLabel(name, { exact: true });
  const names = (p) => p.locator(".set-link b").allTextContents();
  const photo = async (p, file) => {
    await p.screenshot({ path: join(out, file), animations: "disabled" });
    report.screenshots.push({ file, url: p.url() });
  };
  async function load(p, site, again = false) {
    const response = again ? await p.reload() : await p.goto(site);
    assert.equal(sha(await response.body()), sha(at(site)));
    assert.equal(await p.evaluate(() => navigator.onLine), false);
    await p.evaluate(() => document.fonts.ready);
    if (!again)
      await p
        .locator(".open b")
        .filter({ hasText: /^MunchRecall$/ })
        .click();
    await p.locator("dialog[open] .study-space:not([inert])").waitFor();
    assert.equal(p.url(), site + "#munchrecall");
    if (again) await saved(p);
    else {
      await button(p, "Try 6 cards").waitFor();
      assert.deepEqual(await names(p), []);
    }
  }
  async function grade(p, position, expected, correct) {
    assert.equal(await p.locator(".sr-counter").textContent(), position);
    await click(p, "Show answer");
    const answer = await p.locator(".sr-face .sr-short").last().textContent();
    assert.equal(answer, expected);
    await click(p, correct ? "Got it" : "Missed it");
    return answer;
  }
  async function stats(p, expected) {
    await p.locator(".sr-stats").waitFor();
    await saved(p);
    const actual = await p.locator(".sr-stats b").allTextContents();
    assert.deepEqual(actual, expected);
    return actual;
  }
  async function download(p, file) {
    await saved(p);
    const [d] = await Promise.all([
      p.waitForEvent("download"),
      click(p, "Save set"),
    ]);
    assert.equal(d.suggestedFilename(), "MunchRecall.json");
    assert.equal(await d.failure(), null);
    await d.saveAs(join(out, file));
    return readFile(join(out, file));
  }
  const src = await context.newPage();
  await load(src, sites[0]);
  await click(src, "Try 6 cards");
  await field(src, "Class").fill("CS 101");
  await click(src, "Flashcards");
  await field(src, "Shuffle").uncheck();
  await click(src, "Start studying");
  const answers = [
    "Queue",
    "Stack",
    "8",
    "10",
    "Binary search",
    "Central processing unit",
  ];
  const grades = [true, false, true, true, false, true];
  for (let i = 0; i < answers.length; i++)
    await grade(src, i + 1 + " / 6", answers[i], grades[i]);
  const initial = ["4 / 6", "0", "2"],
    recovered = ["4 / 6", "2", "0"];
  report.original = await stats(src, initial);
  const original = await download(src, "MunchRecall.json");
  const deck = JSON.parse(original);
  assert.equal(deck.format, "munchkit-study");
  assert.equal(deck.subject, "CS 101");
  assert.deepEqual(
    deck.cards.map((c) => c.back),
    answers,
  );
  assert.deepEqual(deck.round.answers, grades);
  assert.deepEqual(deck.firstMisses, [1, 4]);
  assert.match(deck.reviewOn, /^\d{4}-\d{2}-\d{2}$/);
  report.exportSha256 = sha(original);
  report.scheduledDay = deck.reviewOn;
  await photo(src, "01-github-original.png");

  const dst = await context.newPage();
  await load(dst, sites[1]);
  report.destinationInitiallyEmpty = true;
  // Protect an existing destination set while importing into a new entry.
  await click(dst, "Try 6 cards");
  const other = "Separate practice set";
  await field(dst, "Set name").fill(other);
  await saved(dst);
  await click(dst, "New set");
  await click(dst, "Open file");
  const [chooser] = await Promise.all([
    dst.waitForEvent("filechooser"),
    dst.locator(".recall input[type=file]").click(),
  ]);
  await chooser.setFiles(join(out, "MunchRecall.json"));
  report.imported = await stats(dst, initial);
  assert.deepEqual((await names(dst)).sort(), [other, deck.title].sort());
  await photo(dst, "02-munchai-imported.png");
  await load(dst, sites[1], true);
  assert.equal(await field(dst, "Class").inputValue(), "CS 101");
  const copy = await download(dst, "imported-after-reload.json");
  assert.deepEqual(JSON.parse(copy), deck);
  assert.equal(sha(copy), sha(original));
  report.importAfterReloadSha256 = sha(copy);
  await click(dst, "Results");
  await stats(dst, initial);
  await click(dst, "Review first misses");
  report.reviewed = [await grade(dst, "1 / 2", "Stack", true)];
  await saved(dst);
  await load(dst, sites[1], true);
  await dst.getByText("1 of 2 answered", { exact: true }).waitFor();
  await photo(dst, "03-munchai-resume.png");
  await click(dst, "Resume");
  report.reviewed.push(await grade(dst, "2 / 2", "Binary search", true));
  report.corrected = await stats(dst, recovered);
  await load(dst, sites[1], true);
  await click(dst, "Results");
  report.correctedAfterReload = await stats(dst, recovered);
  const corrected = JSON.parse(
    await download(dst, "corrected-after-reload.json"),
  );
  assert.deepEqual(corrected.firstMisses, [1, 4]);
  assert.deepEqual(corrected.round.order, [1, 4]);
  assert.deepEqual(corrected.round.answers, [true, true]);
  assert.equal(corrected.reviewOn, deck.reviewOn);
  await photo(dst, "04-munchai-recovered.png");
  assert.deepEqual((await names(dst)).sort(), [other, deck.title].sort());
  await dst.locator(".set-link").filter({ hasText: other }).click();
  await saved(dst);
  assert.equal(await field(dst, "Set name").inputValue(), other);
  assert.ok(await button(dst, "Start studying").isVisible());
  report.destinationUnrelatedSetPreserved = true;

  await src.bringToFront();
  await load(src, sites[0], true);
  assert.deepEqual(await names(src), [deck.title]);
  await click(src, "Results");
  report.sourceAfterTransfer = await stats(src, initial);
  const final = await download(src, "source-after-transfer.json");
  assert.ok(
    final.equals(original),
    "Original site's data changed after destination review",
  );
  report.sourceAfterTransferSha256 = sha(final);
  await photo(src, "05-github-unchanged.png");
  assert.deepEqual(report.unexpectedRequests, []);
  assert.deepEqual(report.pageErrors, []);
  if (mirrorPath) assert.ok((await readFile(mirrorPath)).equals(mirror));
  assert.equal(
    sha(await readFile(join(repo, "docs/index.html"))),
    build,
    "Build changed during test",
  );
  report.passed = true;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  await writeFile(
    join(out, "report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
