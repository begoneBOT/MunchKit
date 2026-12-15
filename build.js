import { build, transform } from "esbuild";
import {
  readFileSync as read,
  writeFileSync as write,
  readdirSync as ls,
} from "node:fs";
const out = await build({
  entryPoints: ["src/app.js"],
  bundle: true,
  minify: true,
  write: false,
  metafile: true,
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
      "study/study",
      "study/capture",
      "study/print",
      "calc/calc",
      "tag/editor",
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
let notices = "Linux v6.12 MIPS O32 reference data\narch/mips/kernel/syscalls/syscall_o32.tbl (GPL-2.0 WITH Linux-syscall-note)\nGeneric parameter facts from include/linux/syscalls.h (GPL-2.0-only)\nhttps://github.com/torvalds/linux/tree/v6.12\n\n";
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
const html = read("src/page.html", "utf8")
  .replace("/*CSS*/", () => css)
  .replace("<!--ART-->", () => read("src/box.svg", "utf8"))
  .replace("/*JS*/", () =>
    out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"),
  )
  .replace("<!--LICENSES-->", () =>
    notices.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
  );
write("docs/index.html", html);
console.log(html.length, "characters");
