// Run from the repository after building docs. One offline browser, one calculator
// session, no OS clipboard or user files. The harness installs AUDIT_TRACE.
import assert from "node:assert/strict";
import { audit } from "./audit-harness.mjs";
import { checkCalculator } from "./browser-calc.mjs";

await audit(
  async ({
    page,
    start,
    done,
    q,
    field,
    mark,
    click,
    getFile,
    close,
    resize,
  }) => {
    await start(5);
    const face = q(".calc-face:visible");
    const entry = q(".calc-entry input");
    const answer = q(".calc-answer");
    const mode = async (name) =>
      assert.equal(
        await q(".calc").getAttribute("data-mode"),
        name,
        name + " · " + (await q(".calc-message").textContent()),
      );
    const tap = async (locator, name) => {
      await locator.click();
      mark(name);
    };
    const button = (name) => face.getByRole("button", { name, exact: true });
    const press = (name) => tap(button(name), name);
    const keys = async (...names) => {
      for (const name of names) await q('.ck[data-key="' + name + '"]').click();
    };
    const menu = (name) =>
      tap(
        q(".cm-item").filter({
          has: q("b").and(page.getByText(name, { exact: true })),
        }),
        name,
      );
    const reset = async () => {
      await keys("ON", "2nd", "+");
      await press("Reset calculator");
      await press("Clear everything");
      await mode("Calculate");
      assert.equal(await entry.inputValue(), "");
    };

    // Count actual trusted clicks before event handlers clear shift or rebuild
    // the keypad. A hit test alone would miss disabled handlers or dead legends.
    const legends = await page.evaluate(() => {
      window.calcClicks = [];
      document.addEventListener(
        "click",
        (event) => {
          const key = event.target.closest(".ck");
          if (event.isTrusted && key)
            window.calcClicks.push([key.dataset.key, key.dataset.face]);
        },
        true,
      );
      return [...document.querySelectorAll(".ck")].map(
        ({ dataset: { key, second, alpha } }) => ({ key, second, alpha }),
      );
    });
    assert.equal(legends.length, 50);
    function verifyKeys(clicks) {
      for (const { key, second, alpha } of legends) {
        for (const [prefix, label] of [
          ["", key],
          ["2nd · ", second],
          ["Alpha · ", alpha],
        ]) {
          if (!label) continue;
          assert.ok(
            clicks.some(([k, cap]) => k === key && cap === label),
            "Missing trusted click for " + prefix + label,
          );
          mark(prefix + label);
        }
      }
    }

    // The general harness changes viewport after every download. Preserve the
    // exact dimensions used by browser-calc's nine-point keypad hit checks.
    async function exportBytes(action, expected) {
      const { name, bytes } = await getFile(() => press(action));
      if (expected) assert.equal(name, expected);
      const link = q("#save-result");
      assert.equal(await link.getAttribute("download"), name);
      const replay = await getFile(() => link.click());
      assert.equal(replay.name, name);
      assert.ok(bytes.equals(replay.bytes), name + " changed on retry");
      mark("Save again");
      return bytes;
    }

    async function baseline() {
      // Reuse both existing browser suites, including delayed PNG encoding,
      // hit tests at short laptop heights, handheld mode and cross-app data.
      let first = true;
      const open = async (tool) => {
        assert.equal(tool, "MunchCalc");
        if (first) {
          first = false;
          return;
        }
        await close();
        await tap(q('[data-open="4"]'), "Reopen");
      };
      await checkCalculator({
        page,
        open,
        click: async (name) => {
          if (name === "Add trials") await storeMean();
          if (name === "Molar mass") {
            await tap(
              q(".cp-results button"),
              "Select element by atomic number",
            );
            assert.equal(await q(".cp-tile small").textContent(), "118");
          }
          await click(name);
          if (name === "Add trials") await storeMean();
          // Include the curves sent by both Conics and Transform.
          if (name === "Open graph" || name === "Full graph")
            await chooseCurves();
        },
        exportBytes: async (name) => {
          if (
            name === "Save SVG" &&
            (await q(".plot-switch[aria-label]").count())
          )
            await chooseCurves();
          return exportBytes(name);
        },
      });
      mark("Save PNG while switching screens");
      mark("Keyboard F1 and F5");
    }

    async function keypad() {
      await reset();
      await resize(1024, 640);
      for (const route of [
        "Y=",
        "Window",
        "Zoom",
        "Trace",
        "Graph",
        "Mode",
        "Stat",
        "Math",
        "Apps",
        "Prgm",
        "Vars",
      ]) {
        await keys("ON", route);
        await mode(route);
      }
      for (const [key, name] of Object.entries({
        "Y=": "StatPlot",
        Window: "TblSet",
        Zoom: "Format",
        Trace: "Calc",
        Graph: "Table",
        Mode: "Calculate",
        "X,T,θ,n": "Link",
        Stat: "List",
        Math: "Test",
        Apps: "Angle",
        Prgm: "Draw",
        Vars: "Distr",
        "x⁻¹": "Matrix",
        "STO→": "Recall",
        "+": "Memory",
        0: "Catalog",
        ON: "Off",
      })) {
        // Follow each route independently, even when the previous one was Off.
        await keys("ON", "2nd", key);
        await mode(name);
        if (name === "Off") await press("Turn on");
      }
      for (const [key, name] of Object.entries({
        "Y=": "Fractions",
        Window: "Functions",
        Zoom: "Matrix",
        Trace: "YVars",
        Graph: "Special",
        Enter: "Solver",
      })) {
        await keys("ON", "Alpha", key);
        await mode(name);
      }
      await keys("ON", "Clear", "2", "^", "3", "Enter");
      assert.equal(await answer.innerText(), "8");
      await keys("Clear", "2nd", "Enter");
      assert.equal(await entry.inputValue(), "2^3");
      await keys("Left", "2nd", "DEL", "4");
      assert.equal(await entry.inputValue(), "2^4");
      await keys("2nd", "DEL", "Right", "Enter");
      assert.equal(await answer.innerText(), "16");
      await keys("Clear", "Prgm");
      const code = field("Program source");
      const checkText = async (pairs, shifted) => {
        await code.fill("");
        let expected = "";
        for (const [key, text] of Object.entries(pairs)) {
          if (shifted) await keys("2nd");
          await keys(key);
          expected += text;
        }
        assert.equal(await code.inputValue(), expected);
      };
      await checkText({
        "x⁻¹": "⁻¹",
        sin: "sin(",
        cos: "cos(",
        tan: "tan(",
        log: "log(",
        ln: "ln(",
        "x²": "²",
        "X,T,θ,n": "x",
        "(−)": "-",
        "STO→": "→",
        "(": "(",
        ")": ")",
        ",": ",",
        "÷": "÷",
        "×": "×",
        "+": "+",
        "−": "−",
        "^": "^",
        ".": ".",
        ...Object.fromEntries(Array.from("0123456789", (d) => [d, d])),
      });
      await checkText(
        {
          sin: "asin(",
          cos: "acos(",
          tan: "atan(",
          "^": "π",
          "x²": "√(",
          ",": "E",
          "(": "{",
          ")": "}",
          "÷": "ℯ",
          log: "10^(",
          7: "u",
          8: "v",
          9: "w",
          "×": "[",
          ln: "exp(",
          4: "L4",
          5: "L5",
          6: "L6",
          "−": "]",
          1: "L1",
          2: "L2",
          3: "L3",
          ".": "ⅈ",
          "(−)": "Ans",
        },
        true,
      );
      await code.fill("");
      await keys("2nd", "Alpha");
      const letters = legends.filter(
        (l) => l.alpha && !/^F\d$|^Solve$/.test(l.alpha),
      );
      await keys(...letters.map((l) => l.key));
      assert.equal(await code.inputValue(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZθ" :?');
      await keys("Alpha", "ON", "Up", "Down", "Clear", "4", "DEL");
      assert.equal(await entry.inputValue(), "");
    }

    async function menus() {
      await reset();
      await resize(760, 510);
      for (const [label, value] of Object.entries({
        Scientific: 0.5,
        Fraction: 0.875,
        Derivative: 6,
        Probability: 120,
      })) {
        await tap(
          q(".calc-example").filter({ hasText: label }),
          "Example · " + label,
        );
        assert.equal(await answer.textContent(), String(value));
        const original = await entry.inputValue();
        await keys("Clear");
        await tap(q(".calc-record"), "Recall history row");
        assert.equal(await entry.inputValue(), original);
        await press("Clear history");
      }
      await q(".calc-angle").click();
      await tap(
        q(".calc-example").filter({ hasText: "sin(30)" }),
        "Degree example",
      );
      assert.equal(await answer.textContent(), "0.5");
      await press("Clear history");
      await q(".calc-angle").click();
      for (const [name, text] of Object.entries({
        π: "π",
        "√": "√(",
        "!": "!",
        "%": "%",
        Ans: "Ans",
      })) {
        await keys("Clear");
        await press(name);
        assert.equal(await entry.inputValue(), text);
      }
      await press("Solve");
      await mode("Solver");
      await keys("ON");
      for (const [name, target] of Object.entries({
        Equations: "Y=",
        Plot: "Graph",
        Table: "Table",
        Calculate: "Calculate",
        "Key guide": "Help",
        "‹ Back": "Calculate",
      })) {
        await click(name);
        await mode(target);
      }

      await tap(q(".calc-modes"), "Calculator mode");
      const groups = q(".cm-setting");
      assert.equal(await groups.count(), 6);
      for (const group of await groups.all()) {
        const selected = await group
          .locator('[aria-pressed="true"]')
          .textContent();
        for (const option of await group.getByRole("button").all()) {
          await tap(option, "Mode · " + (await option.textContent()));
          assert.equal(await option.getAttribute("aria-pressed"), "true");
        }
        await group
          .getByRole("button", { name: selected, exact: true })
          .click();
      }
      await press("Done");
      await mode("Calculate");

      for (const [group, item, expected] of [
        ["Numbers", "gcd(", "gcd("],
        ["Probability", "nCr(", "nCr("],
        ["Complex", "conj(", "conj("],
        ["Lists", "mean(", "mean("],
      ]) {
        await keys("Clear", "Math");
        await menu(group);
        await menu(item);
        assert.equal(await entry.inputValue(), expected);
      }
      await keys("Clear", "2nd", "0");
      await field("Find a function").fill("derivative");
      await menu("nDeriv(");
      assert.equal(await entry.inputValue(), "nDeriv(");

      await resize(1280, 720);
      for (const [name, value] of Object.entries({
        "Absolute value": 7,
        Derivative: 6,
        "Definite integral": 9,
        Summation: 385,
        Logarithm: 3,
        "Square root": 7,
        Permutations: 336,
        Combinations: 56,
        Factorial: 120,
        "n/d": 0.75,
        "U n/d": 7 / 3,
      })) {
        // Catalog and the Alpha shortcuts build different menus. Verify they
        // reach the same template and that the return button works in both.
        const fraction = name.endsWith("n/d");
        await keys("Clear", "2nd", "0");
        await menu(name);
        await mode("Template");
        await press(fraction ? "‹ Fractions" : "‹ Functions");
        await mode(fraction ? "Fractions" : "Functions");
        await keys("Clear", "Alpha", fraction ? "Y=" : "Window");
        await menu(name);
        await press("Use example");
        await press("Calculate now");
        await mode("Calculate");
        assert.ok(
          Math.abs(Number(await answer.textContent()) - value) < 1e-8,
          name,
        );
      }
      await keys("Clear", "Alpha", "Window");
      await menu("Derivative");
      await press("‹ Functions");
      await menu("Factorial");
      await press("Use example");
      await press("Insert");
      assert.equal(await entry.inputValue(), "(5)!");
    }

    const appNames = [
      "Finance",
      "Polynomial",
      "Systems",
      "Units",
      "Prgm",
      "Conics",
      "Transform",
      "Experiments",
      "Sheet",
      "Periodic",
      "Geometry",
      "Science",
    ];
    async function launch(name) {
      await keys("Apps");
      await mode("Apps");
      assert.equal(await q(".ca-menu").count(), appNames.length);
      await tap(q(".ca-menu").nth(appNames.indexOf(name)), "Apps · " + name);
      await mode(name);
    }

    async function apps() {
      await reset();
      await resize(1366, 768);
      await launch("Finance");
      const values = q(".ca-value strong");
      await press("Solve");
      const monthly = (12000 * 0.005) / (1 - Math.pow(1.005, -36));
      assert.ok(
        Math.abs(
          Number((await values.textContent()).replace("−", "-")) + monthly,
        ) < 1e-6,
      );
      await tap(q(".ca-value"), "Payment → Ans");
      await press("Amortization");
      await press("Build schedule");
      const schedule = (
        await exportBytes("Save schedule CSV", "amortization.csv")
      )
        .toString()
        .trim()
        .split(/\r?\n/);
      assert.equal(schedule.length, 37);
      assert.equal(
        schedule.shift(),
        "Period,Payment,Principal,Interest,Balance",
      );
      assert.equal(Number(schedule.at(-1).split(",").at(-1)), 0);
      assert.ok(
        Math.abs(
          schedule.reduce((sum, line) => sum + Number(line.split(",")[2]), 0) -
            12000,
        ) < 1e-6,
      );
      await press("Cash flows");
      await press("NPV & IRR");
      assert.equal(await values.count(), 2);
      await press("TVM");
      await launch("Polynomial");
      await press("Find roots");
      assert.deepEqual((await values.allTextContents()).sort(), ["1", "2"]);
      await launch("Systems");
      await press("Solve");
      assert.deepEqual(await values.allTextContents(), ["2", "3"]);
      await launch("Units");
      for (const angle of ["RAD", "DEG"]) {
        await tap(q(".calc-angle"), angle);
        await mode("Units");
      }
      await press("Convert");
      assert.equal(await values.textContent(), "1.8288 m");
      await press("Swap");
      await face.getByLabel("Value", { exact: true }).fill("1.8288");
      await press("Convert");
      assert.equal(await values.textContent(), "6 ft");
      await press("‹ Apps");
      await mode("Apps");

      await launch("Prgm");
      await press("New");
      await field("Program name").fill("AUDIT");
      await press("Rename");
      const source = "7→X\nInput Y\nDisp X+Y";
      await field("Program source").fill(source);
      await press("Run");
      await press("Stop");
      assert.match(await face.innerText(), /Stopped without updating/);
      await press("Run");
      await q(".ca-row input:focus").fill("4");
      await press("Continue");
      assert.equal((await q(".ca-console:visible").innerText()).trim(), "11");
      await resize(760, 510);
      assert.equal(
        (await exportBytes("Save TXT", "AUDIT.txt")).toString(),
        source,
      );
      await press("Delete");
      await press("Undo delete");
      assert.equal(await field("Program source").inputValue(), source);
      await tap(q(".calc-apps summary"), "BASIC commands and limits");

      await keys("2nd", "+");
      const memory = await exportBytes("Save memory", "MunchCalc-memory.json");
      const saved = JSON.parse(memory);
      assert.equal(saved.format, "MunchCalc/1");
      assert.equal(saved.variables.x, 7);
      assert.equal(saved.variables.y, 4);
      await press("Variables");
      await mode("Vars");
      await keys("ON", "Clear", "2nd", "STO→");
      await tap(q(".cm-vars button").first(), "Recall program answer");
      assert.equal(await entry.inputValue(), String(saved.ans));
      await keys("Vars");
      await press("Memory");
      await press("Clear variables");
      await press("Reset calculator");
      await press("Cancel");
      await keys("ON");
      assert.equal(await answer.textContent(), "");
      await reset();
      await keys("2nd", "X,T,θ,n");
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser"),
        tap(face.locator('input[type="file"]'), "Open saved memory"),
      ]);
      await picker.setFiles({
        name: "saved.json",
        mimeType: "application/json",
        buffer: memory,
      });
      await press("Load this memory");
      await mode("Calculate");
      await keys("2nd", "+");
      const restored = JSON.parse(
        await exportBytes("Save memory", "MunchCalc-memory.json"),
      );
      assert.deepEqual(restored, saved);
    }

    async function statistics() {
      await reset();
      await resize(1280, 720);
      // Different output tables expose different sets of statistics. Assert
      // that every enabled result actually reaches the calculator memory.
      const storeResults = async () => {
        const rows = q(".cd-result:enabled");
        assert.ok((await rows.count()) > 0);
        for (const result of await rows.all()) {
          const label = await result.locator("span").textContent();
          await tap(result, "Statistic · " + label + " → Ans");
          assert.equal(
            await q(".cd-note[role=status]").textContent(),
            label + " saved in Ans.",
          );
        }
      };
      const clearList = async (list) => {
        const cell = field(list + " row 1");
        const value = await cell.inputValue();
        assert.ok(value.length);
        await cell.click();
        await press("Clear " + list);
        assert.equal(await cell.inputValue(), "");
        await press("Undo clear");
        assert.equal(await cell.inputValue(), value);
      };
      await keys("2nd", "Stat");
      await press("Load sample");
      const sample = (await exportBytes("Export CSV", "MunchCalc-lists.csv"))
        .toString()
        .trim()
        .split(/\r?\n/);
      assert.equal(sample.length, 7);
      assert.equal(sample[1], "1,3,1,,,");
      assert.equal(sample.at(-1), "6,10,2,,,");
      await press("Next list rows");
      await press("Previous list rows");
      await clearList("L1");
      const summary = async (name) =>
        tap(face.getByText(name, { exact: true }), name);
      await summary("Name a list");
      await field("List name").fill("COUNT");
      await press("Save name");
      if (!(await button("Remove name").isVisible()))
        await summary("Name a list");
      await press("Remove name");
      await summary("List operations");
      await press("Save to L6");
      await clearList("L6");
      await field("L6 row 1").click();
      await press("Delete cell");
      assert.equal(await field("L6 row 1").inputValue(), "2");
      const paste = "Import lists starting in the selected column";
      await summary(paste);
      await field(paste).fill("2,1,3,4,5,6");
      await press("Import");
      assert.equal(await field("L6 row 2").inputValue(), "1");
      await press("Statistics");
      await press("Calculate");
      await storeResults();
      await field("Calculation").selectOption("LinReg(ax+b)");
      await press("Calculate");
      await storeResults();
      await field("Predict at x").fill("3.5");
      await press("Predict y");
      assert.match(await q(".cd-output").innerText(), /ŷ = 6\.5/);
      const residuals = (
        await exportBytes("Residuals CSV", "MunchCalc-residuals.csv")
      )
        .toString()
        .trim()
        .split(/\r?\n/);
      assert.equal(residuals.length, 7);
      assert.equal(residuals.shift(), "Row,x,y,Count,Fitted,Residual");
      const rows = residuals.map((line) => line.split(",").map(Number));
      for (const [, x, y, , predicted, residual] of rows) {
        assert.ok(Math.abs(predicted + residual - y) < 1e-10);
        assert.ok(Math.abs(predicted - (6.5 + 1.4 * (x - 3.5))) < 1e-10);
      }
      await press("Plot with data");
      await mode("StatPlot");
      for (const i of [2, 3, 1]) {
        await press("Plot " + i);
        await press("Draw plot");
        await press("Next point");
        await press("Previous point");
      }
      await press("Statistics");
      await press("Calculate");
      await press("Replace Y1 & graph");
      await mode("Graph");
      await chooseCurves();

      await resize(832, 540);
      await keys("2nd", "x⁻¹");
      await field("Rows").fill("3");
      await press("Resize");
      assert.equal(await field("A row 3 column 1").count(), 1);
      await summary("Replace [A] from pasted rows");
      await field("Replace [A] from pasted rows").fill("1,2\n3,4");
      await press("Import");
      assert.equal(
        (await exportBytes("CSV", "MunchCalc-A.csv")).toString().trim(),
        "1,2\r\n3,4",
      );
      await press("Calculate");
      assert.equal(
        (await exportBytes("Result CSV", "MunchCalc-result.csv"))
          .toString()
          .trim(),
        "1,0\r\n0,1",
      );
      await press("Store → [C]");
      assert.equal(await field("C row 1 column 1").inputValue(), "1");
      for (const matrix of ["D", "C"]) {
        await field("Edit").selectOption(matrix);
        const label = "Replace [" + matrix + "] from pasted rows";
        await summary(label);
        await field(label).fill("1,0\n0,1");
        await press("Import");
        assert.equal(await field(matrix + " row 2 column 2").inputValue(), "1");
      }
      await field("Operation").selectOption("det");
      await press("Calculate");
      await storeResults();
      await field("Edit").selectOption("A");
      await press("Calculate");
      await storeResults();
      await field("Edit").selectOption("C");
      await tap(q(".cmx-tools summary"), "Matrix row tools");
      await field("Row or transfer").selectOption("Column → list");
      await field("Target list").selectOption("L5");
      await press("Preview result");
      await press("Store in L5");
      await mode("List");
      assert.equal(await field("L5 row 2").inputValue(), "0");
      await clearList("L5");

      await keys("2nd", "Vars");
      await press("Calculate");
      const probability = Number(await q(".cd-number").textContent());
      assert.ok(probability > 0 && probability < 1);
      await press("Save → Ans");
      await press("Tests & intervals");
      await press("Distributions");
      await press("Tests & intervals");
      await press("Load sample");
      await press("Calculate");
      await storeResults();
      await resize(1366, 768);
      for (const [procedure, stem] of Object.entries({
        "χ²GOF-Test": "goodness-of-fit",
        "χ²-Test": "independence",
        ANOVA: "anova",
        "2-SampFTest": "variance-ratio",
        LinRegTInt: "slope-interval",
        LinRegTTest: "slope-test",
      })) {
        await field("Procedure").selectOption(procedure);
        mark(procedure);
        if (stem === "goodness-of-fit")
          await field("Expected").selectOption("L6");
        await press("Calculate");
        await storeResults();
        const csv = (
          await exportBytes("Export CSV", "MunchCalc-" + stem + ".csv")
        ).toString();
        assert.equal(csv.split(/\r?\n/)[0], procedure);
        assert.doesNotMatch(csv, /NaN|undefined|Infinity/);
        assert.match(csv, stem === "slope-interval" ? /Lower,/ : /p-value,/);
        if (stem === "independence") {
          await press("Store → [B]");
          await press("Replace [B]");
          assert.match(
            await q(".cd-note[role=status]").textContent(),
            /Expected counts saved/,
          );
        }
      }
      await press("Plot fit");
      await mode("StatPlot");
    }

    async function chooseCurves() {
      const traces = q(".calc-trace button[aria-pressed]");
      assert.ok((await traces.count()) > 0);
      for (const item of await traces.all()) {
        await tap(item, "Select traced curve");
        assert.equal(await item.getAttribute("aria-pressed"), "true");
      }
    }

    async function graphs() {
      await reset();
      await resize(1366, 768);
      await keys("Y=");
      for (const family of ["Parametric", "Polar", "Sequence", "Function"]) {
        await press(family);
        await press("Plot equations");
        await mode("Graph");
        assert.ok((await q(".calc-chart svg path").count()) > 0, family);
        await chooseCurves();
        await keys("Y=");
      }
      await press("Y1");
      assert.equal(await button("Y1").getAttribute("aria-pressed"), "false");
      await press("Y1");
      await press("Piecewise");
      await press("+ Add piece");
      const when = field("When 3");
      await when.fill("");
      for (const op of ["x", "<", "≤", "=", "≠", "≥", ">"]) await press(op);
      assert.equal(await when.inputValue(), "x<≤=≠≥>");
      await press("Remove piece 3");
      await press("+ Add piece");
      await press("Remove piece 2");
      await press("Remove piece 1");
      assert.equal(await q(".calc-piece").count(), 1);
      await press("Cancel");
      await press("Piecewise");
      await press("Save to Y1");
      assert.match(await field("Y1").inputValue(), /^piecewise\(/);
      await press("Piecewise");
      await press("Graph pieces");
      await mode("Graph");
      await chooseCurves();
      await keys("Y=");
      await press("Clear Y1");
      await field("Y1").fill("x²−4");
      await press("View table");
      await mode("Table");
      await press("Next");
      await press("Previous");
      await press("Trace row");
      await mode("Trace");
      await press("Table here");
      await mode("Table");
      await keys("2nd", "Window");
      await press("Show table");
      await mode("Table");
      await keys("Graph");
      await chooseCurves();
      for (const action of [
        "Zoom in",
        "Zoom out",
        "Pan left",
        "Pan right",
        "Pan up",
        "Pan down",
        "Reset",
      ])
        await press(action);
      await press("Split");
      const split = (await exportBytes("Save CSV", "table.csv"))
        .toString()
        .trim()
        .split(/\r?\n/);
      assert.match(split.shift(), /x,Y1/);
      for (const line of split) {
        const [x, y] = line.split(",").map(Number);
        assert.ok(Math.abs(x * x - 4 - y) < 1e-8);
      }
      await press("Full graph");
      await keys("Window");
      await field("Xmin").fill("-7");
      await press("Apply window");
      await keys("Graph", "Window");
      assert.equal(await field("Xmin").inputValue(), "-7");
      await keys("Zoom");
      // Shortcut digits are generated by CSS, so match the visible caption.
      const preset = (name) =>
        tap(q(".plot-presets").getByText(name, { exact: true }), name);
      await preset("ZBox");
      const box = await q(".calc-chart svg").boundingBox();
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, {
        steps: 5,
      });
      await page.mouse.up();
      await keys("Window");
      assert.ok(Number(await field("Xmin").inputValue()) > -7);
      await keys("Zoom");
      for (const name of [
        "Zoom In",
        "Zoom Out",
        "ZDecimal",
        "ZSquare",
        "ZStandard",
        "ZoomSto",
        "ZTrig",
        "ZInteger",
        "ZoomFit",
        "ZQuadrant1",
        "ZPrevious",
      ])
        await preset(name);
      await press("Apply fraction");
      await preset("ZoomRcl");
      await keys("Window");
      assert.equal(await field("Xmin").inputValue(), "-10");
      await keys("2nd", "Zoom");
      await field("Grid").selectOption("Dots");
      await field("Color").selectOption({ index: 1 });
      await field("Style").selectOption({ index: 1 });
      await keys("Graph", "2nd", "Zoom");
      assert.equal(await field("Grid").inputValue(), "Dots");

      await resize(800, 450);
      await keys("2nd", "Trace");
      const calc = field("Calculation");
      await calc.selectOption("Value");
      await field("At x").fill("3");
      await press("Evaluate");
      assert.match(await q(".plot-answer").textContent(), /y = 5/);
      await calc.selectOption("Derivative");
      await press("Evaluate");
      assert.match(await q(".plot-answer").textContent(), /dy\/dx ≈ 6/);
      await calc.selectOption("Zero");
      await press("Evaluate");
      const solutions = q(".plot-solutions button");
      assert.equal(await solutions.count(), 2);
      for (const solution of await solutions.all()) {
        await tap(solution, "Select root");
        assert.match(await q(".plot-answer").textContent(), /x = [-−]?2/);
      }

      await resize(1024, 640);
      await keys("2nd", "Prgm");
      for (const shape of ["Line", "Point", "Circle", "Text"]) {
        await field("Shape").selectOption(shape);
        if (shape === "Text")
          await field("Annotation text").fill("Audit 2 < 3");
        await press("Add mark");
      }
      const svg = async () =>
        (await exportBytes("Save SVG", "graph.svg")).toString();
      assert.match(await svg(), /Audit 2 &lt; 3/);
      await press("Undo");
      assert.doesNotMatch(await svg(), /Audit 2/);
      await press("Clear marks");
      assert.ok(await button("Undo").isDisabled());
    }

    async function storeMean() {
      await tap(
        face.getByRole("button", { name: /^Mean .* → Ans$/ }),
        "Mean → Ans",
      );
      assert.match(await face.innerText(), /Observed mean saved in Ans/);
    }

    async function lab() {
      await reset();
      await resize(1280, 720);
      for (const [tool, label] of [
        ["Conics", "Conic section"],
        ["Transform", "Function family"],
      ]) {
        await launch(tool);
        const choice = field(label);
        for (const option of await choice.locator("option").all()) {
          await choice.selectOption(await option.getAttribute("value"));
          await press("Reset");
          assert.ok(
            (await q(".cn-stage svg path").count()) > 0,
            await option.textContent(),
          );
        }
        await tap(field("Guides"), label + " guides");
        if (tool === "Transform")
          await tap(field("Parent"), "Transformed parent");
        assert.match(
          (await exportBytes("Save SVG", "graph.svg")).toString(),
          /<svg/,
        );
      }
      await launch("Experiments");
      for (const name of ["Coins", "Cards", "Spinner"]) {
        await press(name);
        await field("Trials").fill("10");
        await press("Run");
        await storeMean();
        await press("Add trials");
        const file = "MunchCalc-" + name + "-";
        const trials = (await exportBytes("Trials CSV", file + "trials.csv"))
          .toString()
          .trim()
          .split(/\r?\n/);
        const summary = (await exportBytes("Summary CSV", file + "summary.csv"))
          .toString()
          .trim()
          .split(/\r?\n/);
        assert.equal(trials.length, 21);
        const values = trials.slice(1).map((s) => s.split(",")[1]);
        let total = 0;
        for (const line of summary.slice(1)) {
          const [outcome, count] = line.split(",");
          assert.equal(
            Number(count),
            values.filter((v) => v === outcome).length,
          );
          total += Number(count);
        }
        assert.equal(total, 20);
        await storeMean();
        await field("List").selectOption("L1");
        await press(name === "Coins" ? "Save to L1" : "Replace L1");
        await press("Reset");
      }

      // Start with an empty list to cover both first copy and overwrite.
      await reset();
      await launch("Sheet");
      await tap(q(".calc-sheet summary"), "Formulas and shortcuts");
      assert.match(await q(".calc-sheet details[open]").innerText(), /SUM/);
      await q(".calc-sheet summary").click();
      // Traverse every cell while the sheet scrolls. A sticky header or
      // misaligned column must not redirect the click to its neighbour.
      const grid = q(".cs-grid td button");
      assert.equal(await grid.count(), 240);
      await resize(800, 510);
      for (const [i, cell] of (await grid.all()).entries()) {
        if (i === 120) await resize(1280, 720);
        const address = "ABCDEF"[i % 6] + (1 + Math.floor(i / 6));
        await cell.click();
        assert.equal(await q(".cs-address").textContent(), address);
        if (i < 6) {
          await field("Formula or value").fill(String(i + 1));
          if (i === 0) await press("Column A → L1");
          await press("Column " + address[0] + " → replace L1");
          assert.match(
            await q(".cs-note[role=status]").textContent(),
            /Copied 1 numbers? to L1/,
          );
        }
      }
      mark("All 240 spreadsheet cells");
      await press("Clear sheet");
      await press("Example");
      await press("D4");
      assert.equal(await field("Formula or value").inputValue(), "=SUM(D2:D3)");
      await press("→ Ans");
      await press("Clear sheet");
      await press("Undo");
      await press("D4");
      await press("ƒx");
      assert.equal(await field("Formula or value").inputValue(), "=SUM(D2:D3)");
      await field("Destination list").selectOption("L3");
      await press("Column D → L3");
      await press("Column D → replace L3");
      const sheet = (
        await exportBytes("Export CSV", "MunchCalc-sheet.csv")
      ).toString();
      assert.match(sheet, /"Sum",,,18/);
      await press("List editor");
      await mode("List");
      assert.equal(await field("L3 row 3").inputValue(), "18");
    }

    async function science() {
      await reset();
      await resize(800, 510);
      await launch("Geometry");
      const measures = async () => {
        for (const chip of await q(".cg-chips button").all()) {
          await tap(chip, "Geometry measure → Ans");
          assert.match(await q(".cg-hint").textContent(), /saved to Ans/);
        }
      };
      await measures();
      for (const name of ["Zoom out", "Zoom in", "Fit"]) await press(name);
      const snap = face.getByRole("button", { name: /^Snap / });
      const original = await snap.getAttribute("aria-pressed");
      await tap(snap, "Snap");
      assert.notEqual(await snap.getAttribute("aria-pressed"), original);
      await field("x").fill("-4.1");
      await press("Apply");
      assert.equal(await field("x").inputValue(), "-4.1");
      await measures();
      await press("Undo");
      await press("New");
      await snap.click();
      await snap.click();
      await field("Construction").selectOption("Polygon");
      for (const [x, y] of [
        [0, 0],
        [0, 3],
        [4, 0],
      ]) {
        await field("x").fill(String(x));
        await field("y").fill(String(y));
        await press("Add");
      }
      await press("Finish");
      assert.match(await q(".cg-chips").innerText(), /Area\s*[=:]?\s*6/i);
      await measures();
      await tap(snap, "Snap");
      assert.equal(await snap.getAttribute("aria-pressed"), original);
      await press("Angles in degrees");
      await measures();
      await press("Angles in radians");
      const geometry = (
        await exportBytes("Save SVG", "geometry.svg")
      ).toString();
      assert.match(geometry, /Area\s*[=:]?\s*6/i);
      await field("Construction").selectOption("Segment");
      await field("Point").selectOption("0");
      await press("Use");
      await press("Cancel");
      await press("Reset");

      await launch("Science");
      for (const unit of ["RAD", "DEG"]) {
        assert.equal(await q(".calc-angle").textContent(), unit);
        for (const result of await q(".sc-summary button").all()) {
          await tap(result, "Vector result → Ans");
          assert.match(await q(".calc-message").textContent(), /saved in Ans/);
        }
        await q(".calc-angle").click();
      }
      await press("Sig figs");
      await press("→ Ans");
      await press("Constants");
      for (const result of await q(".sc-constant button").all()) {
        const name = (await result.getAttribute("aria-label")).replace(
          / to Ans$/,
          "",
        );
        await tap(result, name + " → Ans");
        assert.equal(
          await q(".calc-message").textContent(),
          name + " saved in Ans.",
        );
      }
      await field("Find a constant").fill("c");
      await tap(q(".sc-constant button"), "Speed of light → Ans");
      await press("Vectors");
      await press("Units");
      await mode("Units");
      await keys("ON");
      assert.equal(await answer.textContent(), "299792458");
    }

    async function periodic() {
      await reset();
      await resize(800, 510);
      await launch("Periodic");
      const cells = q(".cp-cell");
      assert.equal(await cells.count(), 118);
      for (const [index, cell] of (await cells.all()).entries()) {
        if (index === 59) await resize(1440, 900);
        await cell.click();
        assert.equal(await cell.getAttribute("aria-pressed"), "true");
        assert.equal(
          await q(".cp-tile strong").textContent(),
          await cell.textContent(),
        );
        assert.equal(
          await q(".cp-tile small").textContent(),
          String(index + 1),
        );
        const symbol = await cell.textContent();
        await button("Use " + symbol).click();
        assert.equal(await field("Chemical formula").inputValue(), symbol);
        await press("Elements");
      }
      mark("Select and use all 118 elements");
      await field("Find an element").fill("Fe");
      for (const row of await q(".cp-results button").all()) {
        const z = await row.getAttribute("title");
        await tap(row, "Select element search result");
        assert.equal(await q(".cp-tile small").textContent(), z);
      }
      await press("Fe · Iron");
      await press("Weight → Ans");
      await press("Clear");
      await press("Use Fe");
      assert.equal(await field("Chemical formula").inputValue(), "Fe");
      await press("H₂O");
      await press("Calculate mass");
      await press("Mass → Ans");
      assert.match(await face.innerText(), /18\.015/);
      await press("Ca(OH)₂");
      await press("·");
      assert.match(await field("Chemical formula").inputValue(), /·/);
      await press("Elements");
    }

    async function solver() {
      await reset();
      await resize(1024, 640);
      await press("Solve");
      await field("Equation").fill("x²=9");
      await press("Solve equation");
      const roots = q(".cm-roots button");
      assert.equal(await roots.count(), 2);
      await tap(roots.first(), "Save negative root");
      await tap(roots.last(), "Save solved variable");
      await press("Plot difference");
      await mode("Graph");
      await chooseCurves();
      await keys("ON", "Clear", "2nd", "STO→");
      await tap(q(".cm-vars button").last(), "Recall X");
      assert.equal(await entry.inputValue(), "3");
      await keys("Clear", "Vars");
      await press("Y variables");
      await menu("Y1");
      assert.equal(await entry.inputValue(), "Y1(");
      await keys("3", ")", "Enter");
      assert.equal(await answer.textContent(), "0");
      await keys("Y=");
      await press("Sequence");
      await press("Cobweb and phase plots");
      await press("Next term");
      await press("Previous term");
      await press("Fit 25");
      await press("Fit all");
      await press("Phase");
      await press("Join points");
      assert.match(
        (await exportBytes("SVG", "sequence-phase.svg")).toString(),
        /Phase/,
      );
      await press("Cobweb");
      const lines = (await exportBytes("CSV", "sequence-pairs.csv"))
        .toString()
        .trim()
        .split(/\r?\n/);
      assert.ok(lines.length >= 90);
      for (const line of lines.slice(1)) {
        const [n, x, y] = line.split(",").map(Number);
        assert.equal(y - x, n + 1);
      }
      await press("‹ Y=");
      await mode("Y=");
    }

    async function menuRoutes() {
      await reset();
      await resize(960, 540);
      const catalog = ["2nd", "0"];
      // These actions close the picker and change mode or the displayed
      // answer instead of inserting text. Check each path independently.
      for (const [link, target] of Object.entries({
        Solver: "Solver",
        Numbers: "Numbers",
        Probability: "Probability",
        Complex: "Complex",
        Lists: "ListMath",
        Piecewise: "Pieces",
        Distributions: "Distr",
        "Tests & intervals": "Tests",
        "List editor": "List",
        "1-Var & 2-Var": "Stat",
        Functions: "Y=",
        Finance: "Finance",
        "Y variables": "YVars",
        Programs: "Prgm",
        Polynomial: "Polynomial",
        Systems: "Systems",
        Statistics: "Stat",
        Matrix: "Matrix",
        "Stat plots": "StatPlot",
        Draw: "Draw",
        Conics: "Conics",
        "Transform graphs": "Transform",
        "Probability simulation": "Experiments",
        Spreadsheet: "Sheet",
        "Periodic table": "Periodic",
        Geometry: "Geometry",
        "Science tools": "Science",
        "Cobweb and phase plots": "SequenceView",
      })) {
        await keys("ON", ...catalog);
        await menu(link);
        await mode(target);
      }
      for (const [group, link, target] of [
        [null, "Solver", "Solver"],
        [null, "Piecewise", "Pieces"],
        ["Probability", "Distributions", "Distr"],
        ["Probability", "Tests & intervals", "Tests"],
        ["Lists", "List editor", "List"],
        ["Lists", "1-Var & 2-Var", "Stat"],
      ]) {
        await keys("ON", "Math");
        if (group) await menu(group);
        await menu(link);
        await mode(target);
      }
      for (const path of [catalog, ["Math"]]) {
        for (const [link, setting] of [
          ["a+bi", "a+bi"],
          ["r ∠ θ", "Polar"],
          ["Real", "Real"],
        ]) {
          await keys("ON", ...path);
          if (path !== catalog) await menu("Complex");
          await menu(link);
          await mode("Calculate");
          assert.ok((await q(".calc-modes").textContent()).endsWith(setting));
        }
      }
      for (const [link, expected, shortcuts] of [
        ["►Frac", "7/4", [["Math"], ["Alpha", "Y="]]],
        ["►Dec", "1.75", [["Math"], ["Alpha", "Y="]]],
        ["►Mixed", "1 3/4", [["Alpha", "Y="]]],
        ["►DMS", "1° 45′ 0″", [["2nd", "Apps"]]],
      ]) {
        for (const path of [catalog, ...shortcuts]) {
          await entry.fill("7/4");
          await keys(...path);
          await menu(link);
          await mode("Calculate");
          assert.equal(await answer.textContent(), expected);
        }
      }
    }

    async function curveSlots() {
      await reset();
      await resize(830, 540);
      await keys("Alpha", "Trace");
      await menu("Y1");
      assert.equal(await entry.inputValue(), "Y1(");
      // Reopen the same variable after editing its equation. The menu and
      // evaluation should both reflect the current expression.
      await keys("Y=");
      await field("Y1").fill("3x−2");
      await keys("ON", "Clear", "Alpha", "Trace");
      assert.match(await q(".cm-item").first().textContent(), /3x−2/);
      await menu("Y1");
      await keys("3", ")", "Enter");
      assert.equal(await answer.textContent(), "7");
      await entry.fill("3/8");
      await keys("Enter", "Clear", "2nd", "STO→");
      await tap(q(".cm-vars button").first(), "Recall decimal answer");
      assert.equal(await entry.inputValue(), "0.375");
      for (let index = 2; index <= 10; index++) {
        await keys("ON", "Alpha", "Trace");
        await menu("Y" + index);
        await mode("Y=");
      }
      for (const family of ["Parametric", "Sequence", "Polar", "Function"]) {
        await press(family);
        const slots = q(".calc-curve");
        for (const slot of await slots.all()) {
          const toggle = slot.locator(".calc-enable");
          const name = await toggle.textContent();
          await tap(toggle, "Hide " + name);
          assert.equal(await toggle.getAttribute("aria-pressed"), "false");
          await tap(toggle, "Show " + name);
          assert.equal(await toggle.getAttribute("aria-pressed"), "true");
          const boxes = slot.locator("input");
          for (const box of await boxes.all()) await box.fill("1");
          await press("Clear " + name);
          for (const box of await boxes.all())
            assert.equal(await box.inputValue(), "");
        }
      }
    }

    async function inserts() {
      await reset();
      await resize(1024, 640);
      const categories = [
        [
          ["Math"],
          null,
          [
            "³",
            "³√(",
            "ˣ√(",
            "fMin(",
            "fMax(",
            "nDeriv(",
            "fnInt(",
            "Σ(",
            "logBASE(",
          ],
        ],
        [
          ["Math"],
          "Numbers",
          [
            "abs(",
            "round(",
            "iPart(",
            "fPart(",
            "int(",
            "ceil(",
            "min(",
            "max(",
            "gcd(",
            "lcm(",
            "mod(",
            "remainder(",
            "sign(",
            "%",
          ],
        ],
        [["Math"], "Probability", ["rand()", "nPr(", "nCr(", "!", "randInt("]],
        [
          ["Math"],
          "Lists",
          [
            "sum(",
            "prod(",
            "mean(",
            "median(",
            "stdDev(",
            "variance(",
            "dim(",
            "seq(",
          ],
        ],
        [
          ["Math"],
          "Complex",
          ["conj(", "real(", "imag(", "angle(", "abs(", "polar("],
        ],
        [
          ["2nd", "Apps"],
          null,
          [
            "°",
            "ʳ",
            "rad(",
            "deg(",
            "R►Pr(",
            "R►Pθ(",
            "P►Rx(",
            "P►Ry(",
            "atan2(",
          ],
        ],
        [
          ["2nd", "Math"],
          null,
          ["=", "≠", ">", "≥", "<", "≤", "and(", "or(", "xor(", "not("],
        ],
        [
          ["2nd", "0"],
          null,
          [
            "sin(",
            "cos(",
            "tan(",
            "asin(",
            "acos(",
            "atan(",
            "sinh(",
            "cosh(",
            "tanh(",
            "asinh(",
            "acosh(",
            "atanh(",
            "√(",
            "ln(",
            "log(",
            "exp(",
            "π",
            "e",
            "Ans",
            "normalcdf(",
            "normalpdf(",
            "invNorm(",
            "tcdf(",
            "invT(",
            "binompdf(",
            "binomcdf(",
            "det(",
            "rref(",
            "transpose(",
            "piecewise(",
          ],
        ],
      ];
      const aliases = {
        "³√(": "cbrt(",
        "ˣ√(": "root(",
        "Σ(": "sum(",
        "logBASE(": "logBase(",
        "R►Pr(": "pr(",
        "R►Pθ(": "pt(",
        "P►Rx(": "rx(",
        "P►Ry(": "ry(",
        "√(": "sqrt(",
        e: "ℯ",
      };
      for (const [path, group, items] of categories) {
        for (const name of items) {
          await entry.fill("");
          await keys(...path);
          if (group) await menu(group);
          await menu(name);
          await mode("Calculate");
          assert.equal(await entry.inputValue(), aliases[name] ?? name, name);
        }
      }
      const otherInputs = categories
        .slice(0, -1)
        .flatMap(([, , items]) => items);
      for (const name of new Set(otherInputs)) {
        await entry.fill("");
        await keys("2nd", "0");
        await menu(name);
        assert.equal(
          await entry.inputValue(),
          aliases[name] ?? name,
          "Catalog · " + name,
        );
      }
      mark("Catalog function inserts");

      for (const symbol of [
        ..."ABCDEFGHIJKLMNOPQRSTUVWXYZθ",
        ...Array.from("123456", (s) => "L" + s),
        ...Array.from("ABCDEFGHIJ", (s) => "[" + s + "]"),
      ]) {
        await entry.fill("");
        await keys("Vars");
        await press(symbol);
        assert.equal(await entry.inputValue(), symbol);
      }
      for (const [link, target] of [
        ["Lists", "List"],
        ["Matrices", "Matrix"],
      ]) {
        await keys("ON", "Vars");
        await press(link);
        await mode(target);
      }
      for (const [link, target] of Object.entries({
        Draw: "Draw",
        "Graph and table": "Split",
        "Stat plots": "StatPlot",
        "Graph calculations": "Calc",
        "Format graph": "Format",
        Apps: "Apps",
        Programs: "Prgm",
        "Y variables": "YVars",
      })) {
        await keys("ON", "Alpha", "Graph");
        await menu(link);
        await mode(target);
      }
      await keys("Prgm");
      for (const [item, token] of Object.entries({
        Display: "Disp ",
        Input: "Input ",
        Prompt: "Prompt ",
        If: "If ",
        For: "For(",
        While: "While ",
        Repeat: "Repeat ",
        End: "End",
        "Clear screen": "ClrHome",
      })) {
        await field("Program source").fill("");
        await keys("Alpha", "Graph");
        await menu(item);
        assert.equal(await field("Program source").inputValue(), token);
      }
    }

    await keypad();
    verifyKeys(await page.evaluate(() => window.calcClicks));
    await reset();
    await baseline();
    await menus();
    await apps();
    await graphs();
    await statistics();
    await solver();
    await lab();
    await science();
    await periodic();
    await inserts();
    await menuRoutes();
    await curveSlots();
    await done(
      "Trusted clicks on 50 keys and 81 alternate legends, all 12 apps, 240 sheet cells, 118 element transfers and graph slots. Nine hit points per key across 15 desktop sizes, memory round trip, statistics and file retries. Synthetic inputs only.",
    );
  },
);
