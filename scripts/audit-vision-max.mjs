// Run after building. Pass a real local Vision Max file. No upload or model mock.
// AUDIT_CPU=1 forces the CPU path. AUDIT_ALL_LEVELS=1 also runs both alternatives.
// AUDIT_RECOVERY=1 simulates a damaged file and a lost GPU on a WebGPU desktop.
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { audit } from "./audit-harness.mjs";
import { MAX_NAME, MAX_URL, MAX_SIZE } from "../src/vision/max-pack.js";

const pack = resolve(process.argv[2] || MAX_NAME);
assert.equal(
  (await stat(pack)).size,
  MAX_SIZE,
  "Pass the verified Vision Max pack as a path",
);
const recovery = process.env.AUDIT_RECOVERY === "1";
const cpu = process.env.AUDIT_CPU === "1",
  full = process.env.AUDIT_ALL_LEVELS === "1";
await audit(
  async ({
    start,
    click,
    page,
    done,
    q,
    mark,
    resize,
    download,
    btn,
    engine,
  }) => {
    page.setDefaultTimeout(30000);
    const menu = (name) => page.getByRole("combobox", { name, exact: true });
    const photo = q("#work input[type=file]").first();
    const packPicker = q('#work [accept=".pack"]');
    const status = q("#status");
    async function pattern(width = 57, height = 39, clocks = false) {
      const payload = await page.evaluate(
        ({ width, height, clocks }) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#246abc";
          ctx.fillRect(4, 4, width - 8, height - 8);
          // Keep a deliberate translucent edge even on browsers that use
          // nearest-neighbor samples at the boundary of opaque artwork.
          ctx.fillStyle = "#246abc80";
          ctx.fillRect(2, 4, 2, height - 8);
          ctx.fillStyle = "#fa7756";
          ctx.beginPath();
          ctx.arc(width * 0.5, height * 0.5, height * 0.3, 0, Math.PI * 2);
          ctx.fill();
          if (clocks) {
            // Each clock belongs to a different close-up. The right one
            // checks the offset from the crop back into the original PNG.
            ctx.fillStyle = "#dfdcd3";
            ctx.fillRect(0, 0, width, height);
            for (const x of [112, width - 112]) {
              ctx.save();
              ctx.translate(x, height / 2);
              ctx.beginPath();
              ctx.arc(0, 0, 78, 0, 2 * Math.PI);
              ctx.fillStyle = "white";
              ctx.fill();
              ctx.lineWidth = 9;
              ctx.strokeStyle = ctx.fillStyle = "#16191a";
              ctx.stroke();
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.font = "bold 15px sans-serif";
              for (let n = 1; n <= 12; n++) {
                const angle = (n * Math.PI) / 6;
                ctx.fillText(n, 59 * Math.sin(angle), -59 * Math.cos(angle));
              }
              ctx.lineWidth = 5;
              ctx.beginPath();
              ctx.moveTo(-29, -18);
              ctx.lineTo(0, 0);
              ctx.lineTo(41, -25);
              ctx.stroke();
              ctx.restore();
            }
          }
          return canvas.toDataURL("image/png").split(",")[1];
        },
        { width, height, clocks },
      );
      await photo.setInputFiles({
        name: "test.png",
        mimeType: "image/png",
        buffer: Buffer.from(payload, "base64"),
      });
      await q("#work canvas:visible").waitFor();
      mark("Choose test image " + width + "×" + height);
    }
    async function run(action, checkBackend = true) {
      await click(action);
      await page.waitForFunction(
        () =>
          document.querySelector("#status.error") ||
          document.querySelector("#work [name=show]")?.offsetWidth,
        null,
        { timeout: 440000 },
      );
      const message = await status.textContent();
      assert.match(message, / · (CPU|GPU) · Done/, message);
      if (checkBackend && cpu) assert.match(message, /CPU/);
      assert.equal(await q("#status.error").count(), 0);
      mark(message);
      await resize(520, 400);
      await resize(1480, 890);
    }
    async function png(label, width = 57, height = 39, alpha = false) {
      const out = await download(label, /\.png$/);
      assert.equal(out.readUInt32BE(0), 0x89504e47);
      assert.equal(out.readUInt32BE(16), width);
      assert.equal(out.readUInt32BE(20), height);
      if (alpha) {
        const samples = await page.evaluate(async (encoded) => {
          const image = new Image();
          image.src = "data:image/png;base64," + encoded;
          await image.decode();
          const c = document.createElement("canvas");
          c.width = image.width;
          c.height = image.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(image, 0, 0);
          const pixel = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
          return [pixel(0, 0), pixel(c.width >> 1, c.height >> 1)];
        }, out.toString("base64"));
        assert.deepEqual(
          samples,
          [0, 255],
          "Original transparent corners and opaque center must survive.",
        );
      }
      return out;
    }
    async function checkDetail(enhanced) {
      const amount = q("#work [name=ai-detail]");
      assert.equal(await amount.inputValue(), "100");
      await menu("Show").selectOption("Standard center");
      assert.ok(await amount.isHidden());
      const reference = await q("#work canvas").evaluate(
        (canvas) => canvas.toDataURL().split(",")[1],
      );
      await menu("Show").selectOption("Full result");
      const save = async (value) => {
        await amount.fill(String(value));
        assert.equal(await amount.inputValue(), String(value));
        assert.ok(
          await q("#work p")
            .filter({ hasText: " " + value + "% AI detail" })
            .isVisible(),
        );
        return png("Download 4× PNG", 228, 156, true);
      };
      const zero = await save(0);
      const quarter = await save(25);
      const restored = await save(100);
      assert.ok(
        restored.equals(enhanced),
        "Restoring 100% changed the original 4× result",
      );
      const stats = await page.evaluate(
        async (files) => {
          const [standard, base, mixed, ai] = await Promise.all(
            files.map(async (encoded) => {
              const image = new Image();
              image.src = "data:image/png;base64," + encoded;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = image.width;
              canvas.height = image.height;
              const ctx = canvas.getContext("2d");
              ctx.drawImage(image, 0, 0);
              return ctx.getImageData(0, 0, image.width, image.height).data;
            }),
          );
          let soft = 0,
            changed = 0,
            maxError = 0;
          for (let i = 0; i < base.length; i += 4) {
            const alpha = base[i + 3];
            if (mixed[i + 3] !== alpha || ai[i + 3] !== alpha)
              throw Error("Detail changed alpha at pixel " + i / 4);
            if (alpha > 0 && alpha < 255) soft++;
            // Check blend weights on opaque pixels, where decoding cannot
            // introduce rounding from premultiplied alpha.
            if (alpha !== 255) continue;
            for (let j = i; j < i + 3; j++) {
              const expected = base[j] * 0.75 + ai[j] * 0.25;
              maxError = Math.max(maxError, Math.abs(mixed[j] - expected));
              if (mixed[j] !== base[j] && mixed[j] !== ai[j]) changed++;
            }
          }
          return {
            standardMatches:
              standard.length === base.length &&
              standard.every((v, i) => v === base[i]),
            soft,
            changed,
            maxError,
          };
        },
        [
          reference,
          ...[zero, quarter, enhanced].map((bytes) => bytes.toString("base64")),
        ],
      );
      assert.ok(stats.standardMatches, "0% should match standard enlargement");
      assert.ok(stats.soft > 0, "Missing translucent edge samples");
      assert.ok(stats.changed > 0, "25% produced no intermediate colors");
      assert.ok(stats.maxError <= 1, "25% deviates from a quarter blend");
      mark(
        "4× detail 0/25/100% · " +
          stats.soft +
          " translucent pixels preserved · " +
          stats.changed +
          " intermediate channels",
      );
    }
    async function detections(width, height) {
      const data = JSON.parse(
        await download("Download JSON", /objects\.json$/),
      );
      assert.equal(data.width, width);
      assert.equal(data.height, height);
      assert.ok(Array.isArray(data.objects) && data.objects.length <= 100);
      assert.equal(
        data.minimumScore,
        Number(await q("[name=minimum-score]").inputValue()) / 100,
      );
      let previous = 1;
      for (const box of data.objects) {
        assert.ok(
          box.label &&
            box.confidence >= data.minimumScore &&
            box.confidence <= previous,
        );
        previous = box.confidence;
        assert.ok(
          [box.x, box.y, box.width, box.height].every(Number.isInteger),
        );
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.width > 0 &&
            box.height > 0 &&
            box.x + box.width <= width &&
            box.y + box.height <= height,
        );
      }
      return data.objects;
    }
    async function smallObjects() {
      const scan = menu("Scan");
      const progress = q("#work progress");
      await menu("Quality").selectOption("Maximum detail");
      assert.ok(await scan.isHidden());
      await pattern(880, 390, true);
      assert.equal(await scan.inputValue(), "Whole image");
      await menu("Quality").selectOption("Quick");
      assert.ok(await scan.isHidden());
      await menu("Quality").selectOption("Maximum detail");
      if (cpu) await menu("Processing").selectOption("CPU only");
      await scan.selectOption("Include small objects");
      assert.ok(
        await q("#work")
          .getByText(/2 overlapping close-ups/)
          .isVisible(),
      );
      // Stop precisely after the whole image. The next view can finish too
      // quickly on a GPU for a Playwright round-trip between these events.
      await q("#work button")
        .filter({ hasText: /^Stop$/ })
        .evaluate((button) => {
          const bar = document.querySelector("#work progress");
          const observer = new MutationObserver(() => {
            if (bar.max === 3 && bar.value === 1) {
              observer.disconnect();
              button.click();
            }
          });
          observer.observe(bar, {
            attributes: true,
            attributeFilter: ["value"],
          });
        });
      await click("Find objects");
      assert.ok(await scan.isDisabled());
      await page.waitForFunction(
        () =>
          document.querySelector("#status.error") ||
          document.querySelector("#status").textContent.includes("Stopped") ||
          document.querySelector("#work [name=show]")?.offsetWidth,
        null,
        { timeout: 440000 },
      );
      assert.match(await status.textContent(), /Stopped/);
      assert.ok(await scan.isEnabled());
      assert.ok(await btn("Download JSON").isHidden());
      assert.ok(await btn("Download PNG").isHidden());
      assert.ok(await progress.isHidden());
      mark("Stopped before the second view");
      await run("Find objects");
      assert.equal(await progress.getAttribute("max"), "3");
      assert.equal(await progress.getAttribute("value"), "2");
      await q("[name=minimum-score]").press("Home");
      await png("Download PNG", 880, 390);
      const boxes = await detections(880, 390);
      const clocks = boxes.filter((box) => box.label === "clock");
      assert.equal(clocks.length, 2, "Each drawn clock should appear once");
      for (const x of [112, 768]) {
        const clock = clocks.find(
          (box) => Math.abs(box.x + box.width / 2 - x) < 20,
        );
        assert.ok(clock, "Missing clock at x=" + x);
        assert.ok(Math.abs(clock.y + clock.height / 2 - 195) < 20);
        assert.ok(
          Math.abs(clock.width - 165) < 30 && Math.abs(clock.height - 165) < 30,
        );
      }
      mark(
        "Whole image plus two close-ups · two correctly placed clocks without duplicates",
      );
      await scan.selectOption("Whole image");
      assert.ok(await btn("Download JSON").isHidden());
      assert.ok(await btn("Download PNG").isHidden());
      await run("Find objects");
      assert.equal(await progress.getAttribute("value"), null);
      await png("Download PNG", 880, 390);
      await detections(880, 390);
      mark("Returned to whole image");
    }
    await start("Upscale image");
    await resize(520, 400);
    assert.equal(await q(".vision-best").getAttribute("href"), MAX_URL);
    await packPicker.setInputFiles({
      name: MAX_NAME,
      mimeType: "application/octet-stream",
      buffer: Buffer.from("wrong file"),
    });
    await q("#status.error").waitFor();
    assert.match(await status.textContent(), /verification/);
    mark("Reject invalid pack");
    if (recovery) {
      // Alter one byte of an in-memory File. The on-disk pack stays untouched.
      await packPicker.evaluate((el) => {
        el.addEventListener(
          "change",
          () => {
            const file = el.files[0],
              transfer = new DataTransfer();
            transfer.items.add(
              new File(
                [file.slice(0, file.size - 1), Uint8Array.of(0xab)],
                file.name,
              ),
            );
            el.files = transfer.files;
          },
          { capture: true, once: true },
        );
      });
      await packPicker.setInputFiles(pack, { timeout: 90000 });
      await page.waitForFunction(
        () =>
          document
            .querySelector("#status.error")
            ?.textContent.includes("This Vision Max pack did not pass"),
        null,
        { timeout: 150000 },
      );
      assert.ok(await packPicker.isVisible());
      assert.ok(await menu("Quality").isHidden());
      mark("Reject a one-byte alteration");
    }
    await pattern(1920, 1080);
    await packPicker.setInputFiles(pack, { timeout: 90000 });
    await menu("Quality").waitFor({ timeout: 150000 });
    assert.equal(await menu("Quality").inputValue(), "Natural");
    assert.equal(await q("[name=output-scale]").inputValue(), "2×");
    assert.ok(await q("[name=output-scale] option").first().isDisabled());
    assert.ok(await q("[name=quality] option").last().isDisabled());
    await click("Enlarge 2×");
    assert.ok(await menu("Quality").isDisabled());
    await click("Stop");
    assert.match(await status.textContent(), /Stopped/);
    await pattern();
    assert.ok(await q("[name=output-scale] option").first().isEnabled());
    assert.equal(await menu("Output scale").inputValue(), "4×");
    if (cpu) await menu("Processing").selectOption("CPU only");
    for (const factor of [4, 2]) {
      await menu("Output scale").selectOption(factor + "×");
      if (recovery && factor === 4) {
        assert.ok(
          !cpu && (await page.evaluate(() => !!navigator.gpu)),
          "Use recovery mode on a WebGPU desktop.",
        );
        // Fail one GPU handoff in the isolated test page. The subsequent CPU
        // attempt must receive the full model and produce a real PNG.
        await page.evaluate(() => {
          const post = Worker.prototype.postMessage;
          window.attempts = [];
          Worker.prototype.postMessage = function (data, ...args) {
            if (data?.max) {
              window.attempts.push([data.gpu, data.model.byteLength]);
              if (data.gpu) {
                queueMicrotask(() =>
                  this.dispatchEvent(
                    new MessageEvent("message", { data: { failure: true } }),
                  ),
                );
                return;
              }
              Worker.prototype.postMessage = post;
            }
            return post.call(this, data, ...args);
          };
        });
      }
      await run("Enlarge " + factor + "×");
      if (recovery && factor === 4) {
        assert.match(await status.textContent(), /CPU/);
        const attempts = await page.evaluate(() => window.attempts);
        assert.deepEqual(
          attempts.map(([gpu]) => gpu),
          [true, false],
        );
        assert.ok(attempts[0][1] > 0 && attempts[0][1] === attempts[1][1]);
        mark("Lost GPU recovered on CPU");
      }
      for (const action of [
        "Enhanced center",
        "Standard center",
        "Compare detail",
      ])
        await menu("Show").selectOption(action);
      assert.ok(await q("[name=horizontal-position]").isHidden());
      assert.ok(await q("[name=vertical-position]").isHidden());
      await q("[name=divider]").press("End");
      const standard = await png(
        "Download " + factor + "× PNG",
        factor * 57,
        factor * 39,
        true,
      );
      await menu("Show").selectOption("Full result");
      const whole = await png(
        "Download " + factor + "× PNG",
        factor * 57,
        factor * 39,
        true,
      );
      assert.ok(
        standard.equals(whole),
        "Preview settings changed the exported pixels",
      );
      if (factor === 4) await checkDetail(whole);
    }
    if (full) {
      await menu("Quality").selectOption("Texture");
      await run("Enlarge 2×");
      await png("Download 2× PNG", 114, 78, true);
      await menu("Quality").selectOption({ index: 2 });
      assert.ok(await menu("Processing").isHidden());
      await run("Enlarge 3×");
      await png("Download 3× PNG", 171, 117, true);
    }
    await done(
      engine +
        " verified the pack, cancellation, HD limits, saved dimensions and alpha.",
    );
    for (const name of ["Background remover", "Object detector"]) {
      const detect = name === "Object detector";
      await start(name);
      assert.ok(await packPicker.isHidden());
      assert.ok(await btn("Forget pack").isVisible());
      await pattern();
      for (const level of full ? [0, 1, 2] : [0]) {
        await menu("Quality").selectOption({ index: level });
        if (cpu && level !== 2)
          await menu("Processing").selectOption("CPU only");
        await run(detect ? "Find objects" : "Remove background");
        await png("Download PNG");
        if (detect) {
          await detections(57, 39);
        } else {
          await menu("Show").selectOption("Mask");
          if (level === 0) {
            assert.equal(await menu("Subject area").inputValue(), "Keep more");
            await menu("Subject area").selectOption("Main subject");
            await png("Download PNG");
            await menu("Subject area").selectOption("Keep more");
          }
          await png("Download PNG");
        }
      }
      if (detect) {
        await smallObjects();
        await click("Forget pack");
        assert.ok(await menu("Quality").isHidden());
        assert.ok(await packPicker.isVisible());
        assert.equal(await packPicker.inputValue(), "");
        await click("Find objects");
        assert.match(await status.textContent(), /pack first/);
      }
      await done(
        engine +
          " shared pack checked offline with real model outputs and retry downloads.",
      );
    }
  },
);
