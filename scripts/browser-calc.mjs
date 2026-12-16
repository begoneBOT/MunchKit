import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkCalculatorApps } from "./browser-calc-apps.mjs";

// Hit-test the cap, both corners and the secondary legends, including the
// non-rectangular looking arrow cluster. Every sampled point must resolve to
// exactly the same button, even with the dialog open on a small laptop.
async function hitTest(page, width, height, handheld, layer) {
  const result = await page.locator(".calc").evaluate(async (root) => {
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
    const dialog = root.closest("dialog"),
      misses = [],
      clipped = [];
    const keys = [...root.querySelectorAll(".ck")];
    for (const key of keys) {
      const { x, y, width, height } = key.getBoundingClientRect();
      if (
        width < 28 ||
        height < 28 ||
        key.disabled ||
        key.querySelector("span").scrollWidth > width + 1
      )
        clipped.push(key.dataset.key);
      for (const a of [5, width / 2, width - 5]) {
        for (const b of [5, height / 2, height - 5]) {
          if (document.elementFromPoint(x + a, y + b)?.closest(".ck") !== key)
            misses.push(key.dataset.key);
        }
      }
    }
    const face = root
      .querySelector(".calc-face:not([hidden])")
      .getBoundingClientRect();
    const saves = [...root.querySelectorAll(".plot-actions button")];
    for (const b of saves) {
      const r = b.getBoundingClientRect();
      if (
        r.bottom > face.bottom + 1 ||
        r.y < face.y - 1 ||
        !b.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
      )
        clipped.push(b.textContent);
    }
    for (const b of root.querySelectorAll(".calc-layout,.calc-expand")) {
      const r = b.getBoundingClientRect();
      if (
        !b.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
      )
        clipped.push(b.textContent);
    }
    return {
      keys: keys.length,
      misses,
      clipped,
      overflow:
        dialog.scrollWidth > dialog.clientWidth + 2 ||
        dialog.scrollHeight > dialog.clientHeight + 2,
    };
  });
  assert.deepEqual(
    result,
    { keys: 50, misses: [], clipped: [], overflow: false },
    [width, height, handheld, layer].join(" "),
  );
}

export async function checkCalculator({ page, open, click, exportBytes }) {
  const view = page.viewportSize(),
    q = (s) => page.locator(s);
  const main = q(".calc");
  const keys = async (...names) => {
    for (const name of names) await q('.ck[data-key="' + name + '"]').click();
  };
  const mode = async (name) =>
    assert.equal(await main.getAttribute("data-mode"), name);
  const answer = async (value) =>
    assert.equal(await q(".calc-answer").textContent(), value);
  const input = q(".calc-entry input");
  await open("MunchCalc");
  if (await q(".calc-handheld").count()) await click("Wide layout");
  for (const [width, height] of [
    [1280, 720],
    [900, 740],
    [1024, 640],
    [1366, 768],
    [1440, 960],
    [1920, 1080],
    // The CSS pixel area available on a desktop shrinks with browser zoom.
    [1280, 626],
    [1093, 614],
    [1024, 576],
    [960, 540],
    [853, 480],
    [800, 450],
    [768, 500],
    [720, 480],
    [640, 400],
  ]) {
    await page.setViewportSize({ width, height });
    await keys("Graph");
    await hitTest(page, width, height, false, "Graph");
    await keys("Trace");
    await hitTest(page, width, height, false, "Trace");
    await keys("ON");
    if (height < 640) {
      await keys("2nd");
      await hitTest(page, width, height, false, "2nd");
      await keys("2nd", "Alpha");
      await hitTest(page, width, height, false, "Alpha");
      await keys("Alpha");
    }
    if (height < 540) continue;
    await click("Handheld");
    await hitTest(page, width, height, true, "Calculate");
    await click("Wide layout");
  }
  // A completed save adds a retry link to the header. Neither the link
  // nor the keyboard may slide below the fold as a result.
  await keys("Graph");
  const smallGraph = await exportBytes("Save PNG");
  await hitTest(page, 640, 400, false, "after save");
  const [retry] = await Promise.all([
    page.waitForEvent("download"),
    q("#save-result").click(),
  ]);
  assert.deepEqual(await readFile(await retry.path()), smallGraph);
  await retry.delete();
  await keys("ON");
  await page.setViewportSize({ width: 1280, height: 720 });
  // Reach degrees from the keypad without stepping through 11 decimals.
  await keys("Mode", "Down", "Down", "Right", "Enter");
  await mode("Mode");
  assert.equal(
    await page
      .getByRole("button", { name: "Degree", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await keys("Enter", "sin", "9", "0", "Enter");
  await answer("1");
  await keys("Mode", "Down", "Down", "Left", "Enter", "Enter", "Clear");
  await keys("2nd");
  await hitTest(page, 1280, 720, false, "2nd");
  await keys("2nd", "Alpha");
  await hitTest(page, 1280, 720, false, "Alpha");
  await keys("Alpha");
  // Click within the small legend, away from the cap.
  await q('.ck[data-key="9"]').click({ position: { x: 5, y: 5 } });
  await keys("2nd", "x²");
  assert.equal(await input.inputValue(), "9√(");
  await keys("Clear", "7", "STO→", "Alpha", "Math", "Enter");
  await answer("7");
  await keys("×", "3", "Enter");
  await answer("21");
  await keys("(", "−", "2", ")", "Enter");
  await answer("-2");
  await keys("2nd", "^", "÷", "2", "Enter");
  assert.ok(
    Math.abs(Number(await q(".calc-answer").textContent()) - Math.PI / 2) <
      1e-10,
  );
  await keys("Clear", "2nd", "sin", "1", ")", "Enter");
  assert.ok(
    Math.abs(Number(await q(".calc-answer").textContent()) - Math.PI / 2) <
      1e-10,
  );
  await keys("Clear", "3", "÷", "8", "Enter");
  await answer("0.375");
  await click("a⁄b");
  await answer("3/8");
  await click("0.00");
  await answer("0.375");
  await keys("Y=", "3", "X,T,θ,n", "−", "2", "Graph");
  await mode("Graph");
  assert.match(
    await q(".calc-chart path").first().getAttribute("d"),
    /L360,282\.00/,
  );
  await click("Split");
  await mode("Split");
  const marker = q('.calc-plot tr[aria-current="true"]');
  assert.equal(await marker.locator("th").textContent(), "0");
  await keys("Right");
  assert.equal(await marker.locator("td").textContent(), "1");
  await keys("Left");
  await click("Full graph");
  const svg = await exportBytes("Save SVG"),
    png = await exportBytes("Save PNG");
  assert.match(svg.toString(), /<svg/);
  assert.match(svg.toString(), /3x/);
  assert.equal(png.readUInt32BE(), 0x89504e47);
  await keys("2nd", "Graph");
  await mode("Table");
  assert.equal(await q(".calc-table td").first().textContent(), "-14");
  const table = await exportBytes("Save CSV");
  assert.match(table.toString(), /-4,-14/);
  await click("Next");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await mode("Trace");
  const trace = q('[data-plot-number="Trace x"]');
  assert.equal(await trace.inputValue(), "7");
  await trace.fill("2");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  assert.equal(await trace.inputValue(), "2.2");
  await keys("2nd", "Trace");
  await mode("Calc");
  const op = page.getByLabel("Calculation", { exact: true });
  await op.selectOption("Derivative");
  await q('[data-plot-number="At x"]').fill("2");
  await keys("Enter");
  assert.match(await q(".plot-answer").textContent(), /3/);
  await op.selectOption("Integral");
  await keys("3");
  assert.equal(await q('[data-plot-number="Lower bound"]').inputValue(), "3");
  await keys("ON");
  await answer("0.375");
  await keys("Zoom", "6");
  await mode("Graph");
  assert.match(await q(".plot-actions .plot-hint").textContent(), /-10, 10/);
  await keys("2nd", "Trace", "1", "3", "Enter");
  assert.equal(await op.inputValue(), "Value");
  assert.match(await q(".plot-answer").textContent(), /7/);
  await keys("ON", "Clear", "2nd", "STO→", "Alpha", "Math");
  assert.equal(await input.inputValue(), "7");
  await keys(
    "Enter",
    "2nd",
    "(",
    "1",
    ",",
    "2",
    "2nd",
    ")",
    "Enter",
    "×",
    "2",
    "Enter",
  );
  await answer("{2, 4}");
  await input.fill("sqrt(9+16");
  await keys("Enter");
  await answer("5");
  assert.equal(await input.inputValue(), "sqrt(9+16)");
  await input.fill("nDeriv(x²,x,3)");
  assert.equal(await q(".calc-preview mfrac").count(), 1);
  await page.keyboard.press("Enter");
  await answer("6");
  await keys("Alpha", "Y=", "1", "3", "Enter", "8", "Enter");
  await answer("0.375");
  await keys("Alpha", "Trace", "1", "3", ")", "Enter");
  await answer("7");
  await keys("Mode");
  await click("Degree");
  await keys("Enter");
  await mode("Calculate");
  await keys("Clear", "sin", "3", "0", ")", "Enter");
  await answer("0.5");
  const history = await exportBytes("Save CSV");
  assert.match(history.toString(), /nDeriv/);
  await keys("2nd", "+");
  await mode("Memory");
  const snapshot = await exportBytes("Save memory");
  assert.equal(JSON.parse(snapshot).variables.a, 7);
  await keys("2nd", "ON");
  await mode("Off");
  await keys("ON");
  await answer("0.5");
  await keys("Clear", "Alpha", "Math", "+", "2", "Enter");
  await answer("9");
  await keys("2nd", "Stat");
  await mode("List");
  const cell = q(".calc-data .cd-grid input").first();
  await cell.click();
  await keys("(−)", "2", ".", "4", "Math", "Vars");
  await page.keyboard.press("Escape");
  await keys("DEL", "8");
  assert.equal(await cell.inputValue(), "-2.8");
  await keys("2nd", "x⁻¹");
  await mode("Matrix");
  const matrix = q(".calc-data .cd-grid input").first();
  await matrix.click();
  await keys("1", "Enter", "2", "Enter", "3", "Enter", "4", "Enter");
  await q(".calc-data select")
    .filter({ has: page.locator('option[value="det"]') })
    .selectOption("det");
  await keys("Enter");
  assert.match(await q(".calc-data .cd-output").innerText(), /[-−]2/);
  await keys("Apps", "2");
  await mode("Polynomial");
  await keys("Prgm");
  await mode("Prgm");
  const editor = q(".calc-apps textarea").first();
  await editor.fill("Disp 1");
  await keys("Enter", "2");
  assert.equal(await editor.inputValue(), "Disp 1\n2");
  await keys("ON");
  await input.fill("973245+349158");
  await page.keyboard.press("Enter");
  await answer("1322403");
  await open("MunchCalc");
  await answer("1322403");
  await page.keyboard.press("F1");
  await mode("Y=");
  await page.keyboard.press("F5");
  await mode("Graph");
  await checkCalculatorApps({ page, click, exportBytes });
  await page.setViewportSize(view);
}
