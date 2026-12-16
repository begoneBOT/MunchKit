import { chromium } from "playwright-core";
import { readFileSync as read } from "node:fs";
import assert from "node:assert/strict";
// Rebuild the static social preview only when the branding or catalog changes.
// It never loads in the browser when someone opens the app.
const repo = ".";
const font = (type) =>
  read(
    repo +
      "/node_modules/@fontsource-variable/" +
      type +
      "/files/" +
      type +
      "-latin-wght-normal.woff2",
    "base64",
  );
const box = read(repo + "/src/box.svg", "utf8");
const count = JSON.parse(read(repo + "/tests/catalog.json", "utf8")).length;
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage({
    offline: true,
    viewport: { width: 1200, height: 630 },
  });
  const tpl = /* HTML */ `<!doctype html>
    <html lang="en">
      <meta charset="utf-8" /><title>MunchKit</title>
      <style>
        @font-face {
          font-family: Space;
          src: url("data:font/woff2;base64,${font("space-grotesk")}")
            format("woff2");
          font-weight: 300 700;
        }
        @font-face {
          font-family: DM;
          src: url("data:font/woff2;base64,${font("dm-sans")}") format("woff2");
          font-weight: 100 1000;
        }
        * {
          box-sizing: border-box;
          margin: 0;
        }
        body {
          font-family: DM;
          background: #080808;
          color: #f8f7f2;
          padding: 75px 72px;
          overflow: hidden;
        }
        header {
          display: flex;
          align-items: center;
          gap: 17px;
          font-size: 32px;
          letter-spacing: -0.9px;
          font-weight: 620;
        }
        em {
          font: 700 43px/1.35 Space;
          display: grid;
          place-items: center;
          background: #ff662b;
          color: #1c140d;
          width: 62px;
          height: 58px;
          transform: rotate(-7deg);
          border-radius: 15px;
        }
        main {
          position: absolute;
          left: 68px;
          top: 188px;
        }
        h1 {
          font: 700 150px/0.96 Space;
          letter-spacing: -10px;
        }
        h2 {
          font: 700 54px/1.27 DM;
          letter-spacing: -2.5px;
          color: #ff662b;
          margin: 14px 0 0 4px;
        }
        p {
          font: 520 37px/1.1 DM;
          letter-spacing: -1.3px;
          position: absolute;
          left: 74px;
          bottom: 86px;
        }
        section {
          background: #ffdfc5;
          position: absolute;
          left: 748px;
          top: 115px;
          width: 392px;
          height: 392px;
          border-radius: 50%;
        }
        section svg {
          position: absolute;
          left: -78px;
          top: 32px;
          width: 548px;
          transform: rotate(-6deg);
        }
      </style>
      <header><em>M</em>Open source · No sign-up</header>
      <main>
        <h1>MunchKit</h1>
        <h2>${count} free tools for college.</h2>
      </main>
      <p>PDFs · Encryption · Calculator · Flashcards</p>
      <section>${box}</section>
    </html>`;
  await p.setContent(tpl);
  await p.evaluate(() => document.fonts.ready);
  const metrics = await p.evaluate(() => {
    const hero = document.querySelector("main").getBoundingClientRect();
    const art = document.querySelector("section").getBoundingClientRect();
    const text = document.querySelector("p").getBoundingClientRect();
    return { gap: art.left - hero.right, bottom: text.bottom };
  });
  assert.ok(
    metrics.gap >= 48 && metrics.bottom <= 570,
    "Check the preview margins",
  );
  await p.screenshot({ path: "docs/munchkit.png" });
} finally {
  await b.close();
}
