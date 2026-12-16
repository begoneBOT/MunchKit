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
    async function pattern(width = 57, height = 39) {
      const payload = await page.evaluate(
        ({ width, height }) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#246abc";
          ctx.fillRect(4, 4, width - 8, height - 8);
          ctx.fillStyle = "#fa7756";
          ctx.beginPath();
          ctx.arc(width * 0.5, height * 0.5, height * 0.3, 0, Math.PI * 2);
          ctx.fill();
          return canvas.toDataURL("image/png").split(",")[1];
        },
        { width, height },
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
          const data = JSON.parse(
            await download("Download JSON", /objects\.json$/),
          );
          assert.equal(data.width, 57);
          assert.equal(data.height, 39);
          assert.ok(Array.isArray(data.objects));
          for (const box of data.objects)
            assert.ok(
              box.x >= 0 &&
                box.y >= 0 &&
                box.x + box.width <= 57 &&
                box.y + box.height <= 39,
            );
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
