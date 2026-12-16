import { ascii, kind } from "./tag/images.js";

const MiB = 1024 ** 2;
function header(bytes) {
  const known = kind(bytes);
  if (known) return known;
  const prefix = ascii(bytes, 0, 12);
  if (prefix.startsWith("RIFF")) {
    if (prefix.slice(8) === "WAVE") return "WAV";
    if (prefix.slice(8) === "AVI ") return "AVI";
  }
  if (prefix.startsWith("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"))
    return "OLE document";
  if (prefix === "\x30\x26\xb2\x75\x8e\x66\xcf\x11\xa6\xd9\x00\xaa")
    return "ASF / WMV";
  if (prefix.startsWith("fLaC")) return "FLAC";
  if (prefix.startsWith("OggS")) return "Ogg";
  if (prefix.startsWith("\x1a\x45\xdf\xa3")) return "WebM / MKV";
  if (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0) return "MPEG audio";
  if (prefix.startsWith("BM")) return "BMP";
  if (prefix.startsWith("\0\0\x01\0")) return "ICO";
  if (prefix.startsWith("PK\x05\x06")) return "ZIP container";
  if (prefix.startsWith("MK01")) return "MunchKit encrypted file";
  return "";
}

function browserPlaysAVI() {
  return !!globalThis.document
    ?.createElement("video")
    .canPlayType?.("video/x-msvideo");
}

// Only peek at signatures. Full decoding and validation stay with the chosen tool.
export async function suggest(files, playsAVI = browserPlaysAVI) {
  if (!files.length) throw Error("Choose a file.");
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  const single = files.length === 1;
  const names = [];
  if (bytes > 120 * MiB) {
    if (single)
      return {
        bytes,
        label: "Above 120 MiB · basic details only",
        names: ["MunchTag", "Hex viewer"],
      };
    throw Error("Choose up to 120 MiB in total.");
  }
  const types = [];
  // Bound parallel reads even if the user drops a large collection of tiny files.
  for (let start = 0; start < files.length; start += 16) {
    const batch = files.slice(start, start + 16);
    types.push(
      ...(await Promise.all(
        batch.map(async (f) =>
          header(new Uint8Array(await f.slice(0, 12).arrayBuffer())),
        ),
      )),
    );
  }
  const every = (allowed, ext) =>
    types.every((t, i) => allowed.includes(t) && ext.test(files[i].name));
  const n = files.length;
  const file = files[0];
  const label = single ? types[0] || "File" : n + " files";
  if (every(["PDF"], /\.pdf$/i)) {
    if (single) {
      if (bytes <= 16 * MiB)
        names.push("PDF viewer", "Compress PDF", "PDF editor");
      names.push("Extract PDF pages", "Rotate PDF");
      if (bytes <= 32 * MiB)
        names.push(
          "Organize PDF",
          "Split PDF to ZIP",
          "Sign PDF",
          "Inspect PDFs",
          "Watermark PDF",
          "Crop PDF",
          "Resize PDF",
          "PDF stamps",
          "N-up PDF",
          "PDF booklet",
          "Flatten PDF forms",
        );
      if (bytes <= 16 * MiB)
        names.push(
          "Annotate PDF",
          "PDF properties",
          "Extract PDF images",
          "Protect PDF",
          "Change PDF password",
          "Image and PDF OCR",
          "PDF to images",
          "PDF to text",
          "Mask PDF",
          "PDF to Word",
          "PDF to Excel & CSV",
          "PDF to PowerPoint",
          "PDF word count",
          "PDF to HTML",
          "PDF attachments",
          "PDF read aloud",
        );
    } else {
      names.push("Merge PDFs");
      if (n === 2 && bytes <= 32 * MiB) {
        names.push("Interleave PDFs");
        if (files.every((f) => f.size <= 16 * MiB)) names.push("Compare PDFs");
      }
      if (n <= 20 && bytes <= 32 * MiB) names.push("Inspect PDFs");
    }
  }
  const basicImages = every(["JPEG", "PNG", "WebP"], /\.(jpe?g|png|webp)$/i);
  if (basicImages) {
    if (single)
      names.push(
        "Image compressor",
        "Image resizer",
        "Image converter",
        "Social crop",
        "Photo editor",
        "Photo effects",
        "Rotate photo",
        "Watermark",
        "Clean image copy",
        "Redact photo",
        "Background remover",
        "Object detector",
        "Upscale image",
        "QR scanner",
        "Image details",
        "Photo captions",
        "Picture frame",
        "Print photo",
        "Favicon maker",
        "Signature studio",
        "Split image",
        "Image to ASCII",
        "Color vision",
      );
    if (single && types[0] === "PNG" && bytes <= 24 * MiB)
      names.splice(1, 0, "PNG compressor");
    if (!types.includes("WebP")) names.push("Photos to PDF");
    if (n <= 20) names.push("Document scanner");
    if (n <= 12) names.push("Image and PDF OCR");
    if (n <= 2) names.push("ID card to PDF");
    if (n === 2) names.push("Compare images");
    if (!single && n <= 40) names.push("Photo layouts", "Image details");
    if (!single && n <= 16) names.push("Photos to reel");
    if (!single && n <= 150) names.push("GIF maker");
    if (single && bytes <= 4 * MiB) names.push("Image Base64");
  }
  if (single && every(["GIF"], /\.gif$/i) && bytes <= 24 * MiB)
    names.push("GIF frames", "GIF compressor", "GIF to video");
  if (
    n <= 60 &&
    every(
      ["JPEG", "PNG", "WebP", "GIF", "HEIF / AVIF", "BMP", "TIFF", "ICO"],
      /\.(jpe?g|png|webp|gif|avif|bmp|ico|heic|heif|tiff?)$/i,
    )
  )
    names.push("Batch image converter");
  if (single && bytes <= 32 * MiB && every(["MP4 / MOV"], /\.m4r$/i))
    names.push("Ringtone maker");
  if (
    every(
      ["MP3", "MPEG audio", "WAV", "FLAC", "Ogg", "MP4 / MOV", "WebM / MKV"],
      /\.(mp3|flac|wav|ogg|m4a|aac|webm)$/i,
    ) &&
    files.every((f) => !/\.webm$/i.test(f.name) || f.type?.startsWith("audio/"))
  ) {
    if (single) {
      if (bytes <= 32 * MiB && !/\.aac$/i.test(file.name))
        names.push(
          "Audio trimmer",
          "Audio inspector",
          "Voice cleanup",
          "Audio to WAV",
          "Normalize audio",
          "Audio fade",
          "Audio volume",
          "Remove silence",
          "Audio speed",
          "Reverse audio",
          "Stereo to mono",
        );
      if (bytes <= 32 * MiB) names.push("Ringtone maker");
      if (bytes <= 64 * MiB)
        names.push(
          "Audio converter",
          "Pitch shifter",
          "Audio tempo",
          "Transcribe audio & video",
        );
    } else if (
      n <= 16 &&
      bytes <= 32 * MiB &&
      !files.some((f) => /\.aac$/i.test(f.name))
    )
      names.push("Join audio");
  }
  if (
    single &&
    bytes <= 32 * MiB &&
    (every(["AVI"], /\.avi$/i) || every(["ASF / WMV"], /\.(wmv|asf)$/i))
  )
    names.push("AVI and WMV to MP4");
  if (
    single &&
    (every(["MP4 / MOV", "WebM / MKV"], /\.(mp4|m4v|webm|mov|mkv)$/i) ||
      (every(["AVI"], /\.avi$/i) && playsAVI())) &&
    !file.type?.startsWith("audio/")
  ) {
    if (bytes <= 64 * MiB && /\.mkv$/i.test(file.name))
      names.push("Remux video");
    names.push(
      "Video editor",
      "Trim video",
      "Compress video",
      "Convert video",
      "Video inspector",
      "Video frame",
      "Video captions",
      "Video aspect ratio",
      "Video thumbnails",
      "Mute video",
      "Rotate video",
      "Crop video",
      "Resize video",
      "Video speed",
      "Video color",
      "Flip video",
    );
    if (!/\.avi$/i.test(file.name) && bytes <= 64 * MiB)
      names.push(
        "Remux video",
        "Extract video audio",
        "Transcribe audio & video",
        "Mix video audio",
        "Clean video audio",
        "Video stabilizer",
        "Multicam sync",
      );
    if (/\.(mp4|webm|mov)$/i.test(file.name)) names.push("Video to GIF");
  }
  if (single) {
    if (
      types[0] === "OLE document" &&
      /\.doc$/i.test(file.name) &&
      bytes <= 16 * MiB
    )
      names.push("Word to PDF");
    if (types[0] === "ZIP container") {
      if (/\.xlsx$/i.test(file.name) && bytes <= 16 * MiB)
        names.push("Excel export");
      if (/\.docx$/i.test(file.name) && bytes <= 16 * MiB)
        names.push("Word to PDF");
      if (/\.zip$/i.test(file.name)) names.push("ZIP extractor");
    }
    if (!types[0]) {
      if (/\.(csv|json|txt)$/i.test(file.name)) names.push("CSV studio");
      if (/\.(csv|tsv|txt)$/i.test(file.name))
        names.push("Table tools", "CSV to Excel");
      if (/\.(vtt|srt)$/i.test(file.name)) names.push("Subtitle editor");
      if (/\.svg$/i.test(file.name) && bytes <= MiB)
        names.push("Batch image converter");
    }
    if (types[0] === "MunchKit encrypted file") names.push("File encryption");
    names.push("MunchTag", "File inspector", "Hex viewer");
    if (bytes <= 64 * MiB) names.push("File encryption");
  } else {
    if (n === 2) names.push("Compare files");
    if (n <= 500) names.push("Duplicate files");
    if (n <= 1000) names.push("Batch rename");
  }
  names.push("Zip files");
  return { names: [...new Set(names)], label, bytes };
}
export function mountRouter(dialog, launch) {
  const pick = document.querySelector("#pick-files"),
    panel = document.querySelector("#routes");
  let revision = 0;
  function clear() {
    revision++;
    panel.hidden = true;
    panel.replaceChildren();
    document.body.classList.remove("file-hover");
  }
  const button = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = fn;
    panel.append(b);
    return b;
  };
  async function select(input) {
    const files = Array.from(input);
    if (!files.length || dialog.open) return;
    clear();
    const token = revision;
    panel.hidden = false;
    const line = document.createElement("strong");
    line.textContent = "Reading file headers…";
    panel.append(line);
    button("Clear", () => {
      clear();
      pick.focus();
    });
    try {
      const result = await suggest(files);
      if (token !== revision || dialog.open) return;
      line.textContent =
        (files.length === 1 ? files[0].name + " · " : "") +
        result.label +
        " · " +
        result.bytes.toLocaleString() +
        " bytes";
      const more = [];
      let toggle;
      for (const [index, title] of result.names.entries()) {
        if (index === 5) {
          const show = "+" + (result.names.length - 5) + " more tools";
          toggle = button(show, () => {
            const expanded = toggle.getAttribute("aria-expanded") !== "true";
            toggle.setAttribute("aria-expanded", String(expanded));
            toggle.textContent = expanded ? "Fewer tools" : show;
            for (const item of more) item.hidden = !expanded;
          });
          toggle.setAttribute("aria-expanded", "false");
        }
        const choice = button(title, () => {
          try {
            const transfer = new DataTransfer();
            files.forEach((f) => transfer.items.add(f));
            launch(title, transfer);
          } catch {
            line.textContent = "Open the tool below and use its file picker.";
          }
        });
        if (toggle) {
          choice.hidden = true;
          more.push(choice);
        }
      }
    } catch (error) {
      if (token === revision) line.textContent = error.message;
    }
  }
  pick.onclick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.onchange = () => select(input.files);
    input.click();
  };
  const fileDrag = (e) =>
    !dialog.open && Array.from(e.dataTransfer?.types || []).includes("Files");
  window.addEventListener("dragover", (e) => {
    if (fileDrag(e)) {
      e.preventDefault();
      document.body.classList.add("file-hover");
    }
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) document.body.classList.remove("file-hover");
  });
  window.addEventListener("drop", (e) => {
    document.body.classList.remove("file-hover");
    if (!dialog.open && e.dataTransfer?.files?.length) {
      e.preventDefault();
      select(e.dataTransfer.files);
    }
  });
  window.addEventListener("pagehide", clear);
  return clear;
}
