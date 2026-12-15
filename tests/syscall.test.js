import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./helpers.js";
test("MIPS O32 decimal, hex, gaps and paging", async (t) => {
  const { w, open, q, all, input } = app(t);
  open("Syscall table");
  const count = () => q(".abi span").textContent;
  assert.equal(count(), "1–40 of 436");
  const [prev, next] = w.document.querySelectorAll(".abi button");
  for (let i = 0; i < 11; i++) next.click();
  assert.equal(count(), "401–436 of 436");
  assert.ok(next.disabled);
  prev.click();
  assert.equal(count(), "361–400 of 436");
  for (const s of ["4003", "0xFA3", "__NR_read"]) {
    await input(".abi input", s);
    assert.equal(q(".abi summary").textContent, "read");
    assert.match(q(".abi tbody").textContent, /size_t count/);
  }
  await input(".abi input", "4415");
  assert.equal(count(), "0 matches");
  await input(".abi input", "");
  q(".abi select").selectedIndex = 2;
  q(".abi select").dispatchEvent(new w.Event("change"));
  assert.equal(count(), "1–33 of 33");
});
