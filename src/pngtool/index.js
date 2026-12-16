import { maxBytes } from "./codec.js";
import { optimizePNG } from "./optimize.js";

export function registerPNGTool(kit) {
  const {
    tool,
    field,
    files,
    selected,
    button,
    node,
    line,
    status,
    active,
    onClose,
    number,
    download,
  } = kit;
  tool(
    "PNG compressor",
    "Images",
    "image-down",
    "Optimize a transparent PNG or fit a byte limit.",
    () => {
      const alive = active(),
        picker = files("image/png,.png");
      const row = line();
      const limit = field("Maximum KB (optional)", "number", undefined, row);
      limit.min = 1;
      limit.max = 120000;
      limit.placeholder = "e.g. 100";
      const mode = field(
        "Allowed changes",
        [
          "Lossless pixels",
          "Fewer colors",
          "Smaller dimensions",
          "Fewer colors and smaller dimensions",
        ],
        undefined,
        row,
      );
      const minimum = field("Minimum long edge (px)", "number", 128);
      minimum.min = 1;
      minimum.max = 16384;
      const note = node("small", "", "file-hint");
      node(
        "small",
        "Still, non-interlaced PNGs up to 8 bits per channel, 24 MiB and 6 million pixels. Re-encoding may remove text and other metadata. Color profiles and EXIF are retained.",
        "file-hint",
      );
      const controls = [picker, limit, mode, minimum];
      let previewURL;
      function clear() {
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = undefined;
        result.replaceChildren();
        result.hidden = true;
      }
      function update() {
        clear();
        status();
        minimum.parentElement.hidden = mode.selectedIndex < 2;
        minimum.parentElement.style.display = minimum.parentElement.hidden
          ? "none"
          : "";
        const options = [
          "Leave the limit blank to optimize without changing any pixel values.",
          "If needed, reduce RGB colors while keeping each pixel’s alpha value.",
          "If needed, shrink proportionally without going below the minimum long edge.",
          "If needed, try fewer colors first, then smaller dimensions. Resizing blends neighboring pixels.",
        ];
        note.textContent = "1 KB = 1,000 bytes. " + options[mode.selectedIndex];
      }
      onClose(clear);
      button("Compress PNG", async () => {
        clear();
        const [file] = selected(picker);
        if (file.size > maxBytes) throw Error("Choose a PNG up to 24 MiB.");
        const target =
          limit.value || limit.validity?.badInput
            ? number(limit, 1, 120000, true) * 1000
            : undefined;
        const reduce = [1, 3].includes(mode.selectedIndex),
          shrink = mode.selectedIndex >= 2;
        if ((reduce || shrink) && !target)
          throw Error("Enter a maximum size or select Lossless pixels.");
        const minEdge = shrink ? number(minimum, 1, 16384, true) : undefined;
        controls.forEach((el) => (el.disabled = true));
        status("Reading PNG…");
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!alive()) return;
          const output = await optimizePNG(bytes, {
            target,
            reduce,
            shrink,
            minEdge,
            active: alive,
            progress: status,
          });
          if (!alive()) return;
          const blob = new Blob([output.bytes], { type: "image/png" });
          if (target && blob.size > target)
            throw Error("The result exceeds the byte limit.");
          const fmt = (n) => n.toLocaleString();
          const percent = ((100 * (file.size - blob.size)) / file.size).toFixed(
            1,
          );
          result.hidden = false;
          node(
            "strong",
            fmt(file.size) +
              " → " +
              fmt(blob.size) +
              " bytes · " +
              percent +
              "% saved",
            "",
            result,
          );
          node(
            "p",
            output.width +
              " × " +
              output.height +
              " px · " +
              output.mode +
              (output.colors
                ? " · " + output.colors + " palette entries"
                : "") +
              (target ? " · Within " + fmt(target) + " bytes" : ""),
            "",
            result,
          );
          previewURL = URL.createObjectURL(blob);
          const preview = node("img", undefined, "", result);
          preview.alt = "Compressed PNG preview";
          preview.style.cssText =
            "display:block;max-width:100%;max-height:230px;margin:10px auto;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0/18px 18px";
          preview.src = previewURL;
          const save = button(
            "Download PNG",
            () =>
              download(
                file.name.replace(/\.png$/i, "") + "-optimized.png",
                blob,
              ),
            result,
          );
          status(
            output.unchanged
              ? "No smaller version found. The download keeps the original file."
              : "The PNG is ready to download.",
          );
          save.focus();
        } finally {
          controls.forEach((el) => (el.disabled = false));
        }
      });
      const result = node("div", "", "result");
      controls.forEach((el) => {
        el.addEventListener("input", update);
        el.addEventListener("change", update);
      });
      update();
    },
    "compress png shrink reduce size lossless optimize transparent transparency palette colors kilobytes target kb 20kb 50kb 100kb 200kb 500kb 1mb",
  );
}
