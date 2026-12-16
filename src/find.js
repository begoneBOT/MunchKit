import { effects } from "./pictures/pixels.js";

// Searchable tasks share their editor. Only public numeric and menu defaults
// can be filled, never file inputs, free text, credentials or export actions.
const presets = new Map();
function shortcut(title, phrases, values = {}) {
  for (const phrase of phrases.split("|"))
    presets.set(phrase, { title, values });
}
function choices(title, label, map) {
  for (const [value, phrases] of Object.entries(map))
    shortcut(title, phrases, { [label]: value });
}
shortcut(
  "MunchRecall",
  "flashcards|study cards|study sets|import quizlet|quizlet|quizlet import|flash cards",
);
shortcut(
  "MunchCalc",
  "ti 84 plus|ti 84|ti84|graphic calculator|graphing calculator",
);
shortcut(
  "MunchTag",
  "author file|author photo|edit image metadata|image metadata|exif editor|iptc|file metadata|xmp editor",
);
shortcut("Syscall table", "linux syscalls|mips o32|syscalls");
shortcut(
  "Image and PDF OCR",
  "image to text|jpg to text|png to text|extract text from image|scanned pdf to text|ocr pdf|scan to text|pdf ocr",
);
shortcut("Image and PDF OCR", "hindi ocr|hindi image to text|hindi pdf ocr", {
  Language: "Hindi",
});
shortcut("PNG compressor", "compress png|png compressor|png optimizer");
shortcut(
  "Image compressor",
  "compress image|compress image to size|reduce image size in kb|resize image in kb",
);
shortcut(
  "Transcribe audio & video",
  "audio to pdf|transcribe audio|transcribe video|speech to text|audio to text|video to text|mp3 to text|automatic captions|audio transcript|voice to text",
);
shortcut("Transcribe audio & video", "hindi audio to text|transcribe hindi", {
  "Spoken language": "Hindi",
});
shortcut(
  "Background remover",
  "ai background remover|remove background|transparent background maker|cut out subject",
);
shortcut(
  "Clean image copy",
  "strip image metadata|remove exif|strip exif|remove gps|remove photo metadata",
);
shortcut("Photo captions", "meme editor|caption image|meme maker");
shortcut(
  "Image details",
  "image viewer|image dimensions|image palette|image size",
);
shortcut("Color vision", "color blind image|color blindness");
shortcut(
  "Image resizer",
  "resize image in pixels|resize photo|image size in pixels",
);
shortcut("Image converter", "convert image");
shortcut("Social crop", "crop image");
shortcut("Picture frame", "border image|round image");
shortcut(
  "Picture frame",
  "screenshot studio|browser screenshot|screenshot frame",
  { Shape: "Browser" },
);
shortcut(
  "Batch image converter",
  "transform images|batch rotate|rotate images|batch crop|batch flip",
);
shortcut("Batch image converter", "flip images horizontally|mirror images", {
  Mirror: "Horizontal",
});
shortcut("Batch image converter", "flip images vertically", {
  Mirror: "Vertical",
});
shortcut("Picture frame", "circle image|circle crop|crop circle", {
  Shape: "Circle",
});
shortcut(
  "Signature studio",
  "signature maker|online signature maker|signature generator|draw signature",
);
shortcut("Signature studio", "signature from photo|signature from image", {
  Source: "Photo",
});
shortcut(
  "Print photo",
  "add name and date to photo|photo with date|exam photo resizer|passport size photo maker|ssc photo resize|upsc photo resize|ibps photo signature resize|neet photo resizer|jee main photo resizer|left thumb impression resize|resize image units",
);
shortcut("Print photo", "image dpi changer|change dpi", {
  Output: "Set DPI only",
});
shortcut("Print photo", "passport photo maker a4|passport photo a4", {
  Output: "A4",
});
shortcut("Print photo", "resize image in cm", { Units: "cm" });
shortcut("Print photo", "signature resize 140x60|140x60", {
  "Size preset": "140 × 60 px",
  Framing: "Fit on white",
  Format: "JPEG",
});
shortcut(
  "Favicon maker",
  "favicon generator|emoji favicon|png to ico|make icon",
);
shortcut(
  "Backdrop studio",
  "background generator|mesh gradient|pattern generator|css pattern",
);
choices("Backdrop studio", "Style", {
  Noise: "noise texture",
  Placeholder: "placeholder image",
  Dots: "dots pattern",
  Stripes: "stripe pattern",
});
choices("Photo layouts", "Layout", {
  "Contact sheet": "contact sheet",
  "Horizontal stitch": "stitch images|join pictures|combine images",
  "Sprite sheet": "sprite sheet",
  Collage: "collage image|photo collage",
});
for (const key of Object.keys(effects)) {
  const effect = key.toLowerCase();
  shortcut(
    "Photo effects",
    effect + "|" + effect + " image|" + effect + " photo|" + effect + " filter",
    { Effect: key },
  );
}
choices("Photo effects", "Effect", {
  Edges: "edge image|edge detection",
  "Remove solid color": "remove solid background|remove solid color",
});
shortcut(
  "Document scanner",
  "webcam photo|camera scanner|scan document to pdf|photo to scanned pdf|image to pdf under size",
);
shortcut(
  "ID card to PDF",
  "mask aadhaar|aadhaar masker|pan card pdf|scan id|id photo to pdf",
);
shortcut(
  "Photos to PDF",
  "jpg to pdf|png to pdf|merge jpg to pdf|photo to pdf|image to pdf|images to pdf|jpeg to pdf",
);
choices("PDF to images", "Format", {
  JPG: "pdf to jpg|pdf to jpeg",
  PNG: "pdf to png",
  WebP: "pdf to webp",
});
shortcut("Change PDF password", "unlock pdf|remove pdf password", {
  Action: "Remove password",
});
shortcut("Protect PDF", "restrict pdf|restrict pdf editing", {
  Permissions: "No edits",
});
shortcut("Upscale image", "ai image upscaler|image upscaler|super resolution");
shortcut("PDF properties", "pdf metadata|metadata pdf|edit pdf metadata");
shortcut(
  "Annotate PDF",
  "highlight pdf|add text to pdf|add pdf comments|markup pdf",
);
shortcut(
  "PDF editor",
  "pdf editor|edit pdf|replace pdf text|replace text in pdf|edit scanned pdf|write on pdf",
);
shortcut(
  "Inspect PDFs",
  "pdf size analyzer|pdf structure|pdf page counter|pdf page size|pdf version|pdf fonts|pdf color spaces|pdf page count",
);
shortcut(
  "PDF to Excel & CSV",
  "pdf to csv|pdf to excel|pdf to xlsx|extract table",
);
shortcut("PDF to Word", "pdf to docx|convert pdf to word");
shortcut("PDF to PowerPoint", "pdf to ppt|pdf to pptx|pdf to slides");
shortcut("Word to PDF", "docx to pdf|doc to pdf");
shortcut(
  "Batch image converter",
  "heic to pdf|heif to pdf|tiff to pdf|tif to pdf",
  { "Convert to": "PDF" },
);
shortcut("PDF read aloud", "pdf to audio|pdf to wav|read pdf|listen to pdf");
shortcut("Text to speech", "text to audio|text to wav|read text aloud");
shortcut("Sign PDF", "esign pdf|sign a pdf|pdf signature");
shortcut("Mask PDF", "redact pdf|black out pdf");
shortcut("Resize PDF", "margin pdf|pdf margins|change pdf size");
shortcut(
  "Flatten PDF forms",
  "flatten pdf|flatten annotations|flatten pdf markup|flatten pdf annotations",
  { "Flatten mode": "Image-only pages" },
);
shortcut("Flatten PDF forms", "flatten form fields|flatten forms", {
  "Flatten mode": "Form fields only",
});
shortcut("Split PDF to ZIP", "split pdf|split pdf zip");
shortcut("Organize PDF", "odd even pdf|reorder pdf pages");
choices("Organize PDF", "Action", {
  Delete: "remove pdf pages|delete pdf pages|remove pages",
  Reverse: "reverse pdf",
  Duplicate: "duplicate pdf|duplicate pdf pages",
  Odd: "odd pages|odd pdf pages",
  Even: "even pages|even pdf pages",
});
choices("PDF stamps", "Preset", {
  "Page numbers": "number pdf|number pdf pages",
  "Bates numbers": "bates pdf|bates numbering",
  Date: "date pdf|pdf date",
  Custom: "pdf header footer|pdf header|pdf footer",
});
shortcut("Compress PDF", "compress pdf to size|reduce pdf size");
shortcut("QR scanner", "qr code scanner|read qr code|decode qr");
shortcut("Text hash", "hash generator|hash text");
shortcut("File inspector", "file checksum|checksum|sha256 file");
shortcut("Zip files", "zip creator|make zip|create zip");
shortcut("ZIP extractor", "unzip|extract zip");
shortcut("JSON formatter", "json to single line|minify json", {
  Action: "Minify",
});
shortcut("JSON strings", "json unescape");
choices("CSV studio", "Action", {
  "CSV to JSON": "csv to json",
  "JSON to CSV": "json to csv",
});
choices("Table tools", "Task", {
  Validate: "csv validator|validate csv",
  "Change delimiter": "csv delimiter converter",
  "Find duplicates": "csv duplicate rows",
  "Keep first": "remove duplicate rows",
  "Missing cells": "csv missing values|missing cells",
  Transpose: "csv transpose|transpose csv",
  "Select columns": "csv extract columns|extract columns",
});
choices("Excel export", "Format", {
  CSV: "excel to csv|xlsx to csv",
  "JSON rows": "excel to json|xlsx to json",
});
choices("Text encryption", "Action", {
  Decrypt: "aes decrypt|decrypt text",
  Encrypt: "aes encrypt|encrypt text",
});
choices("File encryption", "Action", {
  Decrypt: "decrypt file|open mke",
  Encrypt: "encrypt file",
});
shortcut("URL inspector", "url parser|url cleaner|clean url");
shortcut("Find & replace", "find and replace|search and replace|find replace");
shortcut("Percentage", "percentage calculator|percent calculator");
choices("Clean lines", "Action", {
  "Sort A–Z": "sort lines|alphabetize",
  "Remove duplicates": "remove duplicate lines",
  "Trim and remove blanks": "text cleaner",
});
shortcut("Picture frame", "background image", { Background: "Solid" });
shortcut("URL codec", "url encoder|encode url");
shortcut("Unix time", "timestamp converter|unix timestamp");
shortcut("Color picker", "color converter");
shortcut("Gradient builder", "css gradient");
shortcut("Audio inspector", "waveform viewer|audio spectrogram|inspect audio");
shortcut("Audio trimmer", "mp3 cutter|cut mp3|trim audio");
shortcut(
  "Voice cleanup",
  "noise reducer|remove background noise from audio|audio noise remover|voice enhancer",
);
shortcut("Pitch shifter", "audio pitch|change pitch");
shortcut("Stereo to mono", "stereo mono");
shortcut("Chime maker", "sound effects|sfx generator");
shortcut(
  "Music sequencer",
  "music sfx generator|music generator|beat maker|drum machine",
);
shortcut(
  "Ringtone maker",
  "ringtone maker|make ringtone|custom ringtone|audio to m4r",
);
shortcut(
  "Media converter",
  "media converter|convert media|change format|file converter",
);
shortcut("Video color", "video enhancer");
shortcut("Video editor", "cut video");
shortcut("Video frame", "video frames|extract frames");
shortcut("Video captions", "subtitle video|add subtitles");
shortcut("Subtitle editor", "caption editor|edit srt|edit vtt");
shortcut("Video inspector", "video metadata");
shortcut(
  "Compress video",
  "compress video to size|compress video for discord|compress video for whatsapp",
);
choices("Video aspect ratio", "Frame", {
  "1:1": "square video",
  "9:16": "vertical video|video to 9 16|video to 9:16",
});
shortcut("Video aspect ratio", "change video aspect ratio");
shortcut(
  "Extract video audio",
  "video to mp3|mp4 to mp3|mov to mp3|mkv to mp3|webm to mp3",
);
shortcut(
  "Audio converter",
  "mp3 converter|m4a to mp3|wav to mp3|flac to mp3|ogg to mp3",
);
shortcut("Audio converter", "mp3 to wav", { Output: "WAV" });
shortcut("GIF to video", "gif to mp4", { "Video format": "video/mp4" });
shortcut("Remux video", "mov to mp4|mkv to mp4|convert mkv");
shortcut("Remux video", "mp4 to mov", { "New container": "MOV" });
shortcut(
  "AVI and WMV to MP4",
  "avi to mp4|asf to mp4|wmv to mp4|convert wmv|convert avi|wmv|avi",
);
shortcut("Convert video", "webm to mp4", { Output: "MP4" });
shortcut("Convert video", "mp4 to webm", { Output: "WEBM" });

export function normalize(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
}
export function intent(value) {
  const phrase = normalize(value);
  if (presets.has(phrase)) return presets.get(phrase);
  const convert =
    /^(jpg|jpeg|webp|png|avif|svg|bmp|tiff?|gif|ico|hei[cf]) (?:to|as) (png|jpe?g|webp)$/.exec(
      phrase,
    );
  if (convert) {
    const format =
      convert[2] === "png" ? "PNG" : convert[2] === "webp" ? "WebP" : "JPEG";
    const batch = !/^(?:jpe?g|png|webp)$/.test(convert[1]);
    return {
      title: batch ? "Batch image converter" : "Image converter",
      values: { [batch ? "Convert to" : "Export as"]: format },
    };
  }
  const size =
    /^(.{1,64}?) (?:to |under |below )?(\d{1,6}(?:\.\d{1,3})?) *(kb|mb|kib|mib)$/.exec(
      phrase,
    );
  if (!size || +size[2] <= 0) return;
  const bytes = Math.floor(
    +size[2] * { kb: 1000, mb: 1e6, kib: 1024, mib: 1048576 }[size[3]],
  );
  const options = (title, field, amount) => ({
    title,
    values: { [field]: amount },
  });
  if (/\bvideo\b/.test(size[1]))
    return options("Compress video", "Target MB", bytes / 1e6);
  if (/\bpdf\b/.test(size[1])) {
    if (/\b(?:image|photo|jpe?g|png)s?\b/.test(size[1]))
      return options(
        "Document scanner",
        "Max PDF KB",
        Math.floor(bytes / 1000),
      );
    return options(
      "Compress PDF",
      "Maximum size (KiB)",
      Math.floor(bytes / 1024),
    );
  }
  if (/\bpng\b/.test(size[1]))
    return options(
      "PNG compressor",
      "Maximum KB (optional)",
      Math.floor(bytes / 1000),
    );
  if (/\b(?:image|photo|jpe?g|webp)s?\b/.test(size[1]))
    return options(
      "Image compressor",
      "Maximum KB (optional)",
      Math.floor(bytes / 1000),
    );
}

export function prefill(work, values) {
  for (const [label, value] of Object.entries(values)) {
    const el = work.querySelector(
      '[name="' + label.toLowerCase().replace(/[^a-z0-9]+/g, "-") + '"]',
    );
    if (!el || el.disabled) continue;
    if (el.tagName === "SELECT") {
      if (!Array.from(el.options).some((o) => o.value === value)) continue;
    } else if (
      el.type !== "number" ||
      !Number.isFinite(value) ||
      (el.min !== "" && value < +el.min) ||
      (el.max !== "" && value > +el.max)
    )
      continue;
    el.value = value;
    for (const name of ["input", "change"])
      el.dispatchEvent(new Event(name, { bubbles: true }));
  }
}
