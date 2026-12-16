// Offline MunchRecall journeys. Run with node scripts/audit-study.mjs.
// IndexedDB belongs to a fresh test profile. Print and speech never reach the OS.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import { parsePairs } from "../src/study/engine.js";
import { audit, engine, site } from "./audit-harness.mjs";
import { trace } from "./audit-trace.mjs";

const url = engine === "firefox" ? site : "https://study.invalid/toolbox/";
async function prepare(context) {
  if (url !== site) {
    await context.route(url, (route) =>
      route.fulfill({
        path: resolve("docs/index.html"),
        contentType: "text/html",
      }),
    );
  }
  await context.addInitScript(() => {
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => [
        { lang: "en-US", localService: true, name: "Local test voice" },
      ],
      speak(item) {
        window.reading = item.text;
      },
      cancel() {
        window.reading = "";
      },
    });
    Object.defineProperties(window, {
      speechSynthesis: { value: synth },
      SpeechSynthesisUtterance: {
        value: class {
          constructor(text) {
            this.text = text;
          }
        },
      },
    });
  });
}

async function study({
  page,
  context,
  q,
  btn,
  field,
  start,
  done,
  mark,
  click,
  resize,
  download,
}) {
  page.setDefaultTimeout(18000);
  const names = () => q(".set-link b").allTextContents();
  const fill = (name, text) => field(name).fill(text);
  const quiet = () => q(".study-space:not([inert])").waitFor();
  const saved = () =>
    page.getByText("Saved in this browser", { exact: true }).waitFor();
  const blank = () => field("Questions and answers").waitFor();
  const results = () => q(".sr-stats b").allTextContents();
  const backup = async (name = "Save set", filename = "MunchRecall.json") =>
    JSON.parse(await download(name, filename));
  async function confirm(action, accept = true) {
    let response;
    page.once("dialog", (dialog) => {
      response = dialog.type();
      return accept ? dialog.accept() : dialog.dismiss();
    });
    await action();
    assert.equal(response, "confirm");
    mark(accept ? "Confirm" : "Dismiss");
  }
  async function newSet() {
    await saved();
    await click("New set");
    await blank();
    await quiet();
  }
  async function reload() {
    await saved();
    await page.reload();
    if (!(await q("dialog[open]").count())) await q('[data-open="3"]').click();
    await saved();
    mark("Reload");
  }
  async function remove() {
    await confirm(() => click("Delete set"));
    await blank();
    await page
      .getByText("Autosave ready in this browser", { exact: true })
      .waitFor();
  }
  async function openFile(name, bytes) {
    await click("Open file");
    const [picker] = await Promise.all([
      page.waitForEvent("filechooser"),
      q(".recall input[type=file]").click(),
    ]);
    await picker.setFiles({
      name,
      buffer: Buffer.from(bytes),
      mimeType: name.endsWith(".json") ? "application/json" : "text/csv",
    });
    await saved();
    mark("Load " + name);
  }
  async function switchTo(title) {
    const row = q(".set-link").filter({
      has: page.getByText(title, { exact: true }),
    });
    await row.click();
    await quiet();
    await saved();
    assert.equal(await row.getAttribute("aria-current"), "true");
    mark("Switch set");
  }
  async function layout() {
    for (const [width, height] of [
      [1440, 900],
      [761, 540],
      [760, 540],
      [520, 400],
      [1024, 650],
    ]) {
      await resize(width, height);
      const bad = await page.evaluate(() => {
        const fail = [];
        const target =
          ".set-list,.set-rail,.study-main,.sr-stats,.sr-exercise,.sr-switch,.study-picture,.import-preview,.study-space button";
        for (const e of document.querySelectorAll(target)) {
          if (e.scrollWidth > e.clientWidth + 2 && e.getClientRects().length)
            fail.push(e.className + " " + (e.scrollWidth - e.clientWidth));
        }
        return fail;
      });
      assert.deepEqual(
        bad,
        [],
        "Study layout at " + width + "px: " + bad.join(", "),
      );
    }
    mark("Desktop resize");
  }
  async function print(button, questions, answers, images = 0) {
    await page.evaluate(() => {
      window.auditPrint = false;
    });
    await click(button);
    await page.waitForFunction(() => window.auditPrint);
    await page.emulateMedia({ media: "print" });
    try {
      assert.equal(await q("dialog").isVisible(), false);
      assert.deepEqual(
        await q("#study-print section:first-child li").allTextContents(),
        questions,
      );
      assert.deepEqual(
        await q("#study-print section:last-child li").allTextContents(),
        answers,
      );
      assert.equal(await q("#study-print img").count(), images);
      if (engine === "chromium") {
        const file = await PDFDocument.load(
          await page.pdf({ format: "Letter" }),
        );
        assert.ok(file.getPageCount() >= 2, "Answer key needs its own page");
      }
    } finally {
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    }
    assert.equal(await q("#study-print").count(), 0);
  }
  async function card(index) {
    // Editor pages each show ten sequential rows.
    await q(".sr-line")
      .nth((index - 1) % 10)
      .click();
    mark("Edit row " + index);
    await field("Question").waitFor();
  }
  async function write(text, next) {
    await fill("Your answer", text);
    await click("Check answer");
    await click(next);
  }
  async function read(text) {
    await click("Listen");
    assert.equal(await page.evaluate(() => window.reading), text);
    await click("Stop");
    assert.equal(await page.evaluate(() => window.reading), "");
  }
  const overview = () => click("‹ Study set");
  await start(4);
  await blank();

  await fill("Questions and answers", "Unfinished :: list");
  await confirm(() => click("Try 6 cards"), false);
  await newSet();
  await switchTo("List draft");
  assert.equal(
    await field("Questions and answers").inputValue(),
    "Unfinished :: list",
  );
  mark("Restore list draft");
  await click("Add card");
  await fill("Question", "Temporary question");
  await fill("Answer", "Temporary answer");
  await confirm(() => click("Save card"), false);
  await newSet();
  await switchTo("Card draft");
  assert.equal(await field("Question").inputValue(), "Temporary question");
  assert.equal(await field("Answer").inputValue(), "Temporary answer");
  mark("Restore card draft");
  await click("Cancel");
  await confirm(() => click("Clear draft"), false);
  assert.match(await field("Questions and answers").inputValue(), /Unfinished/);
  await confirm(() => click("Clear draft"));
  await click("Try 6 cards");
  assert.equal((await backup()).cards.length, 6);
  await click("Flashcards");
  await click("Start studying");
  await read("Which data structure uses first in, first out?");
  await click("Show answer");
  await read("Queue");
  await click("Listen");
  await click("Got it");
  assert.equal(await page.evaluate(() => window.reading), "");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await q(".sr-counter").textContent(), "3 / 6");
  mark("Flashcard keyboard");
  // Selecting the current set opens its overview without losing the round.
  await switchTo("Computer science · Basics");
  await click("Resume");
  assert.equal(await q(".sr-counter").textContent(), "3 / 6");
  mark("Reopen active set");
  await overview();
  await confirm(() => click("Delete set"), false);
  await remove();

  // Test both Quizlet defaults and custom separators, including literal headings.
  await click("Quizlet");
  for (const [side, row] of [
    [",", ";"],
    ["-", "\n"],
    [" - ", ";"],
    ["\n", "\n\n"],
    ["\t", "\n"],
  ]) {
    await q(".recall select").nth(0).selectOption(side);
    await q(".recall select").nth(1).selectOption(row);
    await fill("Quizlet export", "One" + side + "1" + row + "Two" + side + "2");
    assert.deepEqual(await q(".import-preview span").allTextContents(), [
      "One",
      "1",
      "Two",
      "2",
    ]);
    assert.ok(await btn("Import set").isEnabled());
  }
  mark("Quizlet separator presets");
  await fill("Quizlet export", "Term\tDefinition\nJapan\tTokyo");
  assert.match(await q(".import-preview").textContent(), /^2 cards/);
  await click("Import set");
  await click("Edit cards");
  assert.deepEqual(await q(".sr-line b").allTextContents(), ["Term", "Japan"]);
  await card(1);
  await click("Cancel");
  await click("Edit cards");
  await card(2);
  await click("Cancel");
  await remove();
  await click("Quizlet");
  await fill("Quizlet export", "X\tY");
  assert.equal(await q(".import-preview b").textContent(), "1 card · Preview");
  await confirm(() => click("Clear draft"));
  await fill("Quizlet export", "Term=>Definition||Beta=>B||Gamma=>C||Delta=>D");
  assert.ok(await btn("Import set").isDisabled());
  for (const [i, label, value] of [
    [0, "term and definition", "=>"],
    [1, "cards", "||"],
  ]) {
    await q(".recall select").nth(i).selectOption("custom");
    await fill("Custom between " + label, value);
  }
  mark("Custom Quizlet separators");
  await reload();
  assert.match(await q(".import-preview").textContent(), /^4 cards/);
  await click("Import set");
  await fill("Set name", "A".repeat(120));
  await fill("Class", "B".repeat(80));
  await saved();
  await layout();
  await newSet();
  await resize(520, 400);
  await switchTo("A".repeat(120));
  assert.equal(await field("Class").inputValue(), "B".repeat(80));
  mark("Open long title");
  await fill("Set name", "Terms");
  await fill("Class", "Study methods");
  const fronts = ["Term", "Beta", "Gamma", "Delta"],
    backs = ["Definition", "B", "C", "D"];
  const cards = fronts.map((front, i) => ({ front, back: backs[i] }));
  const deck = await backup();
  assert.deepEqual(deck.cards, cards);
  assert.equal(deck.subject, "Study methods");
  await field("Shuffle").check();
  await field("Swap sides").check();
  await print("Print practice test", backs, fronts);
  await field("Shuffle").uncheck();
  await field("Swap sides").uncheck();
  mark("Shuffle and swap");
  await click("Written");
  await click("Start studying");
  await write("Definition", "Mark missed");
  await write("B, approximately", "Count as correct");
  await write("c", "Next card");
  const pending = "private pending answer";
  await fill("Your answer", pending);
  const regular = await download("Save set", "MunchRecall.json");
  assert.deepEqual(JSON.parse(regular).round.answers, [false, true, true]);
  assert.ok(!regular.includes(pending));
  await reload();
  await click("Resume");
  assert.equal(await field("Your answer").inputValue(), pending);
  await click("Check answer");
  await click("See results");
  assert.deepEqual(await results(), ["2 / 4", "0", "2"]);
  await layout();
  await print(
    "Print remaining questions",
    ["Term", "Delta"],
    ["Definition", "D"],
  );
  const misses = [cards[0], cards[3]];
  assert.deepEqual(
    (await backup("Save missed set", "MunchRecall-missed.json")).cards,
    misses,
  );
  const csv = await download("Download missed CSV", "MunchRecall-missed.csv");
  assert.deepEqual(parsePairs(csv.toString()), misses);
  await click("Retry 2 missed");
  await write("Definition", "Next card");
  await write("D", "See results");
  assert.deepEqual(await results(), ["2 / 4", "2", "0"]);
  await click("Study again");
  await click("Results");
  await click("Review first misses");
  await write("Definition", "Next card");
  await write("D", "See results");
  await overview();
  await click("Review first misses");
  await overview();
  await confirm(() => click("+ Add card"), false);
  await click("Multiple choice");
  await confirm(() => click("Start new round"), false);
  await confirm(() => click("Start new round"));
  // Choices move on every card. Visit every position, including both a
  // guaranteed correct and a guaranteed incorrect choice, without seeding it.
  const grades = [];
  const unused = new Set([0, 1, 2, 3]);
  for (let i = 0; i < 4; i++) {
    const options = await q(".sr-pick div").allTextContents();
    assert.deepEqual([...options].sort(), [...backs].sort());
    const index = [...unused].find((n) =>
      i === 0
        ? options[n] === backs[i]
        : i === 1
          ? options[n] !== backs[i]
          : true,
    );
    assert.ok(unused.delete(index));
    const pick = q(".sr-pick").nth(index);
    grades.push(options[index] === backs[i]);
    await pick.click();
    mark("Choose option " + (index + 1));
    assert.equal(await q(".sr-good").count(), +grades.at(-1));
    assert.equal(await q(".sr-bad").count(), +!grades.at(-1));
    await click(i === 3 ? "See results" : "Next card");
  }
  assert.deepEqual(grades.slice(0, 2), [true, false]);
  mark("Check both choice grades");
  assert.deepEqual((await backup()).round.answers, grades);
  await overview();

  await newSet();
  await openFile("Mistakes.csv", csv);
  assert.deepEqual((await backup()).cards, misses);
  await remove();
  await openFile("Round.json", regular);
  assert.equal(await field("Your answer").inputValue(), "");
  await overview();
  await fill("Set name", "Restored");
  await fill("Class", "History");
  await saved();
  await fill("Find sets or classes", "Unlisted subject");
  assert.deepEqual(await names(), []);
  assert.equal(await q(".set-list p").textContent(), "No matching sets.");
  mark("Empty class search");
  await fill("Find sets or classes", "Study methods");
  assert.deepEqual(await names(), ["Terms"]);
  await switchTo("Terms");
  await click("Results");
  assert.deepEqual((await backup()).round.answers, grades);
  const remaining = grades.filter((value) => !value).length;
  await click("Retry " + remaining + " missed");
  assert.equal(await q(".sr-counter").textContent(), "1 / " + remaining);
  await switchTo("Restored");
  await click("Resume");
  assert.equal(await q(".sr-counter").textContent(), "4 / 4");

  // Work through both pages of the editor, then confirm deletion is isolated.
  await newSet();
  await click("Paste list");
  const rows = Array.from(
    { length: 11 },
    (_, i) => "Item " + (i + 1) + " :: Answer " + (i + 1),
  );
  await fill("Questions and answers", rows.join("\n"));
  await click("Create set");
  await fill("Set name", "Pagination");
  for (let i = 1; i <= 11; i++) {
    await click("Edit cards");
    if (i > 10) {
      await click("Next 10");
      await click("Previous");
      await click("Next 10");
    }
    await card(i);
    assert.equal(await field("Question").inputValue(), "Item " + i);
    if (i === 1) {
      await fill("Answer", "Edited");
      await click("Save card");
    } else if (i === 11) {
      await confirm(() => click("Remove card"), false);
      await confirm(() => click("Remove card"));
    } else await click("Cancel");
  }
  const edited = await backup();
  assert.equal(edited.cards.length, 10);
  assert.equal(edited.cards[0].back, "Edited");
  await click("Edit cards");
  await click("+ Add card");
  await click("Cancel");
  await click("+ Add card");
  await click("Cancel");
  await remove();
  assert.deepEqual((await names()).sort(), ["Restored", "Terms"]);

  const png = Buffer.from(
    await page.evaluate(() => {
      const image = document.createElement("canvas");
      image.width = 340;
      image.height = 120;
      const ctx = image.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 340, 120);
      ctx.fillStyle = "black";
      ctx.font = "28px sans-serif";
      ctx.fillText("Example card", 40, 70);
      return image.toDataURL().split(",")[1];
    }),
    "base64",
  );
  async function imageSide(side) {
    const part = page.getByRole("group", {
      name: side + " image",
      exact: true,
    });
    const action = async (name) => {
      await part.getByRole("button", { name, exact: true }).click();
      mark(side + " · " + name);
    };
    async function picture(name) {
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser"),
        action(name),
      ]);
      await picker.setFiles({
        name: "sample.png",
        buffer: png,
        mimeType: "image/png",
      });
      await part
        .getByRole("status")
        .filter({
          hasText: name === "Append image" ? "Images joined." : "Image ready.",
        })
        .waitFor();
    }
    await picture("Add image");
    await picture("Replace image");
    await action("Remove");
    await picture("Add image");
    await picture("Append image");
    await action("Crop");
    await action("Cancel");
    await action("Crop");
    await part.getByRole("slider").first().press("ArrowRight");
    await action("Apply crop");
    await part
      .getByRole("status")
      .filter({ hasText: "Crop applied." })
      .waitFor();
    const height = await part.locator("img").evaluate(async (img) => {
      await img.decode();
      return img.naturalHeight;
    });
    assert.ok(height > 120 && height < 240);
  }
  await click("Add card");
  await fill("Question", "Photo");
  await fill("Answer", "Answer text");
  await imageSide("Question");
  await imageSide("Answer");
  await layout();
  await click("Save & add another");
  assert.equal(
    await q(".set-link[aria-current=true] small").textContent(),
    "1 card",
  );
  await fill("Question", "Another");
  await fill("Answer", "Second");
  await q(".set-link[aria-current=true]").click();
  assert.equal(await field("Question").inputValue(), "Another");
  assert.equal(await field("Answer").inputValue(), "Second");
  mark("Open current set without clearing an unfinished card");
  await reload();
  assert.equal(await field("Question").inputValue(), "Another");
  await click("Save card");
  await fill("Set name", "Photos");
  assert.ok(await btn("Written").isDisabled());
  assert.ok(await btn("Multiple choice").isDisabled());
  const pictured = await backup();
  for (const side of ["front", "back"])
    assert.match(
      pictured.cards[0][side + "Image"],
      /^data:image\/jpeg;base64,/,
    );
  await print(
    "Print practice test",
    ["Photo", "Another"],
    ["Answer text", "Second"],
    2,
  );
  await click("Start studying");
  assert.equal(await q(".sr-face img").count(), 1);
  await click("Show answer");
  assert.equal(await q(".sr-face img").count(), 2);
  await click("Missed it");
  await click("Show answer");
  await click("Got it");
  assert.ok(!(await btn("Download missed CSV").count()));
  const imageMisses = await backup(
    "Save missed set",
    "MunchRecall-missed.json",
  );
  assert.deepEqual(imageMisses.cards, [pictured.cards[0]]);
  await click("Retry 1 missed");
  await click("Show answer");
  await click("Got it");
  await overview();
  await remove();

  // A second page in this same isolated browser saves a newer revision.
  // Check that both the separate copy and the private file keep pending work.
  await click("Paste list");
  await fill("Questions and answers", "One :: 1\nTwo :: 2");
  await click("Create set");
  await fill("Set name", "Counting");
  await click("Written");
  await click("Start studying");
  await write("1", "Next card");
  await saved();
  const other = await context.newPage();
  if (process.env.AUDIT_TRACE) await trace(other);
  const errors = [];
  other.on("pageerror", (err) => errors.push(err.message));
  try {
    await other.goto(url + "#munchrecall");
    await other.getByRole("button", { name: "Resume", exact: true }).waitFor();
    await other.getByLabel("Set name", { exact: true }).fill("Newer name");
    await other.getByText("Saved in this browser", { exact: true }).waitFor();
  } finally {
    await other.close();
  }
  assert.deepEqual(errors, []);
  await fill("Your answer", pending);
  await q(".sr-save.warning").waitFor();
  await layout();
  const recovery = await download(
    "Download private recovery",
    "MunchRecall-private.json",
  );
  const progress = JSON.parse(recovery).progress.deck.round;
  assert.deepEqual(progress.answers, [true]);
  assert.equal(progress.pendingAnswer, pending);
  assert.ok(
    !(await download("Save set", "MunchRecall.json")).includes(pending),
  );
  await click("Keep as new set");
  await saved();
  assert.equal(await field("Your answer").inputValue(), pending);
  await reload();
  await click("Resume");
  assert.equal(await field("Your answer").inputValue(), pending);
  await newSet();
  await openFile("Private.json", recovery);
  assert.equal(await field("Your answer").inputValue(), pending);
  assert.deepEqual((await names()).sort(), [
    "Counting",
    "Counting (copy)",
    "Newer name",
    "Restored",
    "Terms",
  ]);
  await switchTo("Counting (copy)");
  await click("Resume");
  assert.equal(await field("Your answer").inputValue(), pending);
  mark("Resume recovered copy");
  await switchTo("Newer name");
  await click("Resume");
  assert.equal(await field("Your answer").inputValue(), "");
  await saved();
  await done(
    "Tested all study modes, Quizlet and CSV, editor images, print layout, simulated speech, class switching, reload and recovery in two tabs.",
  );
}

await audit(study, { url, prepare });
