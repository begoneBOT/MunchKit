// Exercise IndexedDB with two real tabs on one disposable origin. Requests
// for the document are satisfied from disk. No actual network is allowed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkStudyRecovery(browser) {
  const ctx = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    serviceWorkers: "block",
    viewport: { width: 1360, height: 860 },
  });
  // Firefox refuses an offline HTTPS navigation before Playwright can
  // fulfill the mock route. Exercise the downloaded file on that engine.
  const url =
    browser.browserType().name() === "firefox"
      ? pathToFileURL(resolve("docs/index.html")).href
      : "https://study.invalid/toolbox/";
  const errors = [];
  ctx.setDefaultTimeout(12000);
  await ctx.route("**/*", (route) => {
    if (
      route.request().url() === url &&
      route.request().resourceType() === "document"
    )
      return route.fulfill({
        path: resolve("docs/index.html"),
        contentType: "text/html",
      });
    errors.push(route.request().resourceType());
    return route.abort();
  });
  async function tab() {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "#munchrecall");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const field = (name) => page.getByLabel(name, { exact: true });
    const save = () =>
      page.getByText("Saved in this browser", { exact: true }).waitFor();
    async function backup(name) {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        click(name),
      ]);
      const bytes = await readFile(await file.path());
      await file.delete();
      return bytes;
    }
    return { page, click, field, save, backup };
  }
  try {
    const first = await tab();
    await first.click("Quizlet");
    await first.field("Quizlet export").fill("zero\t0\none\t1\ntwo\t2");
    await first.click("Import set");
    await first.field("Class").fill("Numbers");
    await first.field("Set name").fill("Counting");
    await first.click("Written");
    await first.click("Start studying");
    await first.field("Your answer").fill("0");
    await first.click("Check answer");
    await first.click("Next card");
    await first.save();

    const second = await tab();
    await second.click("Resume");
    await first.click("‹ Study set");
    await first.field("Set name").fill("Newer name");
    await first.save();
    const unfinished = "unsent synthetic response";
    await second.field("Your answer").fill(unfinished);
    await second.page.locator(".sr-save.warning").waitFor();
    const recovery = await second.backup("Download private recovery");
    const normal = await second.backup("Save set");
    assert.ok(!normal.includes(unfinished));
    const parsed = JSON.parse(recovery.toString());
    assert.equal(parsed.progress.deck.round.pendingAnswer, unfinished);
    assert.deepEqual(parsed.progress.deck.round.answers, [true]);
    await second.click("Keep as new set");
    await second.save();
    await second.page.reload();
    await second.click("Resume");
    assert.equal(await second.field("Your answer").inputValue(), unfinished);
    const sets = second.page.locator(".set-list .set-link b");
    assert.deepEqual(await sets.allTextContents(), [
      "Newer name",
      "Counting (copy)",
    ]);
    await second.click("New set");
    await second.click("Open file");
    await second.page.locator(".recall input[type=file]").setInputFiles({
      name: "MunchRecall-private.json",
      mimeType: "application/json",
      buffer: recovery,
    });
    await second.save();
    assert.equal(await second.field("Your answer").inputValue(), unfinished);
    assert.equal(await sets.count(), 3);
    await second.page.locator("#close").click();
    const offline = await second.page.waitForFunction(
      () => !document.querySelector("#work>*"),
    );
    await offline.dispose();
    const [download] = await Promise.all([
      second.page.waitForEvent("download"),
      second.page.locator("#offline").click(),
    ]);
    const copy = await readFile(await download.path());
    await download.delete();
    for (const value of [unfinished, "Newer name", "Counting (copy)"])
      assert.ok(!copy.includes(value));
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}
