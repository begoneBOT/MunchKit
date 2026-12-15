import assert from "node:assert/strict";
import test from "node:test";
import { nextReview, reviewLabel } from "../src/study/review.js";

test("next review follows local days across DST and year boundaries", () => {
  for (const [start, expected] of [
    ["2026-03-07T23:45", "2026-03-08"],
    ["2026-11-01T00:15", "2026-11-02"],
    ["2026-12-31T23:59", "2027-01-01"],
    ["2028-02-28T12:00", "2028-02-29"],
  ]) {
    const now = new Date(start);
    assert.equal(nextReview(now), expected);
    assert.equal(now.getTime(), Date.parse(start));
    assert.equal(reviewLabel(expected, now), "Review tomorrow");
  }
});

test("review labels distinguish due dates and ignore invalid input", () => {
  const now = new Date(2026, 2, 8, 23);
  assert.equal(reviewLabel("2026-03-07", now), "Review overdue");
  assert.equal(reviewLabel("2026-03-08", now), "Review today");
  assert.equal(reviewLabel("2026-03-10", now), "Review Mar 10, 2026");
  for (const due of [
    undefined,
    null,
    "",
    1,
    "2026-02-29",
    "2026-13-01",
    "2026-3-8",
  ]) {
    assert.equal(reviewLabel(due, now), "");
  }
});
