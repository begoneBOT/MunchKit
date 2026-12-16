import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const html = readFileSync("docs/index.html", "utf8");

export function app(t, preferences = {}) {
  let pixels;
  const errors = [];
  const downloads = [];
  const dom = new JSDOM(html, {
    url: "https://example.test/MunchKit/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on("jsdomError", (e) =>
      errors.push(e.message),
    ),
    beforeParse(w) {
      for (const [name, value] of Object.entries(preferences))
        w.localStorage.setItem("munchkit-" + name, JSON.stringify(value));
      Object.assign(w, {
        TextEncoder,
        TextDecoder,
        Blob,
        File,
        DecompressionStream,
      });
      Object.defineProperty(w, "crypto", { value: crypto });
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event("close"));
      };
      // QRCode uses a pixel buffer. Exercise its renderer without native canvas.
      w.HTMLCanvasElement.prototype.getContext = function () {
        return {
          canvas: this,
          createImageData: (x, y) => ({
            data: new Uint8ClampedArray(x * y * 4),
          }),
          // Render-free canvas for the backdrop, icon and signature previews.
          // Pixel outputs are exercised separately in desktop browsers.
          clearRect() {},
          scale() {},
          translate() {},
          rotate() {},
          rect() {},
          strokeText() {},
          fill() {},
          setTransform() {},
          resetTransform() {},
          save() {},
          restore() {},
          fillRect() {},
          beginPath() {},
          closePath() {},
          clip() {},
          roundRect() {},
          arc() {},
          fillText() {},
          stroke() {},
          moveTo() {},
          lineTo() {},
          drawImage() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
          measureText: () => ({
            width: 5,
            actualBoundingBoxAscent: 4,
            actualBoundingBoxDescent: 1,
          }),
          putImageData({ data }) {
            pixels = data;
          },
        };
      };
      w.URL.createObjectURL = (blob) => {
        downloads.push({ blob });
        return "blob:test";
      };
      w.HTMLAnchorElement.prototype.click = function () {
        downloads.at(-1).name = this.download;
      };
    },
  });
  const w = dom.window;
  t.after(() => {
    w.close();
    assert.deepEqual(errors, []);
  });
  const q = (s) => w.document.querySelector(s);
  const all = (s) => [...w.document.querySelectorAll(s)];
  const titles = () => all(".open b").map((b) => b.textContent);
  const open = (title) => {
    const b = all(".open b").find((b) => b.textContent === title);
    assert.ok(b, title);
    b.click();
    assert.equal(q("dialog").open, true, title);
    assert.equal(q("#title").textContent, title);
  };
  const input = async (selector, value) => {
    const el = q("#work " + selector);
    el.value = value;
    await el.oninput();
  };
  const files = (...items) => {
    const el = q("#work input[type=file]");
    Object.defineProperty(el, "files", { value: items, configurable: true });
    return el;
  };
  const result = () => q("#work textarea[readonly]").value;
  const action = async (label) => {
    const button = all("#work button").find(
      (b) => b.textContent.trim() === label,
    );
    assert.ok(button, label);
    await button.onclick();
    assert.equal(button.disabled, false);
    assert.equal(button.hasAttribute("aria-busy"), false);
  };
  return {
    w,
    q,
    all,
    open,
    titles,
    input,
    files,
    downloads,
    action,
    result,
    pixels: () => pixels,
  };
}
