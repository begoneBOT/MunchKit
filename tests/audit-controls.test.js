import assert from "node:assert/strict";
import test from "node:test";
import { checkControls } from "../scripts/audit-controls.mjs";

const save = { tool: "Graph", name: "Save PNG" };
const offer = { ...save, kind: "offered" };
const click = { ...save, kind: "click" };

test("An automatic save or a click in another tool cannot cover a missed button", () => {
  for (const wrong of [
    { ...save, kind: "auto" },
    { ...click, tool: "Image" },
  ])
    assert.throws(
      () => checkControls([offer, wrong], ["Graph"]),
      /trusted click/,
    );
  assert.deepEqual(checkControls([offer, offer, click], ["Graph"]), {
    Graph: 1,
  });
});

test("Progress text can change without hiding an untested set switch", () => {
  const set = {
    tool: "MunchRecall",
    name: "Biology 0 / 6",
    control: "current set",
  };
  const events = [
    { ...set, kind: "offered" },
    { ...set, kind: "click", name: "Biology 3 / 6" },
  ];
  assert.equal(checkControls(events, ["MunchRecall"]).MunchRecall, 1);
  events.push({ ...set, kind: "offered", control: "switch set" });
  assert.throws(() => checkControls(events, ["MunchRecall"]), /trusted click/);
});

test("Randomized answer text cannot stand in for a different choice position", () => {
  const slot = { tool: "MunchRecall", name: "1Paris", control: "choice 1" };
  const events = [
    { ...slot, kind: "offered" },
    { ...slot, kind: "click", name: "1Oslo" },
  ];
  assert.equal(checkControls(events, ["MunchRecall"]).MunchRecall, 1);
  events.push({
    ...slot,
    kind: "offered",
    name: "2Paris",
    control: "choice 2",
  });
  assert.throws(() => checkControls(events, ["MunchRecall"]), /trusted click/);
});

test("Overflow and unobserved tools fail the desktop check", () => {
  assert.throws(() => checkControls([], ["Graph"]), /No control observations/);
  assert.throws(
    () =>
      checkControls([offer, click, { ...save, kind: "overflow" }], ["Graph"]),
    /overflowed/,
  );
});
