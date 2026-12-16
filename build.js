import { verifyNarration } from "./scripts/build-narration.mjs";
import { phoneConfig, phonePage } from "./scripts/phone-build.mjs";
import { buildMedia } from "./scripts/build-legacyvideo.mjs";
import { buildContainers } from "./scripts/build-containers.mjs";
import { buildPDFSecure } from "./scripts/build-pdfsecure.mjs";
import { gzipSync } from "node:zlib";
import { build, transform } from "esbuild";
import {
  readFileSync as read,
  writeFileSync as write,
  readdirSync as ls,
} from "node:fs";
const phone = phoneConfig(process.env);
const out = await build({
  entryPoints: ["src/app.js"],
  define: { MUNCHKIT_PHONE: String(!!phone) },
  bundle: true,
  minify: true,
  write: false,
  metafile: true,
  // Keep input paths rooted at node_modules even when a test build shares
  // an install through a symlink. The notice collector below uses those paths.
  preserveSymlinks: true,
  legalComments: "inline",
  target: "es2022",
});
const packages = new Set(
  Object.keys(out.metafile.inputs)
    .map((f) => f.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
);
if (
  out.outputFiles.length !== 1 ||
  Object.values(out.metafile.outputs).some((file) => file.imports.length)
)
  throw Error("The offline bundle must not require additional scripts.");
let css = (
  await transform(
    [
      "style",
      ...(phone ? ["phone"] : []),
      "study/study",
      "study/capture",
      "study/print",
      "calc/calc",
      "calc/graph",
      "calc/data",
      "calc/apps",
      "calc/conics",
      "calc/experiments",
      "calc/sheet",
      "calc/periodic",
      "calc/geometry",
      "calc/science",
      "calc/sequence-view",
      "tag/editor",
      "pictures/style",
      "sound/style",
      "artwork/style",
      "reader/style",
      "pdfassets/style",
      "pdfedit/style",
      "documents/style",
      "scan/style",
      "bench/style",
    ]
      .map((f) => read("src/" + f + ".css", "utf8"))
      .join("\n"),
    {
      loader: "css",
      minify: true,
      target: ["chrome105", "safari16", "firefox121"],
    },
  )
).code;
for (const font of ["space-grotesk", "dm-sans"]) {
  const base = "node_modules/@fontsource-variable/" + font;
  packages.add(base);
  css +=
    "@font-face{font-family:" +
    font +
    ";font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64," +
    read(base + "/files/" + font + "-latin-wght-normal.woff2").toString(
      "base64",
    ) +
    ') format("woff2")}';
}
// Embed compressed auxiliary engines in inert tags. Unpack only on first use.
const packs = [];
function pack(name, source) {
  const b64 = gzipSync(source, { level: 9 }).toString("base64");
  packs.push(
    '<script id="pack-' +
      name +
      '" type="application/octet-stream">' +
      b64 +
      "</script>",
  );
}
packages.add("node_modules/pdfjs-dist");
pack("pdf", read("node_modules/pdfjs-dist/build/pdf.min.mjs"));
pack(
  "pdf-worker",
  (
    await transform(
      read("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "utf8"),
      {
        format: "iife",
        target: "es2022",
        minify: true,
        legalComments: "inline",
      },
    )
  ).code,
);
packages.add("node_modules/@breezystack/lamejs");
pack("mp3", read("node_modules/@breezystack/lamejs/dist/lamejs.js"));
for (const [id, pkg] of [
  ["qr", "jsqr"],
  ["gif", "gifenc"],
]) {
  packages.add("node_modules/" + pkg);
  const part = await build({
    stdin: {
      contents:
        id === "gif"
          ? 'import {GIFEncoder,quantize,applyPalette} from "gifenc"; export default {GIFEncoder,quantize,applyPalette};'
          : 'import jsQR from "jsqr"; export default jsQR;',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    minify: true,
    write: false,
    target: "es2022",
  });
  pack(id, part.outputFiles[0].contents);
}
const gifWorker = await build({
  entryPoints: ["src/bench/gif-worker.js"],
  bundle: true,
  minify: true,
  write: false,
  target: "es2022",
});
pack("frames", gifWorker.outputFiles[0].contents);
packages.add("node_modules/mediabunny");
await verifyNarration();
const media = await buildMedia();
pack("media", media.worker);
const containers = await buildContainers();
pack("containers", containers.worker);
const secure = await buildPDFSecure();
pack("pdfsecure", secure.worker);
pack("pdfsecure-wasm", secure.wasm);
let notices =
  "Linux v6.12 MIPS O32 reference data\narch/mips/kernel/syscalls/syscall_o32.tbl (GPL-2.0 WITH Linux-syscall-note)\nGeneric parameter facts from include/linux/syscalls.h (GPL-2.0-only)\nhttps://github.com/torvalds/linux/tree/v6.12\n\n";
notices += secure.notices;
notices += media.notices;
notices += containers.notices;
notices += read("src/remux/NOTICE.txt", "utf8") + "\n\n";
notices +=
  "MP3 encoding uses LAME (https://lame.sourceforge.io/) via the unmodified @breezystack/lamejs 1.2.7 distribution, LGPL-3.0. Sources and replacement instructions are in the MunchKit README.\n\n";
notices +=
  "The corresponding JavaScript source and build files are available at https://begonebot.github.io/MunchKit/lamejs-1.2.7-source.zip" +
  "\n\n";
for (const type of ["LGPL", "GPL"])
  notices += read("licenses/" + type + "-3.0.txt", "utf8") + "\n\n";
notices +=
  "omggif 1.0.10\n" +
  read("node_modules/omggif/omggif.js", "utf8")
    .split("\n")
    .slice(0, 21)
    .map((s) => s.slice(3))
    .join("\n") +
  "\n\n";
for (const pkg of [...packages].sort()) {
  const license = ls(pkg).find((f) =>
    /^(license|licence|copying)(\.|$)/i.test(f),
  );
  if (!license) console.warn("Check license", pkg);
  else
    notices +=
      pkg.slice(13) + "\n" + read(pkg + "/" + license, "utf8") + "\n\n";
}
notices =
  notices
    .replaceAll("\r\n", "\n")
    .replace(/[ \t]+$/gm, "")
    .trimEnd() + "\n";
write("docs/credits.txt", notices);
// Keep the two hosts' shared links independent.
const portfolio = process.argv.includes("--portfolio");
const site = portfolio
  ? "https://munchai.com/kit/"
  : "https://begonebot.github.io/MunchKit/";
const html = phonePage(read("src/page.html", "utf8"), phone)
  .replaceAll("__PUBLIC_SITE__", site)
  .replace("<!--PACKS-->", () => packs.join("\n"))
  .replace("/*CSS*/", () => css)
  .replace("<!--ART-->", () => read("src/box.svg", "utf8"))
  .replace("/*JS*/", () =>
    // Escape the significant space at the end of pdf-lib's xref rows
    // so patch/whitespace tools cannot alter the generated document.
    out.outputFiles[0].text
      .replaceAll("` \n`", "`\\x20\n`")
      .replace(/<\/script/gi, "<\\/script"),
  )
  .replace("<!--LICENSES-->", () => {
    const text = notices.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    // Cloudflare otherwise rewrites public addresses in upstream notices
    // and adds an external decoder that the offline policy blocks.
    return portfolio ? "<!--email_off-->" + text + "<!--/email_off-->" : text;
  });
write("docs/index.html", html);
console.log(html.length, "characters");
