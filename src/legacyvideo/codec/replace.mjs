// Relink a user-built decoder in a separate offline HTML copy.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
const [html, archive] = process.argv.slice(2);
if (!html || !archive)
  throw Error("Run node replace.mjs index.html custom.zip");
const before = readFileSync(html, "utf8");
const marker = readFileSync(
  new URL("./release.txt", import.meta.url),
  "utf8",
).trim();
if (
  !/^mklv1:[a-f0-9]{64}:\d+$/.test(marker) ||
  before.split(marker).length !== 2
)
  throw Error("This HTML does not contain the matching original decoder pin.");
const data = readFileSync(archive);
const next =
  "mklv1:" +
  createHash("sha256").update(data).digest("hex") +
  ":" +
  data.length;
const result = join(dirname(html), "index-custom.html");
writeFileSync(result, before.replace(marker, next), { flag: "wx" });
console.log(result);
