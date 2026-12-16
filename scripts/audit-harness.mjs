// Desktop interaction helpers. Use only synthetic data and disposable contexts.
// A private clipboard records exactly what a click tried to copy. Browser
// downloads are real, including the user-initiated retry at a different width.
import { chromium, webkit, firefox } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { trace } from "./audit-trace.mjs";
import catalog from "../tests/catalog.json" with { type: "json" };

export const site = pathToFileURL(resolve("docs/index.html")).href;
export const engine = process.env.AUDIT_ENGINE || "chromium";

export async function audit(task, setup = {}) {
  const service = { chromium, webkit, firefox }[engine];
  const browser = await service.launch(
    service === chromium
      ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
      : {},
  );
  const errors = [];
  let record;
  try {
    const context = await browser.newContext({
      offline: true,
      permissions: [],
      serviceWorkers: "block",
      acceptDownloads: true,
      viewport: { width: 1366, height: 768 },
      ...setup.options,
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.auditClipboard = text;
          },
        },
      });
      window.print = () => {
        window.auditPrint = true;
      };
    });
    await setup.prepare?.(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8500);
    if (process.env.AUDIT_TRACE) await trace(page);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(setup.url || site))
        errors.push("Unexpected network request");
    });
    const q = (s) => page.locator(s);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const field = (name) => page.getByLabel(name, { exact: true });
    function mark(action) {
      record.actions.add(action);
    }
    const click = async (name) => {
      await btn(name).click();
      mark(name);
    };
    async function resize(width = 760, height = 510) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(async () => {
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        return [
          document.documentElement,
          ...document.querySelectorAll("dialog[open],dialog[open] #work"),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.id || el.tagName, el.scrollWidth - el.clientWidth]);
      });
      assert.deepEqual(overflow, [], record.tool + " overflow at " + width);
    }
    const close = async () => {
      if (await q("dialog[open]").count()) {
        await q("#close").click();
        await page.waitForFunction(() => !document.querySelector("#work>*"));
      }
    };
    const select = async (selector, text) => {
      await q(selector).selectOption(
        typeof text === "number" ? { index: text } : text,
      );
      mark(await q(selector + " option:checked").textContent());
    };
    async function start(tool) {
      await close();
      record = {
        tool: typeof tool === "number" ? catalog[tool - 1] : tool,
        actions: new Set(),
        files: [],
      };
      if (tool === "Home") return;
      await resize(1366, 768);
      const index = catalog.indexOf(record.tool);
      assert.notEqual(index, -1);
      await q('[data-open="' + index + '"]').click();
      assert.equal(await q("#title").textContent(), record.tool);
      mark("Open");
      await resize(760, 510);
    }
    async function done(note) {
      if (await q("dialog[open]").count()) {
        await resize(1024, 640);
        await close();
        mark("Close");
        assert.equal(await q("#save-result").getAttribute("href"), null);
      }
      assert.deepEqual(errors, []);
      console.log(
        JSON.stringify({ ...record, actions: [...record.actions], note }),
      );
    }
    async function getFile(action) {
      const [d] = await Promise.all([page.waitForEvent("download"), action()]);
      assert.equal(await d.failure(), null);
      const bytes = await readFile(await d.path());
      const name = d.suggestedFilename();
      await d.delete();
      assert.ok(bytes.length > 0, name + " is empty");
      record.files.push(name);
      return { bytes, name };
    }
    async function download(name, expected, selector = "#save-result") {
      const file = await getFile(() => click(name));
      if (expected instanceof RegExp) assert.match(file.name, expected);
      else if (expected) assert.equal(file.name, expected);
      await resize(640, 410);
      const link = q(selector);
      assert.equal(await link.getAttribute("download"), file.name);
      const replay = await getFile(() => link.click());
      assert.equal(file.name, replay.name);
      assert.ok(
        file.bytes.equals(replay.bytes),
        "Save again changed the downloaded bytes",
      );
      mark("Save again");
      return file.bytes;
    }
    const result = () => q("#work textarea[readonly]").inputValue();
    async function copy(text) {
      await page.evaluate(() => {
        window.auditClipboard = null;
      });
      await click("Copy");
      assert.equal(await page.evaluate(() => window.auditClipboard), text);
    }
    const check = async (expected, filename) => {
      const actual = await result();
      if (expected instanceof RegExp) assert.match(actual, expected);
      else assert.equal(actual, expected);
      assert.ok(actual.length);
      await copy(actual);
      const bytes = await download("Download", filename);
      assert.equal(bytes.toString(), actual);
      return actual;
    };
    await page.goto(setup.url || site);
    await page.evaluate(() => document.fonts.ready);
    await task({
      page,
      context,
      engine,
      browser,
      start,
      done,
      mark,
      q,
      field,
      click,
      btn,
      select,
      result,
      copy,
      check,
      resize,
      download,
      getFile,
      close,
    });
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error("Check failed in", record?.tool || "startup", engine, errors);
    throw error;
  } finally {
    await browser.close();
  }
}
