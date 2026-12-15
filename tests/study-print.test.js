import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { printPractice } from "../src/study/print.js";

const image = "data:image/png;base64,YWJj";
const data = {
  title: "<i>Practice</i>",
  cards: [
    { front: "First", back: "One", backImage: image },
    { front: "Skip this", back: "Skip that" },
    { front: "<b>Third</b>", back: "Three" },
  ],
  indices: [2, 0],
};

function setup(t) {
  const dom = new JSDOM("<body><dialog open><button>Print</button></dialog>");
  const { window } = dom;
  const { document } = window;
  Object.assign(globalThis, { window, document });
  t.after(() => {
    window.close();
    delete globalThis.window;
    delete globalThis.document;
  });
  document.querySelector("button").focus();
  let decoded = 0;
  window.HTMLImageElement.prototype.decode = async () => {
    await Promise.resolve();
    decoded++;
  };
  const sheet = () => document.querySelector("#study-print");
  window.print = () => {
    assert.equal(decoded, sheet().querySelectorAll("img").length);
  };
  return { window, document, sheet };
}

test("Printed questions preserve selection order, keep answers separate and render literal text", async (t) => {
  const { window, document, sheet } = setup(t);
  const before = document.body.innerHTML;
  const focus = document.activeElement;
  await printPractice(data);
  const [questions, key] = sheet().children;
  const lines = (section) =>
    [...section.querySelectorAll("li")].map((li) => li.textContent);
  assert.deepEqual(lines(questions), ["<b>Third</b>", "First"]);
  assert.deepEqual(lines(key), ["Three", "One"]);
  assert.equal(questions.querySelector("img,li b,h2 i"), null);
  assert.equal(key.querySelector("img").src, image);
  assert.equal(key.querySelector("h2").textContent, data.title);
  assert.equal(document.activeElement, focus);
  window.dispatchEvent(new window.Event("afterprint"));
  assert.equal(document.body.innerHTML, before);
  assert.equal(document.activeElement, focus);
});

test("Reverse prints images on the correct side and cleans up on dialog close", async (t) => {
  const { window, document, sheet } = setup(t);
  await printPractice({ ...data, reverse: true });
  const [questions, key] = sheet().children;
  assert.equal(questions.querySelector("li").textContent, "Three");
  assert.equal(questions.querySelector("img").src, image);
  assert.equal(key.querySelector("img"), null);
  document.querySelector("dialog").dispatchEvent(new window.Event("close"));
  assert.equal(sheet(), null);
});

test("Empty, invalid and unreadable selections never print partial sheets", async (t) => {
  const { window, sheet } = setup(t);
  window.print = () => assert.fail("Unexpected print");
  await assert.rejects(printPractice({ ...data, indices: [] }), /valid card/);
  await assert.rejects(
    printPractice({ ...data, indices: [0, 9] }),
    /valid card/,
  );
  await assert.rejects(
    printPractice({
      cards: [{ frontImage: "https://example.org/test.png" }],
      indices: [0],
    }),
    /local PNG/,
  );
  window.HTMLImageElement.prototype.decode = async () => {
    throw Error();
  };
  await assert.rejects(printPractice(data), /image could not/);
  assert.equal(sheet(), null);
});

test("A print error or missing afterprint cannot leave the worksheet in place", async (t) => {
  const { window, document, sheet } = setup(t);
  window.print = () => {
    throw Error("Printer unavailable");
  };
  await assert.rejects(printPractice(data), /Printer unavailable/);
  assert.equal(sheet(), null);
  window.print = () => {};
  await printPractice(data);
  assert.ok(sheet());
  document.dispatchEvent(new window.Event("pointerdown"));
  assert.equal(sheet(), null);
});
