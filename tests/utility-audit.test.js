import assert from "node:assert/strict";
import test from "node:test";
import { convertUnit, payment, paymentSchedule } from "../src/bench/math.js";
import { differences, formatDifferences, links } from "../src/bench/text.js";

test("A fixed payment stays fixed through the final month, even on long terms", () => {
  for (const [p, r, m, expected] of [
    [10000, 50, 1200, "1200,416.67,400.00,16.67,0.00"],
    [1e12, 0, 1200, "1200,833333333.33,833333333.33,0.00,0.00"],
    [1200, 12, 2, "2,609.01,602.99,6.03,0.00"],
  ]) {
    const c = payment(p, r, m);
    const rows = paymentSchedule({ r, m, c }).split("\r\n");
    assert.equal(rows.length, m + 1);
    assert.equal(rows.at(-1), expected);
    let balance = p;
    for (const row of rows.slice(1)) {
      const [, amount, principal, interest, remaining] = row
        .split(",")
        .map(Number);
      assert.equal(amount, Number(c.toFixed(2)));
      assert.ok(Math.abs(principal + interest - amount) <= 0.011);
      assert.ok(Math.abs(balance - principal - remaining) <= 0.011);
      assert.ok(remaining >= 0 && remaining <= balance);
      balance = remaining;
    }
  }
});

test("No temperature drift when reporting a unit back to itself", () => {
  for (const [unit, value] of [
    ["°F", 1e-10],
    ["K", 1e-12],
  ]) {
    assert.equal(convertUnit("Temperature", value, unit, unit), value);
  }
});

test("Links nested inside Markdown or punctuation retain balanced path delimiters", () => {
  const first = "https://example.org/a_(b)";
  const second = "http://[::1]";
  const text = "(((" + first + "))). [" + second + "] and (" + first + ").";
  assert.equal(links(text, "Unique URLs"), first + "\n" + second);
  assert.equal(
    links(text, "Every occurrence"),
    [first, second, first].join("\n"),
  );
  assert.equal(links(text, "Hosts"), "example.org\n[::1]");
});

test("Downloaded line differences mark each line and show missing final newlines", () => {
  const left = "same\nbefore\nold\n",
    right = "same\nafter\nnew\n";
  const diff = (a, b) => formatDifferences(differences(a, b, "Lines"), "Lines");
  assert.equal(diff(left, right), "  same\n− before\n− old\n+ after\n+ new");
  assert.equal(
    diff("abc", "abc\n"),
    "− abc\n\\ No newline at end of file\n+ abc",
  );
  assert.equal(diff("a\n\nb", "a\n\nb"), "  a\n  \n  b");
});
