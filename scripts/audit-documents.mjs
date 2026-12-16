// Run after npm run build. AUDIT_ENGINE chooses chromium, webkit or firefox.
// AUDIT_DOCUMENTS=2,19 optionally selects one-based tests/catalog.json rows.
// Only synthetic data and ephemeral offline profiles. No OS clipboard, print,
// speech or camera access. Actual downloads must survive a resized retry.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument, PDFName, decodePDFRawStream } from "pdf-lib";
import { chromium, webkit, firefox } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";
import catalog from "../tests/catalog.json" with { type: "json" };

const engine = process.env.AUDIT_ENGINE || "chromium";
const selected = new Set(
  (process.env.AUDIT_DOCUMENTS || "").split(",").filter(Boolean).map(Number),
);
const site = resolve("docs/index.html");
const browser = await { chromium, webkit, firefox }[engine].launch(
  engine === "chromium"
    ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
    : {},
);
const wide = { width: 1440, height: 900 };
const narrow = { width: 768, height: 500 };
const page = await browser.newPage({
  offline: true,
  viewport: wide,
  acceptDownloads: true,
  serviceWorkers: "block",
});
if (process.env.AUDIT_TRACE)
  await (await import("./audit-trace.mjs")).trace(page);
page.setDefaultTimeout(18000);
const issues = [];
page.on("pageerror", (e) => issues.push(e.message));
page.on("request", (r) => {
  if (/^https?:/.test(r.url())) issues.push("Unexpected network request");
});
page.on("console", (m) => {
  if (m.type() === "error") issues.push(m.text().slice(0, 180));
});
await page.addInitScript(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: {
      async writeText(text) {
        window.copied = text;
      },
    },
  });
  window.print = () => {
    window.printCount = (window.printCount || 0) + 1;
  };
  const speech = Object.assign(new EventTarget(), {
    getVoices: () => [
      {
        voiceURI: "mock",
        name: "Mock",
        lang: "en-US",
        localService: true,
        default: true,
      },
    ],
    speak(utterance) {
      window.speaking = utterance.text;
    },
    cancel() {
      window.speaking = "";
    },
  });
  Object.defineProperties(window, {
    speechSynthesis: { value: speech },
    SpeechSynthesisUtterance: {
      value: class {
        constructor(text) {
          this.text = text;
        }
      },
    },
  });
  window.actions = [];
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target.closest(
        "button,summary,input[type=file],#save-result",
      );
      if (!event.isTrusted && target?.id === "save-result")
        window.exportAttempt = target.href;
      if (event.isTrusted && target?.closest("dialog"))
        window.actions.push(
          target.getAttribute("aria-label") ||
            target.textContent.trim() ||
            "Choose file",
        );
    },
    true,
  );
  Object.defineProperty(navigator, "mediaDevices", {
    value: {
      async getUserMedia(options) {
        if (options.audio !== false) throw Error("Unexpected audio request.");
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext("2d");
        const stream = (window.camera = canvas.captureStream(10));
        const id = setInterval(() => {
          if (stream.getTracks()[0].readyState === "ended")
            return clearInterval(id);
          ctx.fillStyle = "orange";
          ctx.fillRect(0, 0, 640, 480);
        }, 50);
        return stream;
      },
    },
  });
});
const $ = (s) => page.locator(s);
const work = $("#work");
const q = (s) => work.locator(s);
const field = (name) => q('[name="' + name + '"]');
const button = (name) => work.getByRole("button", { name, exact: true });
const fill = (name, value) => field(name).fill(String(value));
const choose = (name, value) => field(name).selectOption(value);
const click = (name, idx = 0) => button(name).nth(idx).click();
const status = () => $("#status").textContent();
const ready = () =>
  page.waitForFunction(
    () => !document.querySelector('#work [aria-busy="true"]'),
  );
async function act(name, idx) {
  await click(name, idx);
  await ready();
  assert.ok(!(await $("#status.error").count()), await status());
}
async function pick(
  files,
  idx = 0,
  target = q("input[type=file]:visible").nth(idx),
) {
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    target.click(),
  ]);
  await picker.setFiles(files);
}
let files, discovered, recovered;
async function fit(size = narrow) {
  await page.setViewportSize(size);
  const { problems, labels } = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const problems = [],
      labels = [];
    for (const frame of document.querySelectorAll("dialog,#work")) {
      if (frame.scrollWidth > frame.clientWidth + 2)
        problems.push(
          (frame.id || "dialog") +
            " overflow " +
            (frame.scrollWidth - frame.clientWidth),
        );
    }
    const els = document.querySelectorAll(
      "dialog :is(button,summary,select,input,textarea,#save-result)",
    );
    for (const el of els) {
      if (
        el.matches("details:not([open]) :not(summary)") ||
        !el.getClientRects().length ||
        el.closest("[inert]") ||
        el.matches(":disabled")
      )
        continue;
      const label =
        el.getAttribute("aria-label") || el.textContent.trim() || el.name;
      if (el.matches("button")) labels.push(label);
      el.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      });
      const { x, y, width, height } = el.getBoundingClientRect();
      if (!width || !height) continue;
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      if (!el.contains(hit))
        problems.push(
          label.slice(0, 45) +
            " under " +
            (hit?.id || hit?.className || hit?.tagName),
        );
      if (el.matches("button") && el.scrollWidth > el.clientWidth + 2)
        problems.push("Clipped " + label);
    }
    return { problems, labels };
  });
  labels.forEach((x) => discovered.add(x));
  assert.deepEqual(problems, [], size.width + "px " + problems.join(", "));
}
// Avoid flooding Chrome with multiple exports and retries in the same burst.
// Never retry the conversion itself or silently count an old download.
const starts = [];
async function download(trigger, allowSuppressed = false) {
  if (starts.length === 8) {
    const pause = starts.shift() + 1200 - performance.now();
    if (pause > 0) await delay(pause);
  }
  starts.push(performance.now());
  const [file] = await Promise.all([
    page.waitForEvent("download").catch((error) => {
      if (allowSuppressed && error.name === "TimeoutError") return null;
      throw error;
    }),
    trigger(),
  ]);
  if (!file) return null;
  assert.equal(await file.failure(), null);
  const data = await readFile(await file.path());
  await file.delete();
  assert.ok(data.length, file.suggestedFilename());
  return { name: file.suggestedFilename(), data };
}
async function save(name, trigger = () => click(name)) {
  const link = $("#save-result");
  const before = await link.getAttribute("href");
  let first = await download(trigger, true);
  await ready();
  assert.ok(!(await $("#status.error").count()), await status());
  const href = await link.getAttribute("href");
  assert.ok(
    href?.startsWith("blob:") && href !== before,
    name + " did not publish a fresh file",
  );
  assert.equal(
    await page.evaluate(() => window.exportAttempt),
    href,
    name + " did not attempt the automatic download",
  );
  assert.ok(await link.isVisible());
  if (!first) {
    // The browser may decline the automatic click. Report that separately,
    // and exercise the actual user-facing download before testing a resize.
    first = await download(() => link.click());
    recovered.push(first.name);
  }
  assert.equal(await link.getAttribute("download"), first.name);
  assert.equal(
    await link.getAttribute("aria-label"),
    "Save again · " + first.name,
  );
  const size = page.viewportSize().width === wide.width ? narrow : wide;
  await fit(size);
  const retry = await download(() => link.click());
  assert.equal(retry.name, first.name);
  assert.ok(retry.data.equals(first.data), "Save again changed the file");
  files.push(first.name, retry.name);
  return first.data;
}
// Exercise actual clicks under a deterministically delayed native encoding.
// Snapshot validity must survive a page-control click or viewport change.
async function slowSave(name, edits) {
  await page.evaluate(() => {
    const proto = HTMLCanvasElement.prototype,
      toBlob = proto.toBlob;
    proto.toBlob = function (callback, ...args) {
      proto.toBlob = toBlob;
      toBlob.call(
        this,
        (blob) => {
          window.finishSave = () => callback(blob);
        },
        ...args,
      );
    };
  });
  return save(name, async () => {
    await click(name);
    await page.waitForFunction(() => !!window.finishSave);
    try {
      await edits();
      await page.setViewportSize({ width: 900, height: 540 });
    } finally {
      await page.evaluate(() => {
        window.finishSave();
        delete window.finishSave;
      });
    }
  });
}
async function output(expected) {
  const value = await field("result").inputValue();
  assert.match(value, expected);
  await act("Copy");
  assert.equal(await page.evaluate(() => window.copied), value);
  assert.equal((await save("Download")).toString(), value);
  return value;
}
async function check(i, test) {
  if (
    selected.size &&
    !selected.has(i) &&
    !(
      (i === 137 && selected.has(138)) ||
      (i === 161 && selected.has(162)) ||
      (i === 178 && selected.has(179))
    )
  )
    return;
  const tool = catalog[i - 1];
  files = [];
  recovered = [];
  discovered = new Set();
  try {
    await page.setViewportSize(wide);
    await page.evaluate(() => {
      window.actions = ["Open"];
      window.copied = null;
    });
    await $('.open[data-open="' + (i - 1) + '"]').click();
    assert.equal(await $("#title").textContent(), tool);
    await fit();
    for (const summary of await q("summary:visible").all())
      await summary.click();
    let note = await test();
    if (recovered.length)
      note +=
        " No automatic download event for " +
        recovered.join(", ") +
        ". Verified two manual saves instead.";
    await ready();
    await fit({ width: 1024, height: 640 });
    await fit({ width: 640, height: 400 });
    await fit({ width: 520, height: 400 });
    await $("#close").click();
    await page.waitForFunction(() => !document.querySelector("#work>*"));
    assert.equal(await $("#save-result").getAttribute("href"), null);
    const actions = await page.evaluate(() => [...new Set(window.actions)]);
    assert.ok(actions.includes("Close"));
    for (const name of new Set(files))
      assert.ok(
        actions.includes("Save again · " + name),
        name + " retry was not clicked",
      );
    const missed = [...discovered].filter((label) => !actions.includes(label));
    assert.deepEqual(missed, [], tool + " unseen actions " + missed.join(", "));
    assert.deepEqual(issues, []);
    console.log(JSON.stringify({ tool, actions, files, note }));
  } catch (e) {
    console.error(
      tool,
      e.stack?.slice(0, 620),
      await status(),
      issues,
      await page.evaluate(() => window.actions.slice(-8)),
    );
    process.exitCode = 1;
    issues.length = 0;
    await page.goto("about:blank");
    await page.goto(pathToFileURL(site).href);
  }
}
const file = (name, buffer, mimeType = "application/pdf") => ({
  name,
  buffer: Buffer.from(buffer),
  mimeType,
});
const pdf = async (bytes, n) => {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), n);
  return doc;
};
const widths = (doc) => doc.getPages().map((p) => p.getWidth());
const xObjects = (p) =>
  p.node.Resources()?.lookup(PDFName.of("XObject"))?.keys().length || 0;
const jpeg = (data) => assert.equal(data.readUInt16BE(0), 0xffd8);
const png = (data) => assert.equal(data.readUInt32BE(0), 0x89504e47);
const loaded = async (text) =>
  page.waitForFunction(
    (text) => document.querySelector("#status").textContent.includes(text),
    text,
  );
async function fixtures() {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 640, 240);
    ctx.fillStyle = "black";
    ctx.font = "bold 56px Arial";
    ctx.fillText("DOCUMENT 123", 60, 145);
    return [canvas.toDataURL(), canvas.toDataURL("image/jpeg")].map(
      (x) => x.split(",")[1],
    );
  });
  const front = file("front.png", Buffer.from(data[0], "base64"), "image/png");
  const back = file("back.jpg", Buffer.from(data[1], "base64"), "image/jpeg");
  async function source(widths, word) {
    const d = await PDFDocument.create();
    d.setTitle("Sample");
    widths.forEach((w, i) => {
      const p = d.addPage([w, 400]);
      p.drawText(word + " " + (i + 1), { x: 24, y: 340, size: 16 });
      p.drawText("Units", { x: 24, y: 280, size: 14 });
      p.drawText("Score", { x: 170, y: 280, size: 14 });
      p.drawText("Tuesday", { x: 24, y: 252, size: 14 });
      p.drawText("0012", { x: 170, y: 252, size: 14 });
    });
    return d;
  }
  const doc = await source([300, 310, 320], "Chapter");
  const main = file("book.pdf", await doc.save());
  const alt = file(
    "index.pdf",
    await (await source([400, 410], "Index")).save(),
  );
  const forms = await source([300, 310], "Forms");
  const text = forms.getForm().createTextField("person");
  text.addToPage(forms.getPage(0), { x: 14, y: 82, width: 180, height: 20 });
  text.setText("Sample student");
  const form = file("fields.pdf", await forms.save());
  const illustrated = await source([300], "Illustration");
  illustrated
    .getPage(0)
    .drawImage(await illustrated.embedJpg(Uint8Array.from(back.buffer)), {
      x: 12,
      y: 20,
      width: 250,
      height: 100,
    });
  await illustrated.attach(Buffer.from("Synthetic text"), "assignment.txt", {
    mimeType: "text/plain",
  });
  const nested = file("attached.pdf", await illustrated.save());
  return { main, alt, front, back, form, nested };
}
try {
  await page.goto(pathToFileURL(site).href);
  await page.evaluate(() => document.fonts.ready);
  const { main, alt, front, back, form, nested } = await fixtures();
  const order = async (name, second) => {
    await fit(wide);
    await act("Move " + second + " up");
    await act("Move " + second + " down");
    await act("Move " + name + " down");
    assert.equal(await q(".file-order li span").last().textContent(), name);
    await act("Move " + name + " up");
    assert.equal(await q(".file-order li span").first().textContent(), name);
    await act("Move " + name + " down");
  };
  await check(2, async () => {
    await pick([main, alt]);
    await order(main.name, alt.name);
    assert.deepEqual(
      widths(await pdf(await save("Download PDF"), 5)),
      [400, 410, 300, 310, 320],
    );
    return "Verified reordered source pages.";
  });
  await check(18, async () => {
    await pick(main);
    await fill("pages-in-output-order", "3,1");
    assert.deepEqual(
      widths(await pdf(await save("Download PDF"), 2)),
      [320, 300],
    );
    return "Checked non-sequential page order.";
  });
  await check(19, async () => {
    await pick(main);
    await choose("clockwise-degrees", "270");
    const doc = await pdf(await save("Download PDF"), 3);
    assert.ok(doc.getPages().every((p) => p.getRotation().angle === 270));
    return "Checked rotation on every page.";
  });
  await check(20, async () => {
    await pick([front, back]);
    await order(front.name, back.name);
    const doc = await pdf(await save("Download PDF"), 2);
    assert.ok(doc.getPages().every((p) => xObjects(p) === 1));
    return "Reordered JPEG and PNG, checked images on both pages.";
  });

  const content = (p) => {
    const streams = p.node.Contents();
    return (streams.asArray?.() || [streams])
      .map((s) =>
        Buffer.from(
          decodePDFRawStream(p.doc.context.lookup(s)).decode(),
        ).toString("latin1"),
      )
      .join("\n");
  };
  const hex = (text) => Buffer.from(text).toString("hex").toUpperCase();
  await check(52, async () => {
    await pick(main);
    await fill("page-list", "2");
    for (const [mode, expected] of [
      ["Reorder", [310]],
      ["Delete", [300, 320]],
      ["Duplicate", [300, 310, 310, 320]],
      ["Reverse", [320, 310, 300]],
      ["Odd", [300, 320]],
      ["Even", [310]],
    ]) {
      await choose("action", mode);
      assert.deepEqual(
        widths(await pdf(await save("Download PDF"), expected.length)),
        expected,
      );
    }
    return "Checked page sequences for all six actions.";
  });
  await check(53, async () => {
    await pick(main);
    await fill("custom-groups-optional-", "2,1 | 3");
    const parts = unzipSync(await save("Download ZIP"));
    assert.deepEqual(widths(await pdf(parts["part-001.pdf"], 2)), [310, 300]);
    assert.deepEqual(widths(await pdf(parts["part-002.pdf"], 1)), [320]);
    return "Reopened both PDF groups and checked order.";
  });
  await check(54, async () => {
    await pick([main, alt]);
    await choose("start-with", "Second selected file");
    await choose("other-file", "Reverse page order");
    assert.deepEqual(
      widths(await pdf(await save("Download PDF"), 5)),
      [400, 320, 410, 310, 300],
    );
    return "Verified reversed interleave with uneven sources.";
  });
  for (const i of [55, 56])
    await check(i, async () => {
      await pick(main);
      if (i === 55) await choose("preset", "Bates numbers");
      const mark = i === 55 ? "DOC-000001" : "DRAFT";
      await fill("pages-blank-for-all-", "2");
      const doc = await pdf(await save("Download PDF"), 3);
      assert.deepEqual(
        doc.getPages().map((p) => content(p).includes(hex(mark))),
        [false, true, false],
      );
      return "Checked text on page two only.";
    });
  await check(57, async () => {
    await pick(main);
    await fill("left-pt-", "20");
    const doc = await pdf(await save("Download PDF"), 3);
    assert.deepEqual(doc.getPage(0).getCropBox(), {
      x: 20,
      y: 18,
      width: 262,
      height: 364,
    });
    return "Verified asymmetric crop boundaries.";
  });
  await check(58, async () => {
    await pick(main);
    await choose("paper", "Custom");
    await fill("width-pt-", 500);
    const doc = await pdf(await save("Download PDF"), 3);
    assert.deepEqual(widths(doc), [500, 500, 500]);
    return "Checked custom width across pages.";
  });
  for (const i of [59, 60])
    await check(i, async () => {
      await pick(main);
      if (i === 59) await choose("pages-per-sheet", "4");
      const doc = await pdf(await save("Download PDF"), i === 59 ? 1 : 2);
      assert.deepEqual(doc.getPages().map(xObjects), i === 59 ? [3] : [1, 2]);
      return "Checked sheet count and content placement.";
    });
  await check(61, async () => {
    await pick([main, alt]);
    await act("Inspect files");
    assert.match(await output(/3 pages/), /2 pages/);
    return "Checked page counts, copy and text report.";
  });
  await check(62, async () => {
    await fill("plain-text", "Sample\nSecond line");
    const doc = await pdf(await save("Download PDF"), 1);
    assert.ok(content(doc.getPage(0)).includes(hex("Sample")));
    return "Checked text in the PDF content stream.";
  });
  await check(63, async () => {
    await pick(form);
    const d = await pdf(await save("Download PDF"), 2);
    assert.equal(d.getForm().getFields().length, 0);
    assert.ok(xObjects(d.getPage(0)) > 0);
    await choose("flatten-mode", "Image-only pages");
    const large = await PDFDocument.create();
    for (let i = 0; i < 24; i++)
      large.addPage([640, 800]).drawText("Cancel rendering");
    await pick(file("large.pdf", await large.save()));
    await click("Download PDF");
    await act("Cancel rendering");
    assert.match(await status(), /cancelled/i);
    await pick(form);
    const images = await pdf(await save("Download PDF"), 2);
    assert.ok(images.getPages().every((p) => xObjects(p) === 1));
    return "Checked flattened form, cancellation, retry, and image-only pages.";
  });
  const navigate = async () => {
    await pick(main);
    await act("Open PDF");
    await fit(wide);
    await act("Next");
    assert.equal(await field("page").inputValue(), "2");
    await act("Previous");
    assert.equal(await field("page").inputValue(), "1");
    await fill("page", 3);
    await act("Go");
    assert.equal(await field("page").inputValue(), "3");
  };
  await check(127, async () => {
    await navigate();
    await choose("zoom", "200%");
    await fit();
    await fill("find-text-on-a-page", "Chapter 2");
    await act("Find next");
    assert.equal(await field("page").inputValue(), "2");
    assert.match(await work.textContent(), /Match on page 2/);
    return "Checked page navigation, zoom, and wraparound text search.";
  });
  await check(128, async () => {
    await pick(main);
    const images = Object.values(unzipSync(await save("Download images")));
    assert.equal(images.length, 3);
    images.forEach((x) => png(Buffer.from(x)));
    await fill("pages-blank-for-all-", "2");
    await choose("format", "JPG");
    jpeg(await save("Download images"));
    return "Checked three PNGs in ZIP and a single-page JPEG.";
  });
  for (const [i, name, pattern] of [
    [129, "Extract text", /Chapter 3/],
    [130, "Count words", /18 words/],
    [131, "Prepare HTML", /<html.*[\s\S]*Chapter 3/],
    [133, "Compare text", /Index 2/],
  ])
    await check(i, async () => {
      await pick(i === 133 ? [main, alt] : main);
      await act(name);
      await output(pattern);
      return "Compared displayed, copied and downloaded text against test data.";
    });
  await check(132, async () => {
    await pick(nested);
    await act("List attachments");
    const pack = unzipSync(
      await save("Download attachment-assignment.txt as ZIP"),
    );
    assert.equal(strFromU8(Object.values(pack)[0]), "Synthetic text");
    return "Compared archived text to the embedded original.";
  });
  await check(134, async () => {
    await pick(
      file(
        "padded.pdf",
        Buffer.concat([main.buffer, Buffer.alloc(180000, 32)]),
      ),
    );
    await fill("maximum-size-kib-", 110);
    const result = await save("Download smaller PDF");
    await pdf(result, 3);
    assert.ok(result.length <= 110 * 1024);
    return "Reopened all pages and checked the size limit.";
  });
  await check(135, async () => {
    await navigate();
    await q("summary").last().click();
    await act("Add mask");
    await act("Undo on page");
    assert.ok(!(await button("Undo on page").isVisible()));
    assert.equal(await q(".reader-mask").count(), 0);
    await act("Add mask");
    assert.equal(await q(".reader-mask").count(), 1);
    const result = await pdf(await save("Download masked PDF"), 3);
    assert.ok(result.getPages().every((p) => xObjects(p) === 1));
    return "Checked mask add and undo, navigation and three rasterized pages.";
  });

  const csv = "Name,Score\nSample,0012\nSample,0012\nOther,";
  await check(136, async () => {
    await pick(file("data.csv", csv, "text/csv"));
    await page.waitForFunction(() => document.querySelector("textarea").value);
    for (const [task, expected] of [
      ["Validate", /Valid rectangular table/],
      ["Change delimiter", /Name\tScore/],
      ["Find duplicates", /Sample\t0012/],
      ["Keep first", /Other\t""/],
      ["Missing cells", /4\t2\tScore/],
      ["Transpose", /Name\tSample\tSample\tOther/],
      ["Select columns", /Score\tName/],
    ]) {
      await choose("task", task);
      if (task === "Change delimiter") await choose("output-delimiter", "Tab");
      if (task === "Select columns")
        await fill("column-numbers-in-output-order", "2,1");
      await act("Run");
      await output(expected);
    }
    return "Verified all seven tasks, copied and exported output.";
  });
  const workbook = (data) =>
    strFromU8(unzipSync(data)["xl/worksheets/sheet1.xml"]);
  let xlsx, docx, protectedFile;
  await check(137, async () => {
    await pick(
      file("data.TSV", "A\tB\nTest\t0012", "text/tab-separated-values"),
    );
    assert.equal(await field("delimiter").inputValue(), "Tab");
    const tsv = workbook(await save("Download XLSX"));
    assert.equal(tsv.match(/<c /g)?.length, 4);
    await pick(file("data.csv", csv, "text/csv"));
    assert.equal(await field("delimiter").inputValue(), "Comma");
    xlsx = await save("Download XLSX");
    assert.match(workbook(xlsx), /0012/);
    await choose("delimiter", "Semicolon");
    await pick(
      file("another.tsv", "A;B\nTest;0012", "text/tab-separated-values"),
    );
    assert.equal(await field("delimiter").inputValue(), "Semicolon");
    return "Checked TSV columns, manual delimiters and leading zeros in XLSX.";
  });
  await check(138, async () => {
    await pick(
      file(
        "sheet.xlsx",
        xlsx,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    );
    for (const [format, pattern] of [
      ["CSV", /Sample,0012/],
      ["TSV", /Sample\t0012/],
      ["JSON rows", /"0012"/],
      ["JSON objects", /"Score":\s*"0012"/],
    ]) {
      await choose("format", format);
      await act("Convert worksheet");
      const text = await output(pattern);
      if (format.startsWith("JSON")) assert.ok(JSON.parse(text).length >= 3);
    }
    return "Round-tripped text through all four worksheet formats.";
  });
  async function checkPrint(text) {
    const before = await page.evaluate(() => window.printCount || 0);
    await act("Print or save PDF");
    assert.equal(await page.evaluate(() => window.printCount), before + 1);
    await page.emulateMedia({ media: "print" });
    try {
      assert.ok(!(await $("dialog").isVisible()));
      assert.ok((await $("#document-print").innerText()).includes(text));
      if (engine === "chromium") {
        const data = await page.pdf({ format: "Letter" });
        assert.ok((await PDFDocument.load(data)).getPageCount() >= 1);
      }
    } finally {
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    }
    assert.equal(await $("#document-print").count(), 0);
    return engine === "chromium"
      ? "Verified print layout and headless PDF."
      : "Checked print layout. OS print dialog simulated.";
  }
  await check(150, async () => {
    await fill("full-name", "Sample Writer");
    const titles = field("role-degree-or-project");
    await titles.first().fill("First role");
    assert.equal(await q(".doc-editor button:visible").count(), 1);
    await act("Add entry");
    await titles.last().fill("Second role");
    await act("Move up");
    assert.equal(await titles.first().inputValue(), "Second role");
    await act("Remove");
    await act("Remove");
    assert.equal(await button("Undo removal").count(), 1);
    await act("Undo removal");
    await act("Undo removal");
    assert.equal(await titles.first().inputValue(), "Second role");
    const data = await save("Save draft");
    assert.equal(JSON.parse(data).entries.length, 2);
    for (const writer of ["Writer One", "Writer Two"]) {
      await fill("full-name", writer);
      await pick(
        file("draft.json", data, "application/json"),
        0,
        button("Load draft"),
      );
      await page.waitForFunction(
        () =>
          document.querySelector(".doc-sheet h1")?.textContent ===
          "Sample Writer",
      );
      assert.equal(await button("Restore previous draft").count(), 1);
    }
    await act("Restore previous draft");
    assert.equal(await field("full-name").inputValue(), "Writer Two");
    await act("Restore previous draft");
    assert.equal(await field("full-name").inputValue(), "Writer One");
    return (
      "Checked repeated undo, draft imports and order. " +
      (await checkPrint("Writer One"))
    );
  });
  for (const i of [151, 152])
    await check(i, async () => {
      const md = i === 151;
      const text = md
        ? "# Course outline\n\n**Lecture**"
        : "<h1>Course outline</h1><strong>Lecture</strong>";
      await pick(
        file(md ? "test.md" : "test.html", text, "text/plain"),
        0,
        button("Open file"),
      );
      await page.waitForFunction(
        () =>
          document.querySelector(".doc-sheet h1")?.textContent ===
          "Course outline",
      );
      assert.equal((await save("Save source")).toString(), text);
      return (
        "Compared imported and saved source. " +
        (await checkPrint("Course outline"))
      );
    });
  await check(153, async () => {
    await pick(main);
    await q(".doc-page").waitFor();
    await fill("name-or-note", "Student");
    await q(".doc-page").click({ position: { x: 80, y: 120 } });
    const signed = await pdf(
      await slowSave("Download marked PDF", async () => {
        if (await field("page").isEnabled()) {
          await fill("page", 2);
          await field("page").press("Tab");
        }
      }),
      3,
    );
    assert.deepEqual(signed.getPages().map(xObjects), [1, 0, 0]);
    assert.ok(await field("page").isEnabled());
    await choose("mark", "Signature image");
    await pick(front, 1);
    await page.waitForFunction(
      () => !document.querySelector("#status").textContent,
    );
    const stamped = await pdf(await save("Download marked PDF"), 3);
    assert.deepEqual(stamped.getPages().map(xObjects), [1, 0, 0]);
    return "Checked typed and uploaded marks on only the chosen page.";
  });
  for (const i of [154, 155])
    await check(i, async () => {
      await pick([front, back]);
      await q(".scan-result").waitFor();
      await fit(wide);
      if (i === 154) {
        await act("Move down");
        await act("Move up");
      } else await act("Swap");
      await q(".scan-editor summary").click();
      await fill("left-", 6);
      await act("Apply corner");
      await act("Reset corners");
      assert.equal(await field("left-").inputValue(), "0");
      await choose("edit", "Mask");
      await act("Apply mask");
      await act("Undo mask");
      assert.ok(!(await button("Undo mask").isVisible()));
      await act("Apply mask");
      await choose("all-pages", "Black and white");
      await fill("name", "Student");
      await fill("max-pdf-kb", "150");
      const index = field(i === 154 ? "page" : "side");
      png(
        await slowSave("Save current PNG", async () => {
          if (await index.isEnabled())
            await index.selectOption(
              (await index.inputValue()) === "1" ? "0" : "1",
            );
        }),
      );
      const data = await slowSave("Download PDF", async () => {
        if (await field("name").isEnabled()) await fill("name", "Changed");
      });
      await pdf(data, i === 154 ? 2 : 1);
      assert.ok(await index.isEnabled());
      assert.equal(await field("name").inputValue(), "Student");
      assert.ok(data.length <= 150000);
      await act("Remove");
      await act("Start camera");
      await act("Stop camera");
      await act("Start camera");
      await act("Capture photo");
      assert.ok(
        await page.evaluate(() =>
          window.camera.getTracks().every((t) => t.readyState === "ended"),
        ),
      );
      png(await save("Save current PNG"));
      return "Checked controls, file and synthetic camera inputs, PNG and size-limited PDF.";
    });
  await check(161, async () => {
    await pick(main);
    docx = await save("Download DOCX");
    const document = strFromU8(unzipSync(docx)["word/document.xml"]);
    assert.match(document, /Chapter 3/);
    return "Checked last chapter in DOCX.";
  });
  await check(162, async () => {
    await pick(
      file(
        "sample.docx",
        docx,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    );
    await act("Read paragraphs");
    assert.match(
      await field("review-and-edit-paragraphs").inputValue(),
      /Chapter 3/,
    );
    await fill("review-and-edit-paragraphs", "Edited text");
    const doc = await pdf(await save("Download PDF"), 1);
    assert.ok(content(doc.getPage(0)).includes(hex("Edited text")));
    return "Round-tripped DOCX, edited text and checked PDF content.";
  });
  await check(163, async () => {
    await pick(main);
    const deck = unzipSync(await save("Download PPTX"));
    for (let i = 1; i <= 3; i++) {
      assert.ok(deck["ppt/slides/slide" + i + ".xml"]);
      jpeg(Buffer.from(deck["ppt/media/image" + i + ".jpg"]));
    }
    return "Checked three slides and corresponding JPEGs.";
  });
  await check(164, async () => {
    await pick(main);
    await fill("manual-column-breaks-", "50");
    await act("Find table");
    const f = field("review-and-edit-csv");
    assert.match(await f.inputValue(), /Tuesday,0012/);
    await f.fill("Column,Value\nChanged,0042");
    assert.match(workbook(await save("Download XLSX")), /0042/);
    assert.match((await save("Download CSV")).toString(), /Changed,0042/);
    return "Checked inferred columns and edited table in both formats.";
  });

  async function verifyPackLink(name) {
    const url = await q("a.mk-pack-link").getAttribute("href");
    assert.equal(url, "https://begonebot.github.io/MunchKit/" + name);
  }
  await check(171, async () => {
    await pick(main);
    await act("Extract text");
    const text = field("extracted-text-editable");
    assert.match(await text.inputValue(), /Chapter 3/);
    await act("Play");
    assert.match(await page.evaluate(() => window.speaking), /Chapter 1/);
    await act("Pause");
    assert.equal(await page.evaluate(() => window.speaking), "");
    await act("Resume");
    assert.match(await page.evaluate(() => window.speaking), /Chapter/);
    await act("Stop");
    await verifyPackLink("MunchKit-Narration.pack");
    await pick(resolve("docs/MunchKit-Narration.pack"), 1);
    await text.fill("Sample sentence. ".repeat(290));
    await click("Download English WAV");
    await act("Cancel export");
    assert.match(await status(), /cancelled/i);
    await act("Extract text");
    const wav = await save("Download English WAV");
    assert.equal(wav.toString("ascii", 0, 4), "RIFF");
    assert.equal(wav.toString("ascii", 8, 12), "WAVE");
    assert.equal(wav.readUInt32LE(24), 16000);
    assert.ok(wav.length > 16000);
    await act("Forget pack");
    return "Checked PDF text, simulated OS playback, cancellation and real offline WAV export.";
  });
  await check(177, async () => {
    await pick([front, front, front]);
    await verifyPackLink("MunchKit-OCR.pack");
    await pick(resolve("docs/MunchKit-OCR.pack"), 1);
    await loaded("Ready for local recognition");
    await click("Read text");
    await act("Stop");
    assert.match(await status(), /Stopped/);
    await pick(front);
    await act("Read text");
    await output(/DOCUMENT 123/i);
    const data = JSON.parse(await save("Save original OCR JSON"));
    assert.match(data[0].text, /DOCUMENT 123/i);
    await pick(nested);
    await act("Read text");
    assert.match(await field("result").inputValue(), /DOCUMENT 123/i);
    await act("Forget pack");
    return "Ran OCR on PNG and PDF using the offline pack. Checked cancellation, text and original JSON.";
  });
  const pass1 = "Sample PDF 1",
    pass2 = "Sample PDF 2";
  async function changePassword(pass) {
    await fill("new-password", pass);
    await fill("confirm-new-password", pass);
    const data = await save("Download protected PDF");
    assert.match(data.toString("latin1"), /\/Encrypt\b/);
    assert.equal(await field("new-password").inputValue(), "");
    return data;
  }
  await check(178, async () => {
    await pick(main);
    await choose("permissions", "No edits");
    await fill("owner-password", "Sample owner");
    await fill("confirm-owner-password", "Sample owner");
    await changePassword(pass1);
    await choose("permissions", "Allow editing, copying and printing");
    protectedFile = await changePassword(pass1);
    return "Checked two protection modes, encrypted outputs, and cleared fields.";
  });
  await check(179, async () => {
    await pick(file("new.pdf", protectedFile));
    await fill("current-pdf-password", pass1);
    const changed = await changePassword(pass2);
    await pick(file("changed.pdf", changed));
    await choose("action", "Remove password");
    await fill("current-pdf-password", pass2);
    const result = await pdf(await save("Download password-free PDF"), 3);
    assert.deepEqual(widths(result), [300, 310, 320]);
    return "Reopened our synthetic file after changing and removing its known password.";
  });
  await check(180, async () => {
    await pick(nested);
    await act("Find images");
    const data = await save("Download image");
    assert.ok(data.equals(back.buffer));
    const zip = unzipSync(await save("Download all as ZIP"));
    assert.ok(Object.values(zip).some((x) => back.buffer.equals(x)));
    assert.match(strFromU8(zip["report.txt"]), /640/);
    return "Compared individual and zipped JPEG bytes with the original.";
  });
  await check(181, async () => {
    await navigate();
    await q("summary").last().click();
    await act("Place at coordinates");
    await act("Undo on page");
    assert.ok(!(await button("Undo on page").isVisible()));
    assert.equal(await q(".assets-list li").count(), 0);
    for (const kind of ["Highlight", "Outline", "Sticky note", "Text label"]) {
      await choose("mark", kind);
      if (["Sticky note", "Text label"].includes(kind))
        await fill("text-or-comment", "Marker");
      await act("Place at coordinates");
      await act("Page 3");
      await act("Remove " + kind + " on page 3");
      if (["Sticky note", "Text label"].includes(kind))
        await fill("text-or-comment", "Marker");
      await act("Place at coordinates");
    }
    const result = await pdf(await save("Download annotated PDF"), 3);
    assert.ok(content(result.getPage(2)).includes(hex("Marker")));
    assert.ok(result.getPage(2).node.Annots()?.size() >= 1);
    return "Checked four mark types, undo, removal, navigation and annotation data.";
  });
  await check(182, async () => {
    await pick(main);
    await act("Read properties");
    await fill("title", "Temporary");
    await act("Reset edits");
    assert.equal(await field("title").inputValue(), "Sample");
    await fill("title", "New title");
    const result = await pdf(await save("Download updated PDF"), 3);
    assert.equal(result.getTitle(), "New title");
    return "Checked reset and reloaded edited metadata.";
  });
  await check(191, async () => {
    await navigate();
    await act("Add line");
    await fill("line-text", "Study note");
    await q(".pe-tools summary").click();
    await fit(narrow);
    await act("Delete");
    await act("Undo");
    assert.equal(await field("line-text").inputValue(), "Study note");
    await act("Redo");
    assert.ok(!(await field("line-text").isVisible()));
    await act("Undo");
    const doc = await pdf(await save("Download edited PDF"), 3);
    assert.ok(doc.getPages().every((p) => xObjects(p) === 1));
    const large = await PDFDocument.create();
    for (let i = 0; i < 25; i++)
      large.addPage([600, 800]).drawText("Sample " + i);
    await pick(file("cancel.pdf", await large.save()));
    await act("Open PDF");
    await act("Add line");
    await fill("line-text", "Cancel");
    await click("Download edited PDF");
    await act("Cancel");
    assert.match(await status(), /Canceled/);
    return "Checked edits, delete, undo/redo, page navigation, rasterized output and cancellation.";
  });
} finally {
  await browser.close();
}
