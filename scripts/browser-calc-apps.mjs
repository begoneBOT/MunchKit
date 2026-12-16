import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Exercise the same controls as a student. Each export requires a real
// browser download event and is checked against the on-screen operation.
export async function checkCalculatorApps({ page, click, exportBytes }) {
  const q = (s) => page.locator(s);
  const pad = async (...names) => {
    for (const key of names) await q('.ck[data-key="' + key + '"]').click();
  };
  const mode = async (name) =>
    assert.equal(
      await q(".calc").getAttribute("data-mode"),
      name,
      await q(".calc-message").textContent(),
    );
  const label = (name) => page.getByLabel(name, { exact: true });
  const input = q(".calc-entry input");
  await pad("Alpha", "Enter");
  await mode("Solver");
  await label("Equation").fill("V=I×R");
  await label("Solve for").selectOption("r");
  await label("V value").fill("10");
  await label("I value").fill("2");
  await pad("Enter");
  await click("R = 5");
  await pad("ON", "Clear", "Alpha", "×", "Enter");
  assert.equal(await q(".calc-answer").textContent(), "5");
  await input.fill("{2,4,6}→L3");
  await pad("Enter", "2nd", "Stat");
  await page.getByText("Name a list", { exact: true }).click();
  await label("List to name").selectOption("L3");
  await label("List name").fill("Height");
  await click("Save name");
  await pad("ON");
  await input.fill("mean(∟HEIGHT)");
  await pad("Enter");
  assert.equal(await q(".calc-answer").textContent(), "4");
  await pad("2nd", "x⁻¹");
  await q(".cmx-tools summary").click();
  await label("Row or transfer").selectOption("Lists → matrix");
  for (const name of ["L1", "L2"])
    await q(".cmx-tools").getByLabel(name, { exact: true }).uncheck();
  await q(".cmx-tools input[type=checkbox]").nth(2).check();
  await click("Preview result");
  await click("Store in [C]");
  assert.match((await exportBytes("CSV")).toString(), /2\r?\n4\r?\n6/);
  await q(".cmx-tools summary").click();
  await label("Target matrix").selectOption("D");
  await click("Preview result");
  await click("Store in [D]");
  assert.match((await exportBytes("CSV")).toString(), /4\r?\n2\r?\n6/);
  await pad("Y=");
  const boxes = q(".calc-curve input");
  await boxes.first().fill("x−1");
  await boxes.nth(1).focus();
  await click("Piecewise");
  await mode("Pieces");
  await label("When 1").fill("x<−1");
  await click("Save to Y2");
  const prior = await boxes.nth(1).inputValue();
  assert.match(prior, /^piecewise\(/);
  await label("Y2 relation").selectOption("≤");
  await label("Y1 relation").selectOption(">");
  await pad("Graph");
  await mode("Graph");
  await label("Change shading").click();
  assert.equal(
    await q("[data-shading]").first().getAttribute("data-shading"),
    "Union",
  );
  await label("Change shading").click();
  assert.match((await exportBytes("Save SVG")).toString(), /Intersection/);
  const png = await exportBytes("Save PNG");
  assert.equal(png.readUInt32BE(), 0x89504e47);
  await pad("Apps", "6");
  await mode("Conics");
  assert.match((await exportBytes("Save SVG")).toString(), /<svg/);
  await click("Open graph");
  await mode("Graph");
  await pad("Y=");
  await click("Restore previous equations");
  await pad("Apps", "7");
  await mode("Transform");
  await click("Open graph");
  await mode("Graph");
  await pad("Y=");
  await click("Restore previous equations");
  assert.equal(await boxes.nth(1).inputValue(), prior);
  await pad("Apps", "8");
  await mode("Experiments");
  await click("Dice");
  await label("Trials").fill("20");
  await click("Run");
  await click("Add trials");
  const trials = (await exportBytes("Trials CSV"))
    .toString()
    .trim()
    .split(/\r?\n/);
  assert.equal(trials.length, 41);
  assert.match(
    (await exportBytes("Summary CSV")).toString(),
    /Theoretical probability/,
  );
  await pad("Apps", "9");
  await mode("Sheet");
  await pad("2", "Right", "3", "Right");
  await label("Formula or value").fill("=SUM(A1:B1)");
  await pad("Enter");
  assert.match((await exportBytes("Export CSV")).toString(), /2,3,5/);
  await pad("Apps", "0");
  await mode("Periodic");
  await label("Find an element").fill("118");
  assert.equal(await q(".cp-tile strong").textContent(), "Og");
  await click("Molar mass");
  await click("CuSO₄·5H₂O");
  assert.match((await exportBytes("Composition CSV")).toString(), /249.677/);
  await pad("Apps", "Alpha", "Math");
  await mode("Geometry");
  assert.match((await exportBytes("Save SVG")).toString(), /<svg/);
  await pad("Apps", "Alpha", "Apps");
  await mode("Science");
  await click("Sig figs");
  await click("Constants");
  await click("Vectors");
  await click("Units");
  await mode("Units");
  await pad("2nd", "+");
  const memory = JSON.parse((await exportBytes("Save memory")).toString());
  assert.equal(memory.graphs.Func.entries[1].relation, "≤");
  assert.equal(memory.listNames[2], "HEIGHT");
  assert.deepEqual(memory.matrices.D, [[4], [2], [6]]);
  await pad("Graph");
  await click("Handheld");
  await click("Expand display");
  assert.equal(await q(".calc-pad").isVisible(), false);
  assert.equal((await exportBytes("Save PNG")).readUInt32BE(), 0x89504e47);
  await click("Show keypad");
  await click("Wide layout");
  // Pause a real encoded blob to reproduce switching screens at the instant
  // between pressing Save PNG and the browser handing back the output.
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, ...rest) {
      HTMLCanvasElement.prototype.toBlob = encode;
      encode.call(
        this,
        (bytes) => {
          window.finishGraphSave = () => {
            cb(bytes);
            delete window.finishGraphSave;
          };
        },
        ...rest,
      );
    };
  });
  await click("Save PNG");
  await page.waitForFunction(() => !!window.finishGraphSave);
  await pad("ON");
  await mode("Calculate");
  const [delayed] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(() => window.finishGraphSave()),
  ]);
  const bytes = await readFile(await delayed.path());
  assert.equal(bytes.readUInt32BE(), 0x89504e47);
  const [again] = await Promise.all([
    page.waitForEvent("download"),
    q("#save-result").click(),
  ]);
  assert.deepEqual(await readFile(await again.path()), bytes);
  await pad("Y=");
  await click("Sequence");
  await click("Cobweb and phase plots");
  await mode("SequenceView");
  await label("Trace n").fill("4");
  await pad("Right");
  assert.equal(await label("Trace n").inputValue(), "5");
  assert.match((await exportBytes("SVG")).toString(), /<svg/);
  await click("Phase");
  assert.ok(
    (await exportBytes("CSV")).toString().trim().split(/\r?\n/).length >= 90,
  );
  await click("Trace graph");
  await mode("Trace");
  await pad("Y=");
  await click("Cobweb and phase plots");
  await pad("Mode");
  await click("Function");
  await click("Done");
  await mode("Y=");
  assert.equal(await q(".calc-curve input").count(), 10);
  await pad("ON");
}
