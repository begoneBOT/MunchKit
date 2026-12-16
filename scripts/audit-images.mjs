// node scripts/audit-images.mjs — run from the repository root after building.
// Optional AUDIT_ENGINE=webkit or firefox. Number arguments select catalog rows.
// Only the built app and Vision pack are served, on a temporary loopback port.
// All inputs and browser profiles are synthetic. No system clipboard or printer.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { chromium, firefox, webkit } from "playwright-core";
import { decodePNG } from "../src/pngtool/codec.js";
import { PDFDocument } from "pdf-lib";
import { unzipSync, zipSync } from "fflate";
import catalog from "../tests/catalog.json" with { type: "json" };

const checks = new Map();
function check(id, note, run) {
  assert.ok(catalog[id - 1] && !checks.has(id));
  checks.set(id, { note, run });
}

const engine = { chromium, firefox, webkit }[
  process.env.AUDIT_ENGINE || "chromium"
];
const docs = process.env.AUDIT_DOCS || "docs";
const html = await readFile(docs + "/index.html");
const packName = "MunchKit-Vision.pack";
const pack = await readFile(docs + "/" + packName);
const originServer = createServer((req, res) => {
  if (req.url === "/")
    return res
      .writeHead(200, { "Content-Type": "text/html;charset=utf-8" })
      .end(html);
  if (req.url === "/" + packName)
    return res
      .writeHead(200, { "Content-Type": "application/octet-stream" })
      .end(pack);
  res.writeHead(404).end();
});
const wide = { width: 1440, height: 900 },
  compact = { width: 640, height: 400 };
const browser = await engine.launch(
  engine === chromium
    ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
    : {},
);
let page, record, viewport, photo, second, qr, tagged;
const problems = [];
const fixture = (name, buffer, mimeType = "application/octet-stream") => ({
  name,
  buffer,
  mimeType,
});
const alpha = fixture(
    "lecture.txt",
    Buffer.from("Notes — 2026\n"),
    "text/plain",
  ),
  beta = fixture("outline.txt", Buffer.from("Notes — 2027\n"), "text/plain");
const qrText = "Practice · Set 12";
const $ = (s) => page.locator(s);
const work = () => $("#work");
const button = (name) => work().getByRole("button", { name, exact: true });
const field = (name) => work().locator('[name="' + name + '"]');
const set = (name, value) => field(name).fill(String(value));
const select = (name, value) => field(name).selectOption(value);
const values = (name) =>
  field(name)
    .locator("option")
    .evaluateAll((els) => els.map((el) => el.value));
const canvas = () => work().locator("canvas:visible").first();
const result = () => work().locator("textarea[readonly]:visible");
async function click(name) {
  await button(name).click();
  record.actions.add(name);
}
async function unavailable(...names) {
  for (const name of names)
    assert.ok(await button(name).isDisabled(), name + " needs input first");
}
async function pick(files, via) {
  const target =
    typeof via === "string"
      ? button(via)
      : via || work().locator("input[type=file]:visible").first();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    target.click(),
  ]);
  await chooser.setFiles(files);
  record.actions.add(
    typeof via === "string"
      ? via
      : via
        ? "Select pack"
        : chooser.isMultiple()
          ? "Choose files"
          : "Choose a file",
  );
}
const recent = [];
async function readDownload(action) {
  // Keep even the quickest synthetic clicks below the browser's own burst
  // limit. Do not retry a missing event: each action has to deliver a file.
  if (engine === chromium && recent.length >= 8) {
    const wait = recent.shift() + 1100 - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  const [item] = await Promise.all([page.waitForEvent("download"), action()]);
  try {
    const bytes = await readFile(await item.path());
    assert.ok(bytes.length, "Empty " + item.suggestedFilename());
    if (engine === chromium) recent.push(Date.now());
    record.downloads++;
    return { bytes, name: item.suggestedFilename() };
  } finally {
    await item.delete();
  }
}
async function save(name, afterClick) {
  const { bytes, name: file } = await readDownload(async () => {
    await click(name);
    await afterClick?.();
  });
  const again = $("#save-result");
  assert.equal(await again.getAttribute("download"), file);
  const retry = await readDownload(() => again.click());
  assert.equal(retry.name, file);
  assert.ok(bytes.equals(retry.bytes), "Save again changed " + file);
  record.actions.add("Save again");
  record.files.add(file);
  return bytes;
}
async function copyAndSave(pattern) {
  const value = await result().inputValue();
  assert.ok(value);
  if (pattern instanceof RegExp) assert.match(value, pattern);
  else assert.equal(value, pattern);
  await page.evaluate(() => (window.auditText = null));
  await click("Copy");
  assert.equal(await page.evaluate(() => window.auditText), value);
  assert.equal((await save("Download")).toString(), value);
  return value;
}
async function awaitResult() {
  await page.waitForFunction(
    () => document.querySelector("#work textarea[readonly]")?.value,
  );
}
async function renderFrame() {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
      ),
  );
}
async function drag(x1 = 0.2, y1 = 0.4, x2 = 0.55, y2 = 0.6) {
  const target = canvas();
  await target.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const rect = await target.boundingBox();
  assert.ok(rect);
  await page.mouse.move(rect.x + rect.width * x1, rect.y + rect.height * y1);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * x2, rect.y + rect.height * y2, {
    steps: 8,
  });
  await page.mouse.up();
  record.actions.add("Drag preview");
}
// Check scrollable dialogs after live resizing. Sample buttons near the
// corners and in the center to catch overlaps, including the sticky header.
async function layout() {
  const issues = await page.evaluate(() => {
    const dialog = document.querySelector("dialog"),
      issues = [];
    if (
      dialog.scrollWidth > dialog.clientWidth + 2 ||
      document.documentElement.scrollWidth > innerWidth + 2
    )
      issues.push("horizontal overflow");
    for (const el of dialog.querySelectorAll(
      "button,a[href],input,select,summary,textarea",
    )) {
      if (
        !el.getClientRects().length ||
        el.matches(":disabled") ||
        el.closest("[hidden],[inert]") ||
        getComputedStyle(el).visibility !== "visible"
      )
        continue;
      const name =
        el.getAttribute("aria-label") ||
        el.name ||
        el.textContent.trim().slice(0, 30);
      el.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: "instant",
      });
      const r = el.getBoundingClientRect();
      const action = el.matches("button,a,summary");
      if (
        action &&
        (el.scrollWidth > el.clientWidth + 2 ||
          el.scrollHeight > el.clientHeight + 2)
      )
        issues.push(name + " clipped");
      const fractions = action ? [0.18, 0.5, 0.82] : [0.5];
      for (const u of fractions)
        for (const v of fractions) {
          const hit = document.elementFromPoint(
            r.x + r.width * u,
            r.y + r.height * v,
          );
          if (!el.contains(hit))
            issues.push(
              name +
                " blocked by " +
                (hit?.className || hit?.tagName || "viewport"),
            );
        }
    }
    return [...new Set(issues)];
  });
  assert.deepEqual(
    issues,
    [],
    record.tool +
      " at " +
      page.viewportSize().width +
      "px: " +
      issues.join(", "),
  );
}
async function resize(sizes) {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await layout();
  }
}
async function readImage(bytes, w, h) {
  if (bytes.subarray(0, 2).toString() === "PK") {
    const data = Object.values(unzipSync(bytes));
    assert.equal(data.length, 1);
    bytes = Buffer.from(data[0]);
  }
  const image = await page.evaluate(async (encoded) => {
    const binary = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([binary]));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
      const sample = (x, y) =>
        Array.from(
          ctx.getImageData(
            Math.floor(c.width * x),
            Math.floor(c.height * y),
            1,
            1,
          ).data,
        );
      let ink = 0,
        white = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3]) ink++;
        if (
          pixels[i] > 240 &&
          pixels[i + 1] > 240 &&
          pixels[i + 2] > 240 &&
          pixels[i + 3]
        )
          white++;
      }
      return {
        width: c.width,
        height: c.height,
        ink,
        white,
        first: sample(0.05, 0.05),
        center: sample(0.5, 0.5),
        hash: Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", pixels)),
        ).join(),
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }, bytes.toString("base64"));
  if (w !== undefined) assert.deepEqual([image.width, image.height], [w, h]);
  return image;
}
const png = async (w = 320, h = 200, name = "Download PNG") => {
  const bytes = await save(name);
  assert.equal(bytes.readUInt32BE(0), 0x89504e47);
  return readImage(bytes, w, h);
};
async function imageInput(input = photo) {
  await pick(input);
  await canvas().waitFor();
}
async function fixtures() {
  const pics = await page.evaluate(() =>
    [false, true].map((alt) => {
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 200;
      const ctx = c.getContext("2d");
      ctx.fillStyle = alt ? "#ee5533" : "#123456";
      ctx.fillRect(0, 0, 320, 200);
      ctx.fillStyle = alt ? "#3399ee" : "#44ccbb";
      ctx.fillRect(76, 38, 157, 125);
      ctx.fillStyle = "#fedcba";
      ctx.beginPath();
      ctx.arc(161, 87, 35, 0, Math.PI * 2);
      ctx.fill();
      ctx.clearRect(260, 20, 50, 60);
      return c.toDataURL().split(",")[1];
    }),
  );
  [photo, second] = pics.map((data, i) =>
    fixture(
      i ? "second.png" : "first.png",
      Buffer.from(data, "base64"),
      "image/png",
    ),
  );
}

check(
  1,
  "Compressed image decoded and verified under an explicit byte limit.",
  async () => {
    await imageInput();
    await select("export-as", "JPEG");
    await set("maximum-kb-optional-", 15);
    const bytes = await save("Download image");
    assert.ok(bytes.length <= 15000);
    assert.equal(bytes.readUInt16BE(), 0xffd8);
    await readImage(bytes, 320, 200);
  },
);
check(
  6,
  "Decoded the generated PNG with an independent QR reader.",
  async () => {
    await set("text-or-url", qrText);
    await canvas().waitFor();
    qr = await save("Download PNG");
    await readImage(qr, 768, 768);
    const raw = (await decodePNG(qr)).rgba;
    const { default: decode } = await import("jsqr");
    assert.equal(decode(Uint8ClampedArray.from(raw), 768, 768).data, qrText);
  },
);
check(8, "HEX, RGB and HSL agree. Clipboard and file match.", async () => {
  await set("hex", "#00ff00");
  assert.equal(await field("pick-a-color").inputValue(), "#00ff00");
  await copyAndSave("#00FF00\nrgb(0, 255, 0)\nhsl(120, 100%, 50%)");
});
check(
  11,
  "Verified the three adjustments changed exported pixels.",
  async () => {
    await imageInput();
    for (const n of ["brightness", "contrast", "saturation"])
      await field(n).press("End");
    const image = await png(320, 200, "Download image");
    assert.notEqual(image.hash, (await readImage(photo.buffer)).hash);
    assert.equal(image.ink, 61000);
  },
);
check(
  12,
  "Decoded every available output format, including WebP when offered.",
  async () => {
    await imageInput();
    for (const kind of await values("export-as")) {
      await select("export-as", kind);
      const bytes = await save("Download image");
      const data =
        bytes.readUInt16BE() === 0x504b
          ? Buffer.from(Object.values(unzipSync(bytes))[0])
          : bytes;
      if (kind === "PNG") assert.equal(data.readUInt32BE(), 0x89504e47);
      if (kind === "JPEG") assert.equal(data.readUInt16BE(), 0xffd8);
      if (kind === "WebP") assert.equal(data.toString("ascii", 8, 12), "WEBP");
      await readImage(data, 320, 200);
    }
  },
);
check(13, "Halved the width and verified the saved aspect ratio.", async () => {
  await imageInput();
  await set("width-in-pixels", 160);
  await png(160, 100, "Download image");
});
check(
  14,
  "Tested keyboard pan, reset, center, freehand drag and a custom-size export.",
  async () => {
    await unavailable("Center", "Reset crop");
    await imageInput();
    await canvas().press("Shift+ArrowRight");
    assert.equal(await field("left-px-").inputValue(), "70");
    await click("Center");
    assert.equal(await field("left-px-").inputValue(), "60");
    await canvas().press("=");
    await click("Reset crop");
    assert.equal(await field("zoom-").inputValue(), "100");
    await png(200, 200, "Download image");
    await select("aspect-ratio", "Free");
    await renderFrame();
    await drag();
    assert.ok(Number(await field("crop-width").inputValue()) < 320);
    await set("crop-width", 100);
    await set("crop-height", 80);
    await layout();
    await png(100, 80, "Download image");
  },
);
check(
  15,
  "All three angles produced the expected width and height.",
  async () => {
    await imageInput();
    for (const angle of ["90", "180", "270"]) {
      await select("clockwise-degrees", angle);
      await png(
        ...(angle === "180" ? [320, 200] : [200, 320]),
        "Download image",
      );
    }
  },
);
check(
  16,
  "Reopened a tagged image, verified ratings, sidecar, original metadata report and reset.",
  async () => {
    await pick(photo, "Choose file");
    await button("Raw data").waitFor();
    await layout();
    const tag = (name) => work().getByLabel(name, { exact: true });
    for (let i = 1; i <= 5; i++) {
      const star = i + " star" + (i > 1 ? "s" : "");
      await click(star);
      assert.equal(await button(star).getAttribute("aria-pressed"), "true");
    }
    await click("Clear");
    assert.equal(await $("button.tag-star.on").count(), 0);
    await tag("Author").fill("Discard");
    page.once("dialog", (dialog) => dialog.accept());
    await click("Reset");
    assert.equal(await tag("Author").inputValue(), "");
    await tag("Document title").fill("Test image");
    await tag("Author").fill("Synthetic fixture");
    await click("3 stars");
    await click("Rights & origin");
    await tag("Credit").fill("Image audit");
    await layout();
    for (const tab of ["File details", "Camera & GPS", "Raw data"]) {
      await click(tab);
      assert.equal(
        await work().locator(".tag-panel:visible h3").textContent(),
        tab,
      );
    }
    const report = JSON.parse((await save("Download report")).toString());
    assert.equal(report.File.Format, "PNG");
    assert.equal(report.Embedded.Width, 320);
    assert.match((await save("Download XMP")).toString(), /Synthetic fixture/);
    tagged = await save("Download copy");
    assert.ok(tagged.includes("Synthetic fixture"));
    assert.equal(
      (await readImage(tagged, 320, 200)).hash,
      (await readImage(photo.buffer)).hash,
    );
    await pick(fixture("tagged.png", tagged, "image/png"), "Change file");
    await page.waitForFunction(
      () =>
        document.querySelector(".tag-filename")?.textContent === "tagged.png",
    );
    await click("Basic");
    assert.equal(await tag("Author").inputValue(), "Synthetic fixture");
    assert.equal(await button("3 stars").getAttribute("aria-pressed"), "true");
    await pick(alpha, "Change file");
    await page.waitForFunction(
      () =>
        document.querySelector(".tag-filename")?.textContent === "lecture.txt",
    );
    assert.equal(await button("Download copy").count(), 0);
    await tag("Document title").fill("Sidecar");
    assert.match((await save("Download XMP")).toString(), /Sidecar/);
  },
);
check(
  17,
  "Verified visible lettering and unchanged image dimensions.",
  async () => {
    await imageInput();
    await set("watermark", "MUNCH");
    const marked = await png(320, 200, "Download image");
    assert.ok(marked.white > 0);
  },
);
check(31, "Compared SHA-256 with Node's independent digest.", async () => {
  await pick(alpha);
  await awaitResult();
  await copyAndSave(
    new RegExp(createHash("sha256").update(alpha.buffer).digest("hex")),
  );
});
check(
  32,
  "Reopened the ZIP and compared both entries byte for byte.",
  async () => {
    await pick([alpha, beta]);
    const zip = unzipSync(await save("Download ZIP"));
    for (const file of [alpha, beta])
      assert.deepEqual(Buffer.from(zip[file.name]), file.buffer);
  },
);
check(33, "Validated the CSS angle, preview and output.", async () => {
  await set("angle", 62);
  await copyAndSave("background: linear-gradient(62deg, #ff6b26, #fdc95f);");
  assert.match(
    await $("#work div[style]").last().getAttribute("style"),
    /62deg/,
  );
});
check(
  49,
  "Encrypted and recovered a synthetic file with identical bytes.",
  async () => {
    await pick(alpha);
    const testPhrase = "Temporary offline fixture";
    await set("passphrase", testPhrase);
    await set("confirm-passphrase", testPhrase);
    const encrypted = await save("Encrypt copy");
    assert.equal(encrypted.length, alpha.buffer.length + 48);
    await pick(fixture("sample.mke", encrypted));
    assert.equal(await field("action").inputValue(), "Decrypt");
    assert.deepEqual(await save("Decrypt copy"), alpha.buffer);
  },
);

check(
  64,
  "Exercised every effect option. Checked exported grayscale, invert and color removal pixels.",
  async () => {
    await imageInput();
    const options = await values("effect");
    for (const kind of options) {
      await select("effect", kind);
      await renderFrame();
      assert.ok(await canvas().isVisible(), kind);
      if (kind === "Grayscale") {
        const { first } = await png();
        assert.ok(first[0] === first[1] && first[1] === first[2]);
      } else if (kind === "Invert") {
        assert.deepEqual((await png()).first, [237, 203, 169, 255]);
      } else if (kind === "Remove solid color") {
        await set("shadow", "#123456");
        assert.equal((await png()).first[3], 0);
      }
    }
  },
);
check(
  65,
  "Validated all five layouts by decoding their composite images.",
  async () => {
    await imageInput([photo, second]);
    await set("cell-width", 100);
    await set("cell-height", 75);
    for (const [kind, w, h] of [
      ["Collage", 212, 75],
      ["Contact sheet", 212, 107],
      ["Horizontal stitch", 640, 200],
      ["Vertical stitch", 320, 400],
      ["Sprite sheet", 200, 75],
    ]) {
      await select("layout", kind);
      await png(w, h);
    }
  },
);
check(
  66,
  "Verified rounded, circular, rectangular and browser frames.",
  async () => {
    await imageInput();
    await set("border-px-", 4);
    await png(328, 208);
    await select("shape", "Circle");
    assert.equal((await png(208, 208)).first[3], 0);
    await select("shape", "Rectangle");
    await select("flip", "Horizontal");
    await png(328, 208);
    await select("shape", "Browser");
    await select("window", "Dark");
    await set("address-or-title", "Local test");
    await layout();
    await png(372, 280);
  },
);
check(
  67,
  "Compared decoded pixels and checked for leftover source credits.",
  async () => {
    const original = tagged || photo.buffer;
    await imageInput(fixture("metadata.png", original, "image/png"));
    const bytes = await save("Download PNG");
    assert.ok(!bytes.includes("Synthetic fixture"));
    assert.equal(
      (await readImage(bytes)).hash,
      (await readImage(original)).hash,
    );
  },
);
check(
  68,
  "Checked caption strip height and outlined text pixels.",
  async () => {
    await imageInput();
    await set("top-text", "Top");
    await set("bottom-text", "Bottom");
    await png(320, 246);
    await select("style", "Outlined text");
    assert.ok((await png()).white > 0);
  },
);
check(
  69,
  "Verified opaque masks from a drag and numeric coordinates, plus undo and empty-state validation.",
  async () => {
    await unavailable("Add mask", "Undo last mask");
    await imageInput();
    await unavailable("Undo last mask");
    await drag(0.3, 0.3, 0.7, 0.7);
    assert.deepEqual((await png()).center, [0, 0, 0, 255]);
    await click("Undo last mask");
    await unavailable("Undo last mask");
    await page.getByText(/Masks applied 0/).waitFor();
    await click("Download PNG");
    await $("#status.error").waitFor();
    assert.match(await $("#status").textContent(), /mask/);
    await click("Add mask");
    const saved = await png();
    assert.deepEqual(saved.first, [0, 0, 0, 255]);
    assert.deepEqual(saved.center, [254, 220, 186, 255]);
  },
);
check(
  70,
  "Wipe and Difference previews sampled at a known pixel. This tool has no export.",
  async () => {
    await imageInput([photo, second]);
    const sample = () =>
      canvas().evaluate((c) =>
        Array.from(c.getContext("2d").getImageData(2, 2, 1, 1).data),
      );
    assert.deepEqual(await sample(), [18, 52, 86, 255]);
    await field("divider-").press("Home");
    await renderFrame();
    assert.deepEqual(await sample(), [238, 85, 51, 255]);
    await select("view", "Difference");
    await renderFrame();
    assert.deepEqual(await sample(), [220, 33, 35, 255]);
  },
);
check(
  71,
  "Reopened six ZIP tiles and verified that all source pixels are accounted for.",
  async () => {
    await imageInput();
    const tiles = Object.values(unzipSync(await save("Download tiles ZIP")));
    assert.equal(tiles.length, 6);
    const joined = Buffer.alloc(320 * 200 * 4);
    for (const [i, tile] of tiles.entries()) {
      const { width, height, rgba } = await decodePNG(tile);
      const x = Math.floor(((i % 3) * 320) / 3),
        y = Math.floor(i / 3) * 100;
      assert.equal(height, 100);
      for (let j = 0; j < height; j++)
        joined.set(
          rgba.subarray(j * width * 4, (j + 1) * width * 4),
          ((y + j) * 320 + x) * 4,
        );
    }
    assert.ok(joined.equals((await decodePNG(photo.buffer)).rgba));
  },
);
check(
  72,
  "Verified gallery buttons, keyboard navigation, 400% zoom, palette and download.",
  async () => {
    await imageInput([photo, second]);
    const mark = async (i) =>
      page.waitForFunction(
        (i) =>
          document
            .querySelectorAll(".picture-thumb")
            [i]?.getAttribute("aria-pressed") === "true",
        i,
      );
    await click("Next");
    await mark(1);
    await click("Previous");
    await mark(0);
    await click("Photo 2 · second.png");
    await mark(1);
    await button("Photo 2 · second.png").press("ArrowLeft");
    await mark(0);
    await click("Photo 1 · first.png");
    await select("view", "400%");
    await set("palette-size", 3);
    await renderFrame();
    assert.equal(await canvas().evaluate((c) => c.offsetWidth), 1280);
    await copyAndSave(/^#[\da-f]{6}\n#[\da-f]{6}\n#[\da-f]{6}$/i);
  },
);
check(
  73,
  "Verified the ASCII output size, paper inversion, copy and file contents.",
  async () => {
    await imageInput();
    await set("characters-across", 32);
    await renderFrame();
    const before = await result().inputValue();
    await select("for", "Dark paper");
    await renderFrame();
    const after = await copyAndSave(/^(?:.{32}\n){10}$/);
    assert.notEqual(before, after);
  },
);

check(96, "Validated lookups by extension and MIME type.", async () => {
  await set("filename-extension-or-mime-type", "photo.JPG");
  assert.equal(await result().inputValue(), ".jpg   image/jpeg");
  await set("filename-extension-or-mime-type", "image/jpeg");
  await copyAndSave(".jpg   image/jpeg\n.jpeg   image/jpeg");
});
check(
  97,
  "Extracted a nested archive entry and compared the original bytes.",
  async () => {
    const zip = Buffer.from(
      zipSync({
        "notes/lecture.txt": alpha.buffer,
        "images/first.png": photo.buffer,
      }),
    );
    await pick(fixture("samples.zip", zip, "application/zip"));
    await select("file-in-archive", "images/first.png");
    assert.deepEqual(await save("Extract file"), photo.buffer);
  },
);
check(
  98,
  "Checked both batch naming modes, serial numbers, extensions and content.",
  async () => {
    await pick([alpha, photo]);
    await set("prefix", "Lab-");
    await set("start-at", 9);
    await set("digits", 2);
    let zip = unzipSync(await save("Download renamed ZIP"));
    assert.deepEqual(Buffer.from(zip["Lab-09.txt"]), alpha.buffer);
    assert.deepEqual(Buffer.from(zip["Lab-10.png"]), photo.buffer);
    await select("naming", "Keep original after number");
    zip = unzipSync(await save("Download renamed ZIP"));
    assert.deepEqual(Buffer.from(zip["Lab-10-first.png"]), photo.buffer);
  },
);
check(
  99,
  "Checked Previous and Next at custom offsets, last page and empty files. No export.",
  async () => {
    await pick(fixture("sample.bin", Buffer.alloc(1100, 0x61)));
    await set("byte-offset-decimal-", 537);
    await click("Next");
    await page.waitForFunction(() =>
      document.querySelector(".mk-hex").textContent.startsWith("00000419"),
    );
    assert.ok(await button("Next").isDisabled());
    await click("Previous");
    await page.waitForFunction(() =>
      document.querySelector(".mk-hex").textContent.startsWith("00000219"),
    );
    await pick(fixture("empty.bin", Buffer.alloc(0)));
    await page.getByText("Empty file", { exact: true }).waitFor();
    for (const name of ["Previous", "Next"])
      assert.ok(await button(name).isDisabled());
  },
);
check(100, "Checked byte-offset reporting and matching files.", async () => {
  await pick([alpha, beta]);
  await click("Compare bytes");
  await awaitResult();
  await copyAndSave(/First difference at byte offset 13 \(0xd\)/);
  await pick([alpha, { ...alpha, name: "copy.txt" }]);
  await click("Compare bytes");
  await awaitResult();
  assert.match(await result().inputValue(), /Identical contents/);
});
check(
  101,
  "Separated exact duplicates from a same-size file with different contents.",
  async () => {
    await pick([alpha, beta, { ...alpha, name: "copy.txt" }]);
    await click("Find duplicates");
    await awaitResult();
    const report = await copyAndSave(/lecture\.txt.*\n.*copy\.txt/);
    assert.doesNotMatch(report, /outline/);
  },
);
check(
  102,
  "Checked every backdrop style, exported PNG and copied CSS.",
  async () => {
    await set("width-px-", 320);
    await set("height-px-", 200);
    for (const style of await values("style")) {
      await select("style", style);
      if (style === "Placeholder") await set("custom-text", "Demo");
      if (style === "Grid") {
        await page.waitForFunction(() =>
          document.querySelector(".art-code textarea").value.includes("90deg"),
        );
        await layout();
        await copyAndSave(/linear-gradient/);
        await set("width-px-", 0);
        await $("#status.error").waitFor();
        assert.equal(await result().inputValue(), "");
        await set("width-px-", 320);
        await awaitResult();
      }
      if (await result().count()) {
        await awaitResult();
        assert.ok(
          await result().evaluate((el) =>
            CSS.supports(
              "background",
              el.value.slice("background: ".length, -1),
            ),
          ),
          style,
        );
      }
      assert.ok((await png()).ink > 0);
    }
  },
);
check(
  103,
  "Decoded the PNG and all six ICO frames from text and image sources.",
  async () => {
    await set("mark", "M");
    await select("png-size", "64");
    await png(64, 64);
    await pick(photo);
    await page.waitForFunction(
      () => document.querySelector("#work [name=source]").value === "Image",
    );
    const ico = await save("Download ICO");
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 6);
    for (let i = 0; i < 6; i++) {
      const p = 6 + i * 16;
      const size = ico[p] || 256,
        length = ico.readUInt32LE(p + 8),
        offset = ico.readUInt32LE(p + 12);
      await readImage(ico.subarray(offset, offset + length), size, size);
    }
  },
);
check(
  104,
  "Checked crop controls, density, page sizes, stable targets and a delayed Letter export while switching to DPI only.",
  async () => {
    await unavailable("Check size", "Recenter", "Download JPEG");
    await imageInput();
    await field("zoom").press("End");
    await drag();
    await click("Recenter");
    assert.equal(await field("zoom").inputValue(), "100");
    await click("Check size");
    await page.waitForFunction(() =>
      document.querySelector(".print-size").textContent.includes("bytes"),
    );
    const jpg = await save("Download JPEG");
    assert.equal(jpg.readUInt16BE(14), 300);
    await readImage(jpg, 413, 531);
    await select("format", "PNG");
    await select("size-preset", "140 × 60 px");
    const small = await save("Download PNG");
    await readImage(small, 140, 60);
    const p = small.indexOf("pHYs");
    assert.ok(p > 0);
    assert.equal(small.readUInt32BE(p + 4), Math.round(300 / 0.0254));
    await select("size-preset", "35 × 45 mm");
    await set("dpi", 72);
    await select("output", "A4");
    await png(595, 842);
    await page.evaluate(() => {
      window.holdEncode = true;
    });
    await select("output", "Letter");
    // The encoder may already be measuring the Letter file when the user
    // clicks Save. Changing settings must not swallow or replace that file.
    const letter = await save("Download PNG", async () => {
      await page.waitForFunction(() => !!window.resumeEncode);
      const position = await field("output").evaluate((el) => {
        const top = () =>
          document
            .querySelector(".print-preview button")
            .getBoundingClientRect().top;
        el.value = "Set DPI only";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const summary = document.querySelector(".print-preview output");
        const result = { top: top(), size: summary.textContent };
        window.resumeEncode();
        window.resumeEncode = null;
        return result;
      });
      assert.match(position.size, /^320 × 200 px/);
      await renderFrame();
      const top = (await button("Download PNG").boundingBox()).y;
      assert.ok(Math.abs(position.top - top) < 2, "Download moved after edit");
    });
    await readImage(letter, 612, 792);
    await png();
  },
);
check(
  105,
  "Decoded every color vision preview mode, including unmodified original.",
  async () => {
    await imageInput();
    const original = await readImage(photo.buffer);
    for (const mode of await values("view")) {
      await select("view", mode);
      const checked = await png();
      assert.equal(checked.hash === original.hash, mode === "Original");
    }
  },
);
check(
  106,
  "Drew, undid and cleared strokes. Verified transparent exports from drawing, text and photo.",
  async () => {
    await unavailable("Undo", "Clear drawing");
    await drag();
    await click("Undo");
    await unavailable("Undo", "Clear drawing");
    await click("Download PNG");
    await $("#status.error").waitFor();
    assert.match(await $("#status").textContent(), /Draw/);
    await drag();
    await click("Clear drawing");
    await unavailable("Undo", "Clear drawing");
    await click("Download PNG");
    await $("#status.error").waitFor();
    await drag();
    assert.ok((await png(960, 320)).ink > 0);
    await select("source", "Type");
    await set("your-name", "Sample");
    assert.ok((await png(960, 320)).ink > 0);
    await pick(photo);
    await page.waitForFunction(
      () => document.querySelector("#work [name=source]").value === "Photo",
    );
    const isolated = await png();
    assert.ok(isolated.ink > 0 && isolated.ink < 320 * 200);
  },
);
check(
  107,
  "Validated data URL, text selection and full image round trip.",
  async () => {
    await imageInput();
    const data = "data:image/png;base64," + photo.buffer.toString("base64");
    await click("Select all");
    assert.equal(
      await work()
        .locator("textarea")
        .evaluate((t) => t.selectionEnd - t.selectionStart),
      data.length,
    );
    assert.equal((await save("Save text")).toString(), data);
    await work().locator("textarea").fill(data.split(",")[1]);
    await click("Decode");
    await canvas().waitFor();
    assert.deepEqual(await save("Save image"), photo.buffer);
  },
);
check(139, "Verified 21:1 contrast and the four pass ratings.", async () => {
  await set("text-hex", "#000000");
  await set("background-hex", "#ffffff");
  const text = await copyAndSave(/^21\.000:1/);
  assert.equal(text.match(/Pass/g).length, 4);
});
check(
  140,
  "Verified every palette shape plus a known complementary pair.",
  async () => {
    await set("base-hex", "#ff0000");
    for (const [mode, n] of [
      ["Analogous", 3],
      ["Triad", 3],
      ["Square", 4],
      ["Split complementary", 3],
      ["Light to dark", 5],
      ["Complementary", 2],
    ]) {
      await select("relationship", mode);
      assert.equal(await $(".mk-swatches div").count(), n);
    }
    await copyAndSave(/--color-2: #00ffff/);
  },
);
check(
  141,
  "Adjusted all four corners and checked CSS against the preview.",
  async () => {
    for (const item of await work().locator("input[type=range]").all())
      await item.press("ArrowRight");
    await copyAndSave("border-radius: 13px 41px 13px 41px;");
    assert.equal(
      await $(".mk-demo div").evaluate((el) => el.style.borderRadius),
      "13px 41px",
    );
  },
);
check(142, "Verified inset shadow settings, opacity and CSS.", async () => {
  await select("position", "Inset");
  await field("opacity").press("End");
  await copyAndSave("box-shadow: inset 4px 10px 18px 0px #181020ff;");
  assert.match(
    await $(".mk-demo div").evaluate((el) => el.style.boxShadow),
    /inset/,
  );
});
check(
  149,
  "Decoded synthetic QR data and compared file and clipboard output.",
  async () => {
    if (!qr) {
      const { default: code } = await import("qrcode");
      qr = await code.toBuffer(qrText);
    }
    await pick(fixture("practice.png", qr, "image/png"));
    await awaitResult();
    await copyAndSave(qrText);
  },
);

check(
  169,
  "Canceled a pending conversion, then verified two ZIP images and both pages of a PDF.",
  async () => {
    await pick([photo, second]);
    await select("rotate", "90° clockwise");
    await select("mirror", "Horizontal");
    await select("convert-to", "PNG");
    await click("Preview first image");
    await canvas().waitFor();
    assert.deepEqual(
      await canvas().evaluate((c) => [c.width, c.height]),
      [200, 320],
    );
    await page.evaluate(() => {
      window.holdEncode = true;
    });
    await click("Convert and save ZIP");
    await page.waitForFunction(() => !!window.resumeEncode);
    await click("Cancel");
    await page.evaluate(() => {
      window.resumeEncode();
      window.resumeEncode = null;
    });
    await page.waitForFunction(
      () => !document.querySelector("#work button[aria-busy]"),
    );
    assert.equal(await $("#save-result").getAttribute("href"), null);
    const zip = unzipSync(await save("Convert and save ZIP"));
    const files = Object.values(zip);
    assert.equal(files.length, 2);
    for (const file of files) await readImage(Buffer.from(file), 200, 320);
    await select("convert-to", "PDF");
    const pdf = await PDFDocument.load(await save("Convert and save PDF"));
    assert.equal(pdf.getPageCount(), 2);
    for (const page of pdf.getPages())
      assert.deepEqual(page.getSize(), { width: 150, height: 240 });
  },
);
for (const [id, name, note] of [
  [
    184,
    "Remove background",
    "Verified transparent, solid and grayscale cutouts.",
  ],
  [
    185,
    "Find objects",
    "Validated JSON coordinates and PNG export. Detection accuracy depends on the source.",
  ],
  [
    186,
    "Enlarge 3×",
    "Verified all comparison modes and decoded the full-size enlargement.",
  ],
]) {
  check(
    id,
    "Downloaded and verified the local model pack. Stopped and restarted. " +
      note,
    async () => {
      await imageInput();
      const link = work()
        .locator("a.mk-pack-link")
        .filter({ hasText: /vision pack/i })
        .first();
      const file = await readDownload(() => link.click());
      assert.equal(file.name, packName);
      assert.ok(file.bytes.equals(pack));
      record.files.add(file.name);
      record.actions.add("Download the vision pack");
      const picker = work().locator('input[accept=".pack"]:visible').first();
      await pick(fixture(file.name, file.bytes), picker);
      await button("Forget pack").waitFor();
      await page.evaluate(() => {
        window.holdWorker = true;
      });
      await click(name);
      await click("Stop");
      await page.evaluate(() => {
        window.holdWorker = false;
      });
      await click(name);
      await button(id === 186 ? "Download 3× PNG" : "Download PNG").waitFor({
        timeout: 95000,
      });
      await layout();
      if (id === 184) {
        const cut = await png();
        assert.ok(cut.ink < 320 * 200);
        await select("show", "Solid fill");
        await select("keep", "Background");
        assert.equal((await png()).ink, 320 * 200);
        await select("show", "Mask");
        const { center } = await png();
        assert.equal(center[0], center[1]);
        assert.equal(center[1], center[2]);
      } else if (id === 185) {
        await select("show", "Boxes only");
        await field("minimum-score").press("Home");
        const json = JSON.parse((await save("Download JSON")).toString());
        assert.deepEqual(
          [json.width, json.height, json.minimumScore],
          [320, 200, 0.1],
        );
        assert.ok(Array.isArray(json.objects));
        for (const box of json.objects) {
          assert.ok(box.confidence >= 0.1 && box.confidence <= 1);
          assert.ok(
            box.x >= 0 &&
              box.y >= 0 &&
              box.x + box.width <= 320.001 &&
              box.y + box.height <= 200.001,
          );
        }
        await png();
      } else {
        const previews = new Map();
        const snapshot = () => canvas().evaluate((c) => c.toDataURL());
        for (const mode of await values("show")) {
          await select("show", mode);
          await renderFrame();
          assert.ok(await canvas().isVisible());
          previews.set(mode, await snapshot());
        }
        await field("divider").waitFor();
        await field("divider").press("Home");
        await renderFrame();
        assert.ok(
          (await snapshot()) === previews.get("Enhanced center"),
          "Left edge reveals the enhanced pixels",
        );
        await field("divider").press("End");
        await renderFrame();
        assert.ok(
          (await snapshot()) === previews.get("Standard center"),
          "Right edge reveals the standard pixels",
        );
        await drag(0.15, 0.55, 0.68, 0.55);
        assert.ok(
          Math.abs(Number(await field("divider").inputValue()) - 68) <= 2,
        );
        for (const axis of ["horizontal-position", "vertical-position"]) {
          const before = await snapshot();
          await field(axis).press("End");
          await renderFrame();
          assert.notEqual(
            (await snapshot()) === before,
            true,
            "Moving " + axis + " must update the crop",
          );
        }
        await layout();
        record.actions.add("Inspect both sides and pan the comparison");
        await png(960, 600, "Download 3× PNG");
      }
      await click("Forget pack");
      await picker.waitFor();
    },
  );
}
check(
  187,
  "Compared every pixel in the lossless version and verified bounded output.",
  async () => {
    await pick(photo);
    await click("Compress PNG");
    const unchanged = await save("Download PNG");
    assert.equal(
      (await readImage(unchanged)).hash,
      (await readImage(photo.buffer)).hash,
    );
    await set("maximum-kb-optional-", 2);
    await select("allowed-changes", "Fewer colors and smaller dimensions");
    await click("Compress PNG");
    await button("Download PNG").waitFor();
    const limited = await save("Download PNG");
    assert.ok(limited.length <= 2000);
    const image = await readImage(limited);
    assert.ok(image.width >= 128 && image.width <= 320);
  },
);

try {
  originServer.listen(0, "127.0.0.1");
  await once(originServer, "listening");
  const origin = "http://127.0.0.1:" + originServer.address().port;
  const context = await browser.newContext({
    acceptDownloads: true,
    serviceWorkers: "block",
    viewport: wide,
  });
  await context.route(/^https?:/i, (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin) return route.continue();
    problems.push("Unexpected network request");
    return route.abort();
  });
  page = await context.newPage();
  page.setDefaultTimeout(14000);
  page.on("pageerror", (err) => problems.push(err.message.slice(0, 140)));
  if (process.env.AUDIT_TRACE)
    await (await import("./audit-trace.mjs")).trace(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.auditText = value;
        },
      },
    });
    window.print = () => {
      throw new Error("Unexpected print");
    };
    // Keep the asynchronous job pending until the cancel button can be hit,
    // even on fast machines. Subsequent runs use the original browser APIs.
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (window.holdWorker) return;
      return post.apply(this, args);
    };
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      if (window.holdEncode) {
        window.holdEncode = false;
        window.resumeEncode = () => original.apply(this, args);
        return;
      }
      return original.apply(this, args);
    };
  });
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  await fixtures();
  const only = process.argv.slice(2).map(Number);
  for (const id of only) assert.ok(checks.has(id), "Unknown tool " + id);
  let failures = 0;
  for (const [id, { note, run }] of checks) {
    if (only.length && !only.includes(id)) continue;
    const tool = catalog[id - 1];
    record = { tool, actions: new Set(), files: new Set(), downloads: 0, note };
    try {
      for (viewport of [wide, compact]) {
        await page.setViewportSize(viewport);
        await $("#search").fill(tool);
        await $(".open").first().click();
        record.actions.add("Open");
        assert.equal(await $("#title").textContent(), tool);
        assert.equal(await $("#save-result").getAttribute("href"), null);
        await layout();
        await run();
        await resize(
          viewport === wide
            ? [
                { width: 1024, height: 640 },
                { width: 768, height: 500 },
                compact,
              ]
            : [{ width: 900, height: 600 }, { width: 1280, height: 720 }, wide],
        );
        assert.equal(
          await $("#status.error").count(),
          0,
          await $("#status").textContent(),
        );
        await $("#close").click();
        record.actions.add("Close");
        await page.waitForFunction(() => !document.querySelector("#work>*"));
        assert.deepEqual(problems, []);
      }
      console.log(
        JSON.stringify({
          ...record,
          actions: [...record.actions],
          files: [...record.files],
        }),
      );
    } catch (err) {
      failures++;
      console.error(
        id,
        tool,
        viewport.width,
        err.stack?.slice(0, 850),
        await $("#status")
          .textContent()
          .catch(() => ""),
        problems,
      );
      problems.length = 0;
      await page.goto(origin);
    }
  }
  if (failures) process.exitCode = 1;
} finally {
  await browser.close();
  originServer.close();
}
