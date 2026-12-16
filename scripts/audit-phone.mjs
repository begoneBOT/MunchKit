import { chromium, webkit, firefox } from "playwright-core";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import catalog from "../tests/catalog.json" with { type: "json" };

import { cp, mkdtemp, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
// Build a synthetic provider fixture in isolation. No deployment credentials,
// connected account or text message are required. Intercept all HTTP traffic.
const dir = await mkdtemp(resolve(tmpdir(), "munchkit-phone-"));
try {
  for (const item of [
    "package.json",
    "build.js",
    "scripts",
    "licenses",
    "src",
    "docs",
  ])
    await cp(item, resolve(dir, item), { recursive: true });
  await symlink(
    resolve("node_modules"),
    resolve(dir, "node_modules"),
    "junction",
  );
  const portfolio = process.env.MK_PHONE_SITE === "portfolio";
  execFileSync(
    process.execPath,
    portfolio ? ["build.js", "--portfolio"] : ["build.js"],
    {
      cwd: dir,
      env: {
        ...process.env,
        MUNCHKIT_SUPABASE_REF: "abcdefghijklmnopqrst",
        MUNCHKIT_SUPABASE_PUBLISHABLE_KEY:
          "sb_publishable_example_for_test_only_1234",
      },
    },
  );
  const source = await readFile(resolve(dir, "docs/index.html"));
  assert.ok(
    (await readFile(resolve(dir, "docs/credits.txt"))).equals(
      await readFile(resolve("docs/credits.txt")),
    ),
    "The phone build must preserve the guest build's dependency notices",
  );
  assert.ok(source.includes("abcdefghijklmnopqrst.supabase.co"));
  const site = portfolio
    ? "https://munchai.com/kit/"
    : "https://begonebot.github.io/MunchKit/";
  assert.ok(source.includes('property="og:url" content="' + site + '"'));
  const origin = "https://abcdefghijklmnopqrst.supabase.co";
  const url = pathToFileURL(resolve(dir, "docs/index.html")).href;
  const user = {
    phone: "12025550182",
    phone_confirmed_at: "2026-01-01T00:00:00Z",
    id: "test-user",
  };
  for (const name of (process.env.MK_BROWSERS || "chromium").split(",")) {
    const engine = { chromium, webkit, firefox }[name];
    assert.ok(engine);
    const label = engine.name();
    const browser = await engine.launch(
      engine === chromium
        ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
        : {},
    );
    try {
      const ctx = await browser.newContext({
        ...(engine === firefox
          ? { proxy: { server: "http://127.0.0.1:9" } }
          : { offline: true }),
        acceptDownloads: true,
        serviceWorkers: "block",
        viewport: { width: 1280, height: 840 },
      });
      const page = await ctx.newPage();
      const calls = [],
        errors = [],
        foreign = [];
      page.setDefaultTimeout(12000);
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 150)));
      page.on("console", (m) => {
        if (m.type() === "error" && m.text().includes("Security Policy"))
          errors.push(m.text().slice(0, 180));
      });
      await ctx.route(/^https?:/, async (route) => {
        const req = route.request();
        const u = req.url();
        if (u === site)
          return route.fulfill({ body: source, contentType: "text/html" });
        if (!u.startsWith(origin + "/auth/v1/")) {
          foreign.push(u);
          return route.abort();
        }
        const headers = {
          "Access-Control-Allow-Origin": new URL(site).origin,
          "Access-Control-Allow-Methods": "OPTIONS, POST, GET",
          "Access-Control-Allow-Headers":
            "authorization,apikey,content-type,cache-control,pragma",
        };
        if (req.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        const kind = u.slice((origin + "/auth/v1/").length);
        calls.push(kind);
        const data = req.postDataJSON();
        if (
          req.headers().apikey !== "sb_publishable_example_for_test_only_1234"
        )
          errors.push("Wrong provider key");
        if (
          ["user", "logout?scope=local"].includes(kind) &&
          req.headers().authorization !== "Bearer synthetic-only-access"
        )
          errors.push("Wrong session");
        if (["otp", "verify"].includes(kind) && data.phone !== "+12025550182")
          errors.push("Wrong phone");
        if (req.headers()["referer"] || req.headers().cookie)
          errors.push("unexpected referer or cookie");
        switch (kind) {
          case "otp":
            return route.fulfill({ json: {}, headers });
          case "verify": {
            if (data.token !== "036284")
              return route.fulfill({
                status: 403,
                json: { error_code: "otp_expired" },
                headers,
              });
            return route.fulfill({
              json: {
                user,
                access_token: "synthetic-only-access",
                token_type: "bearer",
                expires_in: 500,
              },
              headers,
            });
          }
          case "user":
            return route.fulfill({ json: user, headers });
          case "logout?scope=local":
            return route.fulfill({ status: 204, headers });
          default:
            foreign.push(u);
            return route.abort();
        }
      });
      const $ = (s) => page.locator(s);
      const button = (name) => page.getByRole("button", { name, exact: true });
      const close = async () => {
        await $("#close").click();
        await page.waitForFunction(() => !document.querySelector("#work>*"));
      };
      await page.goto(url);
      assert.equal(await $("#phone-account").count(), 0);
      assert.equal(await $(".card").count(), catalog.length);
      assert.match(
        await $("meta[http-equiv]").first().getAttribute("content"),
        /connect-src 'none'/,
      );
      await $("#search").fill("Word counter");
      await $("#search").press("Enter");
      assert.equal(await $("#title").textContent(), "Word counter");
      await close();
      await page.goto(site);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await $(".card").count(), catalog.length);
      if (label === "chromium") {
        await button("Sign in").click();
        assert.ok(await $("#work .mk-phone").isVisible());
        await close();
      }
      for (const width of [1280, 900, 841, 760, 640, 541, 490, 390, 360, 320]) {
        await page.setViewportSize({ width, height: 760 });
        assert.ok(
          await page.evaluate(
            () =>
              document.querySelector("nav").scrollWidth <=
              document.querySelector("nav").clientWidth + 1,
          ),
          label + " nav " + width,
        );
      }
      await button("Sign in").click();
      assert.equal(calls.length, 0);
      await $(".mk-phone input").fill("+1 (202) 555 0182");
      assert.equal(calls.length, 0);
      await $(".mk-phone input").press("Enter");
      const otp = $(".mk-phone input[type=password]");
      await otp.waitFor();
      assert.equal(await $(".mk-phone .secondary").isDisabled(), true);
      assert.match(await $("#work").textContent(), /ending in 0182/);
      assert.deepEqual(calls, ["otp"]);
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector("dialog").scrollWidth <=
            document.querySelector("dialog").clientWidth + 1,
        ),
      );
      await otp.fill("111111");
      await button("Verify and sign in").click();
      await $("#status.error").waitFor();
      assert.match(await $("#status").textContent(), /expired/);
      assert.equal(await otp.inputValue(), "");
      await otp.fill("036284");
      await otp.press("Enter");
      await button("Sign out").waitFor();
      assert.deepEqual(calls, ["otp", "verify", "verify", "user"]);
      assert.match(await $("#work").textContent(), /ending in 0182/);
      await close();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        $("#offline").click(),
      ]);
      const copy = await readFile(await download.path(), "utf8");
      assert.match(copy, /connect-src 'none'/);
      assert.doesNotMatch(
        copy,
        /synthetic-only-access|12025550182|abcdefghijklmnopqrst\.supabase\.co|sb_publishable_/,
      );
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector("nav").scrollWidth <=
            document.querySelector("nav").clientWidth + 1,
        ),
      );
      await button("Account").click();
      await button("Sign out").click();
      await page
        .getByText("Signed out of this tab.", { exact: true })
        .waitFor();
      await close();
      await button("Sign in").waitFor();
      await $("#search").fill("Word counter");
      await $("#search").press("Enter");
      assert.equal(await $("#title").textContent(), "Word counter");
      await close();
      const localCopy = resolve(dir, label + "-guest.html");
      await writeFile(localCopy, copy);
      await page.goto(pathToFileURL(localCopy).href);
      assert.equal(await $("#phone-account").count(), 0);
      assert.equal(await $(".card").count(), catalog.length);
      assert.deepEqual(calls, [
        "otp",
        "verify",
        "verify",
        "user",
        "logout?scope=local",
      ]);
      assert.deepEqual(foreign, []);
      assert.deepEqual(errors, []);
      console.log(
        label,
        "PASS",
        catalog.length,
        "tools, guest and account, resend lock, invalid and verified codes, sign-out, local exports, 10 nav sizes",
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
