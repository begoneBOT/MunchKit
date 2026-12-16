// A clean audit covers every catalog entry exactly once per workflow suite,
// plus the separate home and layout passes. Keep each browser process isolated.
// npm run audit:desktop
// MK_BROWSERS=chromium,webkit,firefox npm run audit:desktop
import { spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  closeSync,
  openSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import catalog from "../tests/catalog.json" with { type: "json" };
import { checkControls } from "./audit-controls.mjs";

const browsers = (
  process.env.MK_BROWSERS ||
  process.env.AUDIT_ENGINE ||
  "chromium"
).split(",");
const suites = [
  "home",
  "documents",
  "images",
  "media",
  "study",
  "utilities",
  "calculator",
  "layout",
];
const dir = mkdtempSync(join(tmpdir(), "munchkit-audit-"));
const build = () =>
  createHash("sha256").update(readFileSync("docs/index.html")).digest("hex");
const sha256 = build();
const expected = ["Home", ...catalog].sort();
console.log("Desktop audit reports in", dir);
console.log("Testing HTML SHA-256", sha256);
for (const engine of browsers) {
  assert.ok(["chromium", "webkit", "firefox"].includes(engine));
  const rows = [];
  let measured;
  for (const suite of suites) {
    const base = join(dir, engine + "-" + suite);
    const log = base + ".log";
    const stdout = openSync(log, "wx");
    const env = { ...process.env, AUDIT_ENGINE: engine };
    for (const key of [
      "AUDIT_ONLY",
      "AUDIT_DOCUMENTS",
      "AUDIT_MEDIA_ONLY",
      "AUDIT_UTILITIES",
      "AUDIT_DOCS",
      "AUDIT_SIZES",
      "AUDIT_TRACE",
    ])
      delete env[key];
    if (suite !== "layout") env.AUDIT_TRACE = base + ".trace";
    console.log(engine, suite);
    try {
      const result = spawnSync(
        process.execPath,
        ["scripts/audit-" + suite + ".mjs"],
        {
          stdio: ["ignore", stdout, "inherit"],
          env,
        },
      );
      if (result.error) throw result.error;
      assert.equal(
        result.status,
        0,
        engine + " " + suite + " failed. See " + log,
      );
    } finally {
      closeSync(stdout);
    }
    const records = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(sha256, build(), "The page changed during the run.");
    if (suite === "layout") {
      const totals = records.pop();
      assert.equal(totals.visits, expected.length);
      assert.deepEqual(totals.errors, []);
      assert.deepEqual(totals.failed, []);
      assert.deepEqual(records.map((r) => r.tool).sort(), expected);
      for (const row of records) {
        assert.equal(row.sizes, totals.sizes.length);
        assert.deepEqual(row.issues, []);
      }
      measured = {
        ...totals,
        points: records.reduce((n, r) => n + r.points, 0),
      };
    } else {
      for (const row of records) {
        assert.ok(row.actions.length > 0, row.tool);
        assert.ok(Array.isArray(row.files), row.tool);
        rows.push({ ...row, suite });
      }
    }
  }
  assert.deepEqual(rows.map((r) => r.tool).sort(), expected);
  const tools = rows.filter((r) => r.tool !== "Home");
  const events = suites
    .filter((suite) => suite !== "layout")
    .flatMap((suite) =>
      readFileSync(join(dir, engine + "-" + suite + ".trace"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    );
  const controls = checkControls(events, catalog);
  const count = tools.reduce((n, r) => n + (r.downloads ?? r.files.length), 0);
  const summary = {
    engine,
    sha256,
    tools: tools.length,
    controls,
    downloads: count,
    layout: measured,
    results: rows,
  };
  writeFileSync(
    join(dir, engine + ".json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  console.log(
    engine,
    tools.length,
    "tools,",
    count,
    "workflow downloads including retries,",
    measured.visits * measured.sizes.length,
    "views,",
    measured.points,
    "hit tests",
  );
}
