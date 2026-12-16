// Exercise the actual catalog, including every favorite button. A loopback-only
// copy supplies the static pack downloads. No external requests are allowed.
import { audit } from "./audit-harness.mjs";
import { MAX_URL } from "../src/vision/max-pack.js";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import catalog from "../tests/catalog.json" with { type: "json" };

const files = await readdir("docs");
const index = "/MunchKit/";
const server = createServer((req, res) => {
  const file = req.url === index ? "index.html" : req.url.slice(index.length);
  if (!req.url.startsWith(index) || !files.includes(file)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    file === "index.html"
      ? "text/html;charset=utf-8"
      : "application/octet-stream",
  );
  createReadStream(resolve("docs", file)).pipe(res);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + index;
try {
  await audit(
    async ({
      page,
      engine,
      start,
      click,
      resize,
      getFile,
      mark,
      q,
      done,
      close,
    }) => {
      await start("Home");
      page.setDefaultTimeout(15000);
      const count = () => q(".card").count();
      const button = async (selector, label) => {
        await q(selector).click();
        mark(label);
      };
      assert.equal(await count(), catalog.length);
      assert.equal(await q("#total").textContent(), String(catalog.length));
      // WebKit on macOS uses Option-Tab to include links in keyboard navigation.
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      assert.ok(
        await q(".skip").evaluate((el) => el === document.activeElement),
      );
      await page.keyboard.press("Enter");
      mark("Skip to tools");
      await page.keyboard.press("/");
      assert.ok(
        await q("#search").evaluate((el) => el === document.activeElement),
      );
      await q("#search").fill("not-in-any-finder-212");
      assert.equal(await count(), 0);
      await button("#reset", "Clear filters");
      assert.equal(await count(), catalog.length);
      await button("#theme", "Light theme");
      await page.reload();
      assert.equal(await q("html.dark").count(), 0);
      await button("#theme", "Black theme");
      const expected = await q(".card").evaluateAll((cards) =>
        cards.map((c) => c.querySelector(".badge").classList[1]),
      );
      for (const cat of new Set(expected)) {
        const n = expected.filter((x) => x === cat).length;
        await button('[data-category="' + cat + '"]', cat);
        assert.equal(await count(), n);
        assert.equal(await q("#category").inputValue(), cat);
        await q("#category").selectOption("");
        assert.equal(await count(), catalog.length);
        await q("#category").selectOption(cat);
        assert.equal(await count(), n);
        await q('[data-category="' + cat + '"]').click();
        assert.equal(await count(), catalog.length);
      }
      const html = await getFile(() => button("#offline", "Save offline copy"));
      assert.equal(html.name, "MunchKit.html");
      assert.match(html.bytes.toString().slice(0, 320), /^<!doctype html>/i);
      for (const [w, h] of [
        [1680, 990],
        [1024, 640],
        [761, 540],
        [721, 480],
        [640, 400],
        [520, 385],
        [1280, 720],
      ]) {
        await resize(w, h);
        const hidden = await page.evaluate(() => {
          const root = document.querySelector("#collections");
          return [
            ...document.querySelectorAll(
              "nav button,nav a[href],#collections button",
            ),
          ]
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return (
                !rect.width ||
                rect.left < 0 ||
                rect.right > innerWidth ||
                (root.contains(el) && root.scrollWidth > root.clientWidth + 1)
              );
            })
            .map((el) => el.textContent);
        });
        assert.deepEqual(
          hidden,
          [],
          "Clipped home or category control at " + w,
        );
      }
      assert.ok(
        (
          await getFile(() => button("#save-offline", "Save offline again"))
        ).bytes.equals(html.bytes),
      );
      // Trigger the native file chooser with synthetic PNG pixels. The long name
      // also exercises wrapping at an awkward split-screen width.
      const name = "desktop-" + "long".repeat(40) + ".png";
      const buffer = Buffer.from(
        await page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = 48;
          c.height = 32;
          c.getContext("2d").fillRect(0, 0, 48, 30);
          return c.toDataURL().split(",")[1];
        }),
        "base64",
      );
      const choose = async () => {
        const [fc] = await Promise.all([
          page.waitForEvent("filechooser"),
          button("#pick-files", "Choose files"),
        ]);
        await fc.setFiles({ name, mimeType: "image/png", buffer });
        await q("#routes button[aria-expanded=false]").waitFor();
      };
      await choose();
      await resize(640, 465);
      await button(
        "#routes button[aria-expanded=false]",
        "More suggested tools",
      );
      await button("#routes button[aria-expanded=true]", "Fewer tools");
      await q("#routes")
        .getByRole("button", { name: "Clear", exact: true })
        .click();
      mark("Clear files");
      assert.ok(await q("#routes").isHidden());
      await choose();
      await q("#routes button[aria-expanded=false]").click();
      await q("#routes")
        .getByRole("button", { name: "Image converter", exact: true })
        .click();
      mark("Suggested image tool");
      assert.equal(await q("#title").textContent(), "Image converter");
      assert.equal(
        await q("#work input[type=file]")
          .first()
          .evaluate((el) => el.files[0].name),
        name,
      );
      await close();
      await resize(1280, 760);
      await q("#search").fill("word counter");
      await q("#search").press("Enter");
      await q("dialog[open]").waitFor();
      assert.equal(page.url(), url + "#word-counter");
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector("#work>*"));
      await page.goForward();
      await q("dialog[open]").waitFor();
      assert.equal(await q("#title").textContent(), "Word counter");
      mark("History navigation");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#work>*"));
      await button("#home", "MunchKit home");
      assert.equal(await count(), catalog.length);
      for (const [i, title] of catalog.entries()) {
        const pin = q('[data-pin="' + i + '"]');
        await pin.click();
        assert.equal(await pin.getAttribute("aria-pressed"), "true", title);
        assert.equal(await pin.getAttribute("aria-label"), "Favorite " + title);
        assert.equal(await q("dialog[open]").count(), 0);
      }
      mark("Favorite every card");
      await page.reload();
      await button('[data-tab="1"]', "Favorites");
      assert.equal(await count(), catalog.length);
      for (let i = catalog.length - 1; i > 0; i--) {
        const pin = q('[data-pin="' + i + '"]');
        await pin.click();
        assert.equal(await pin.count(), 0, "Missed favorite " + catalog[i]);
        assert.equal(await count(), i, "Favorites count after " + catalog[i]);
      }
      assert.equal(await count(), 1);
      mark("Unfavorite in filtered list");
      await button('[data-tab="2"]', "Recent");
      assert.equal(await q(".open b").first().textContent(), "Word counter");
      await button('[data-tab="0"]', "All tools");

      // An estimated grid height used to move the footer between pointer
      // down and release. A driver can silently retry that missed click.
      const footer = await q("#about").evaluate(async (el) => {
        await document.fonts.ready;
        const top = () => el.getBoundingClientRect().top + window.scrollY;
        const initial = top();
        el.scrollIntoView({ block: "end", behavior: "instant" });
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
        return { shift: Math.abs(top() - initial), height: el.offsetHeight };
      });
      assert.ok(footer.shift < 1, "Footer moved by " + footer.shift + "px");
      assert.ok(footer.height >= 44, "Offline button is too short");
      await button("#about", "Offline use and credits");
      assert.equal(
        await q("dialog[open] #title").textContent(),
        "About MunchKit",
      );
      const about = q("#work");
      const fromAbout = await getFile(() =>
        about
          .getByRole("button", { name: "Save offline copy", exact: true })
          .click(),
      );
      assert.ok(html.bytes.equals(fromAbout.bytes));
      assert.ok(
        html.bytes.equals(
          (await getFile(() => q("#save-result").click())).bytes,
        ),
      );
      await button("#work .mk-packs summary", "Optional offline downloads");
      const packLinks = about.locator(".mk-pack-link[download]");
      const packs = files.filter(
        (f) => f.endsWith(".pack") || f.endsWith("-v1.zip"),
      );
      assert.equal(await packLinks.count(), packs.length);
      for (const link of await packLinks.all()) {
        const { name, bytes } = await getFile(() => link.click());
        assert.ok(packs.includes(name));
        assert.equal(name, await link.getAttribute("download"));
        assert.ok(bytes.equals(await readFile(resolve("docs", name))), name);
        mark("Download " + name);
      }
      assert.equal(
        await q("#work .mk-pack-link:not([download])").getAttribute("href"),
        MAX_URL,
      );
      await button(
        "#work details:not(.mk-packs) summary",
        "Open-source credits",
      );
      assert.equal(
        await q("#work pre").textContent(),
        await readFile("docs/credits.txt", "utf8"),
        "Check that all open-source notices are preserved",
      );
      await click("Clear favorites and recents");
      assert.equal(await q("#shelf .pin[aria-pressed=true]").count(), 0);
      await click("Undo clear");
      assert.equal(await q("#shelf .pin[aria-pressed=true]").count(), 1);
      await close();
      await button('[data-tab="1"]', "Favorites");
      await q(".pin").click();
      assert.ok(await q("#empty").isVisible());
      await button('[data-tab="2"]', "Recent");
      assert.equal(await q(".open b").first().textContent(), "Word counter");
      await done(
        "Every star, category, tab, chooser, offline file and five hosted compact packs. Vision Max checks run separately.",
      );
    },
    {
      url,
      options: { offline: false },
      prepare: async (context) => {
        await context.route("**/*", (route) =>
          route.request().url().startsWith(url)
            ? route.continue()
            : route.abort(),
        );
      },
    },
  );
} finally {
  server.closeAllConnections();
  server.close();
}
