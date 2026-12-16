// Package only public, built assets and supporting documents. Local study
// sessions, optional phone settings and development files stay out of the ZIP.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync as read, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { zipSync, unzipSync } from "fflate";

const output = process.argv[2];
assert.ok(output?.endsWith(".zip"), "Provide a new output path ending in .zip");
const app = read("docs/index.html");
assert.ok(
  app.includes("connect-src 'none'") && !app.includes('name="munchkit-phone"'),
  "Rebuild the guest edition before packaging an offline copy",
);
const entries = new Map();
const documents = [
  "README.md",
  "research/student-access.md",
  "research/vision-quality.md",
  "src/study/README.md",
];
entries.set("MunchKit.html", app);
for (const asset of [
  "credits.txt",
  "munchkit.png",
  "MunchKit-Narration.pack",
  "MunchKit-OCR.pack",
  "MunchKit-Vision.pack",
  "MunchKit-Voice.pack",
  "munchkit-legacy-video-v1.zip",
  "munchkit-legacy-video-v1-source.zip",
  "lamejs-1.2.7-source.zip",
])
  entries.set(asset, read("docs/" + asset));
for (const item of [
  "LICENSE",
  "licenses/GPL-3.0.txt",
  "licenses/LGPL-3.0.txt",
  "licenses/whisper-cpp.txt",
  "licenses/whisper-node.txt",
  "licenses/whisper.txt",
  "src/remux/NOTICE.txt",
  "tests/catalog.json",
])
  entries.set(item, read(item));
for (const name of documents) {
  const dir = posix.dirname(name);
  const text = read(name, "utf8").replace(
    /\]\((?!https?:|#)([^)]+)\)/g,
    (_, href) => {
      const target = posix
        .normalize(posix.join(dir, href))
        .replace(/^docs\//, "");
      if (/^scripts\/build-[\w-]+\.mjs$/.test(target))
        return (
          "](https://github.com/begoneBOT/MunchKit/blob/main/" + target + ")"
        );
      assert.ok(
        entries.has(target) || documents.includes(target),
        "Missing file for " + href,
      );
      return "](" + posix.relative(dir, target) + ")";
    },
  );
  entries.set(name, Buffer.from(text));
}
entries.set("START HERE.txt", read("scripts/offline-guide.txt"));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
entries.set(
  "SHA256SUMS.txt",
  Buffer.from(
    [...entries]
      .map(([name, bytes]) => digest(bytes) + "  " + name + "\n")
      .join(""),
  ),
);
const files = {};
for (const [name, bytes] of entries) {
  assert.ok(bytes.length > 0, "Empty file " + name);
  files["MunchKit/" + name] = [
    bytes,
    { level: /\.(zip|pack|png)$/.test(name) ? 0 : 6 },
  ];
}
const archive = zipSync(files, { mtime: new Date(2000, 0, 1) });
const check = unzipSync(archive);
for (const [name, bytes] of entries)
  assert.ok(bytes.equals(check["MunchKit/" + name]), name);
writeFileSync(output, archive, { flag: "wx" });
console.log(output, entries.size, "files verified", digest(archive));
