import assert from "node:assert/strict";
import { resolve } from "node:path";
import { unzipSync } from "fflate";

// Check real exports without retrying. A browser that only decodes WebP
// must still produce a valid image on the first click.
export async function checkDownloadRouting({
  page,
  open,
  pick,
  click,
  exportBytes,
  jpg,
}) {
  const photo = { name: "test.jpg", mimeType: "image/jpeg", buffer: jpg };
  const archive = await page.evaluate(
    () =>
      navigator.userAgent.includes("Firefox/") &&
      navigator.userAgent.includes("Macintosh"),
  );
  const webp = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        canvas.toBlob(
          (blob) => resolve(blob?.type === "image/webp"),
          "image/webp",
        );
      }),
  );
  for (const [tool, fallback] of [
    ["Image compressor", "JPEG"],
    ["Image converter", "PNG"],
  ]) {
    await open(tool);
    await pick(photo);
    await page.waitForSelector("#work canvas:visible");
    const format = page.locator("#work [name=export-as]");
    assert.equal(
      await format.inputValue(),
      webp && !archive ? "WebP" : fallback,
    );
    assert.equal(
      await format
        .locator("option")
        .allTextContents()
        .then((a) => a.includes("WebP")),
      webp,
    );
    const bytes = await exportBytes("Download image");
    if (webp && !archive) assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    else if (fallback === "PNG") assert.equal(bytes.readUInt32BE(), 0x89504e47);
    else assert.equal(bytes.readUInt16BE(), 0xffd8);
    if (webp && archive) {
      await format.selectOption("WebP");
      assert.equal(
        await format.evaluate((el) => el.selectedOptions[0].label),
        "WebP (ZIP)",
      );
      const files = unzipSync(await exportBytes("Download image"));
      const names = Object.keys(files);
      assert.equal(names.length, 1);
      assert.match(names[0], /\.webp$/);
      assert.equal(
        await page.locator("#save-result").getAttribute("download"),
        names[0] + ".zip",
      );
      const image = Buffer.from(files[names[0]]);
      assert.equal(image.toString("ascii", 0, 4), "RIFF");
      assert.equal(image.toString("ascii", 8, 12), "WEBP");
      await page.evaluate(async (bytes) => {
        const bitmap = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: "image/webp" }),
        );
        const canvas = document.querySelector("#work canvas");
        if (bitmap.width !== canvas.width || bitmap.height !== canvas.height)
          throw Error("WebP dimensions changed");
        bitmap.close();
      }, Array.from(image));
    }
  }

  // Photo editor must work in browsers without CanvasRenderingContext2D.filter.
  // Compare solid, translucent and transparent areas of a synthetic image.
  await open("Photo editor");
  const sample = await page.evaluate(() => {
    const image = document.createElement("canvas");
    image.width = 144;
    image.height = 80;
    const ctx = image.getContext("2d");
    ctx.fillStyle = "rgb(120 40 30)";
    ctx.fillRect(0, 0, 48, 80);
    ctx.fillStyle = "rgba(130,90,180,0.5)";
    ctx.fillRect(48, 0, 48, 80);
    return image.toDataURL().split(",")[1];
  });
  await pick({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(sample, "base64"),
  });
  await page.waitForSelector("#work canvas:visible");
  await page.locator('#work input[type="range"]').evaluateAll((controls) => {
    controls.forEach((el, i) => {
      el.value = [130, 80, 60][i];
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  await page.waitForFunction(() => {
    const ctx = document.querySelector("#work canvas").getContext("2d");
    return ctx.getImageData(24, 40, 1, 1).data[1] > 65;
  });
  const readColors = (bytes) =>
    page.evaluate(
      async (bytes) => {
        let image = document.querySelector("#work canvas");
        if (bytes) {
          const decoded = await createImageBitmap(
            new Blob([new Uint8Array(bytes)]),
          );
          image = document.createElement("canvas");
          image.width = decoded.width;
          image.height = decoded.height;
          image.getContext("2d").drawImage(decoded, 0, 0);
          decoded.close?.();
        }
        const ctx = image.getContext("2d");
        return [24, 72, 120].map((x) =>
          Array.from(ctx.getImageData(x, 40, 1, 1).data),
        );
      },
      bytes && Array.from(bytes),
    );
  const preview = await readColors();
  const pngColors = await readColors(await exportBytes("Download image"));
  for (const colors of [preview, pngColors]) {
    const [solid, half, clear] = colors;
    for (const [i, n] of [124, 74, 68].entries())
      assert.ok(Math.abs(solid[i] - n) <= 2, JSON.stringify(colors));
    for (const [i, n] of [150, 125, 182].entries())
      assert.ok(Math.abs(half[i] - n) <= 6, JSON.stringify(colors));
    assert.equal(solid[3], 255);
    assert.ok(Math.abs(half[3] - 128) <= 1);
    assert.equal(clear[3], 0);
  }
  await page.locator("#work [name=export-as]").selectOption("JPEG");
  const [solid, half, clear] = await readColors(
    await exportBytes("Download image"),
  );
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(solid[i] - preview[0][i]) <= 5);
    assert.ok(Math.abs(half[i] - (255 + preview[1][i]) / 2) <= 5);
    assert.ok(clear[i] >= 251);
  }

  // Use the actual image header, even for a file with a misleading type.
  await open("Image Base64");
  const png = Buffer.from(sample, "base64");
  await pick({ name: "mislabeled.jpg", mimeType: "image/jpeg", buffer: png });
  await page.waitForSelector("#work canvas:visible");
  assert.deepEqual(await exportBytes("Save image"), png);
  assert.equal(
    await page.locator("#save-result").getAttribute("download"),
    "picture.png",
  );

  // Use the actual verified pack without connecting to a host. Stage its
  // File outside the dialog so the only delivery to the tool is the drop.
  await open("Image and PDF OCR");
  await pick(photo);
  const pack = '#work input[accept=".pack"]';
  const source = page.locator("#work input[type=file]").first();
  await page.evaluate(() => {
    const stage = document.createElement("input");
    stage.type = "file";
    stage.hidden = true;
    stage.id = "drop-fixture";
    document.body.append(stage);
  });
  const stage = page.locator("#drop-fixture");
  const drop = (selector) =>
    page.locator(selector).evaluate((target) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(document.querySelector("#drop-fixture").files[0]);
      target.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });
  try {
    await stage.setInputFiles(resolve("docs/MunchKit-OCR.pack"));
    for (const target of [pack, "#work"]) {
      await drop(target);
      await page
        .getByText("English and Hindi pack verified.", { exact: true })
        .waitFor();
      assert.equal(await source.evaluate((el) => el.files[0].name), photo.name);
      await click("Forget pack");
    }

    // Hidden signature fields should never swallow a drop. Once visible,
    // the same image belongs to the signature field and not the PDF field.
    await open("Sign PDF");
    await stage.setInputFiles(photo);
    const signature = page.locator('#work input[type="file"]').last();
    await drop("#work");
    assert.equal(await signature.evaluate((el) => el.files.length), 0);
    await page.locator("#work [name=mark]").selectOption("Signature image");
    await drop("#work");
    assert.equal(
      await signature.evaluate((el) => el.files[0]?.name),
      photo.name,
    );
    assert.equal(await source.evaluate((el) => el.files.length), 0);
  } finally {
    await stage.evaluate((el) => el.remove());
  }
}
