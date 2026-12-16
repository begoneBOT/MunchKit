// npm run test:browser. Use ephemeral, offline browser contexts and synthetic
// data only. Temporary test downloads stay inside the disposable profiles.
import { checkCalculator } from "./browser-calc.mjs";
import { checkDownloadRouting } from "./browser-downloads.mjs";
import { checkStudyRecovery } from "./browser-study.mjs";
import { chromium, webkit, firefox } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { unzipSync, strFromU8 } from "fflate";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import catalog from "../tests/catalog.json" with { type: "json" };

const pdf = await PDFDocument.create();
pdf.addPage([250, 180]).drawText("Sample file", { x: 18, y: 90 });
const sample = Buffer.from(await pdf.save());
// Make the PDF large enough to test an actual size constraint.
const padded = Buffer.concat([sample, Buffer.alloc(130000, 32)]);
const file = (name, buffer, mimeType = "application/octet-stream") => ({
  name,
  buffer,
  mimeType,
});
const asPDF = (bytes = sample) =>
  file("Private-test.pdf", bytes, "application/pdf");
const url = pathToFileURL(resolve("docs/index.html")).href;
const readDownload = async (page, action) => {
  const [d] = await Promise.all([page.waitForEvent("download"), action()]);
  const result = await readFile(await d.path());
  await d.delete();
  return result;
};
const engines = { chromium, webkit, firefox };
const selected = (process.env.MK_BROWSERS ?? "chromium,webkit")
  .split(",")
  .map((key) => {
    if (!Object.hasOwn(engines, key))
      throw Error("Choose chromium, webkit or firefox in MK_BROWSERS.");
    return engines[key];
  });
for (const engine of selected) {
  const browser = await engine.launch(
    engine === chromium
      ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
      : {},
  );
  try {
    const label = engine.name();
    await checkStudyRecovery(browser);
    console.log(
      label,
      "MunchRecall two-tab recovery, reload, grade history and private export OK.",
    );
    const ctx = await browser.newContext({
      offline: true,
      viewport: { width: 1280, height: 880 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const issues = [];
    page.on("pageerror", (e) => issues.push(e.message.slice(0, 160)));
    page.on("console", (m) => {
      if (m.type() === "error") issues.push(m.text().slice(0, 160));
    });
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) issues.push("Attempted network access");
    });
    const $ = (x) => page.locator(x);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const open = async (phrase, title = phrase) => {
      if (await $("dialog").isVisible()) {
        await $("#close").click();
        await page.waitForFunction(() => !document.querySelector("#work>*"));
      }
      await $("#search").fill(phrase);
      await $("#search").press("Enter");
      assert.equal(await $("#title").textContent(), title, phrase);
    };
    const exportBytes = (name) => readDownload(page, () => click(name));
    const pick = (items) =>
      $('#work input[type="file"]:not([hidden])').first().setInputFiles(items);
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await $(".open b").allTextContents(), catalog);
    assert.ok(await $("html.dark").count());
    await $("#theme").click();
    assert.equal(await $("html.dark").count(), 0);
    await $("#theme").click();
    for (const width of [1280, 900]) {
      await page.setViewportSize({ width, height: 830 });
      const bad = await page.evaluate(async () => {
        const failed = [];
        const dialog = document.querySelector("dialog");
        const work = document.querySelector("#work");
        for (const btn of document.querySelectorAll(".open")) {
          btn.click();
          if (
            !dialog.open ||
            work.scrollWidth > work.clientWidth + 2 ||
            dialog.scrollWidth > dialog.clientWidth + 2 ||
            !work.querySelector("input,textarea") ||
            document.querySelector("#status.error")
          )
            failed.push(btn.querySelector("b").textContent);
          await new Promise((done) => {
            dialog.addEventListener("close", done, { once: true });
            dialog.close();
          });
        }
        return failed;
      });
      assert.deepEqual(bad, []);
    }
    const chooser = page.waitForEvent("filechooser");
    await $("#pick-files").click();
    await (await chooser).setFiles(asPDF());
    await $("#routes button[aria-expanded=false]").click();
    await click("PDF to images");
    assert.equal(await $("#routes").isVisible(), false);
    assert.equal(
      await $("#work input[type=file]")
        .first()
        .evaluate((el) => el.files[0].name),
      "Private-test.pdf",
    );
    await open("PDF to JPG", "PDF to images");
    await pick(asPDF());
    // Simulate a browser refusing an automatic download after rendering.
    // The same connected link must still work on a user click, repeatedly.
    await page.evaluate(() => {
      const target = document.querySelector("#save-result");
      target.addEventListener(
        "click",
        (event) => {
          if (!event.isTrusted) {
            event.preventDefault();
            target.dataset.prevented = "true";
          }
        },
        { once: true },
      );
    });
    await click("Download images");
    await page.waitForSelector("#save-result[data-prevented=true]:visible");
    const retry = () => readDownload(page, () => $("#save-result").click());
    const jpg = await retry();
    assert.deepEqual(await retry(), jpg);
    assert.equal(jpg.readUInt16BE(0), 0xffd8);
    await open("compress PDF to 100 KB", "Compress PDF");
    assert.equal(await $("#save-result").getAttribute("href"), null);
    await pick(asPDF(padded));
    const small = await exportBytes("Download smaller PDF");
    assert.ok(small.length <= 100000);
    assert.equal((await PDFDocument.load(small)).getPageCount(), 1);
    await open("Media converter");
    await pick(file("example.jpg", jpg, "image/jpeg"));
    await page
      .getByRole("combobox", { name: "Destination", exact: true })
      .selectOption("PNG");
    await click("Continue to Image converter");
    await page.waitForSelector("#work canvas:visible");
    assert.equal(await $("#work [name=export-as]").inputValue(), "PNG");
    assert.equal(
      (await exportBytes("Download image")).readUInt32BE(0),
      0x89504e47,
    );
    await checkDownloadRouting({ page, open, pick, click, exportBytes, jpg });
    await open("transform images", "Batch image converter");
    await pick([
      file("first.jpg", jpg, "image/jpeg"),
      file("second.jpg", jpg, "image/jpeg"),
    ]);
    await $("#work [name=rotate]").selectOption({ index: 1 });
    await $("#work [name=mirror]").selectOption("Horizontal");
    await $("#work [name=convert-to]").selectOption("PNG");
    await click("Preview first image");
    const size = await $("#work canvas:visible").evaluate((c) => [
      c.width,
      c.height,
    ]);
    const photos = Object.values(
      unzipSync(await exportBytes("Convert and save ZIP")),
    );
    assert.equal(photos.length, 2);
    for (const photo of photos) {
      const png = Buffer.from(photo);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size);
    }
    await open("CSV to Excel");
    await page
      .getByLabel("Or paste a table", { exact: true })
      .fill('id,student,calc\n001,"Doe, Jane",=4+5');
    const xlsx = await exportBytes("Download XLSX");
    assert.ok(
      !strFromU8(unzipSync(xlsx)["xl/worksheets/sheet1.xml"]).includes("<f>"),
    );
    await open("Excel to JSON", "Excel export");
    await pick(file("test.xlsx", xlsx));
    await click("Convert worksheet");
    await page.waitForFunction(
      () => document.querySelector("#work textarea[readonly]").value,
    );
    const data = JSON.parse(await $("#work textarea[readonly]").inputValue());
    assert.deepEqual(data[1], ["001", "Doe, Jane", "=4+5"]);
    await open("Batch rename");
    await pick([
      file("one.txt", Buffer.from("test")),
      file("two.txt", Buffer.from("test 2")),
    ]);
    const zip = await exportBytes("Download renamed ZIP");
    await open("ZIP extractor");
    await pick(file("test.zip", zip, "application/zip"));
    assert.equal((await exportBytes("Extract file")).toString(), "test");
    await open("GIF maker");
    await pick([
      file("photo.jpg", jpg, "image/jpeg"),
      file("photo2.jpg", jpg, "image/jpeg"),
    ]);
    const gif = await exportBytes("Export GIF");
    assert.equal(gif.toString("ascii", 0, 3), "GIF");
    await open("GIF frames");
    await pick(file("sequence.gif", gif, "image/gif"));
    assert.equal(
      Object.keys(unzipSync(await exportBytes("Download PNGs"))).length,
      2,
    );
    await checkCalculator({ page, open, click, exportBytes });
    console.log(
      label,
      "MunchCalc key targets, twelve apps, graph traces and delayed downloads OK.",
    );
    await open("Text encryption");
    const pass = "test-only-long-passphrase";
    const msg = "never-in-saved-html";
    const source = page.getByLabel("Message or MunchKit ciphertext", {
      exact: true,
    });
    await source.fill(msg);
    await page.getByLabel("Passphrase", { exact: true }).fill(pass);
    await page.getByLabel("Confirm passphrase", { exact: true }).fill(pass);
    await click("Encrypt");
    await page.waitForFunction(
      () => document.querySelector("#work textarea[readonly]").value.length > 0,
    );
    const cipher = await $("#work textarea[readonly]").inputValue();
    await page
      .getByRole("combobox", { name: "Action" })
      .selectOption("Decrypt");
    await source.fill(cipher);
    await click("Decrypt");
    await page.waitForFunction(
      () => document.querySelector("#work textarea[readonly]").value.length > 0,
    );
    assert.equal(await $("#work textarea[readonly]").inputValue(), msg);
    await $("#close").click();
    const copy = await readDownload(page, () => $("#offline").click());
    assert.deepEqual(
      await readDownload(page, () => $("#save-offline").click()),
      copy,
    );
    for (const secret of [
      msg,
      pass,
      "Private-test.pdf",
      cipher,
      "973245+349158",
    ])
      assert.ok(!copy.includes(secret));
    assert.deepEqual(issues, []);
    console.log(
      label,
      catalog.length,
      "forms × 2 widths, file routing, PDF/JPEG, blocked download retry, XLSX, ZIP, GIF, encryption, offline privacy OK.",
      small.length,
      "bytes under the 100 KB cap.",
    );
    await ctx.close();
  } finally {
    await browser.close();
  }
}
