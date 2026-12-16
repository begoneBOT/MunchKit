import assert from "node:assert/strict";

// Check every visible action in the observed states. A programmatic download
// is evidence of an export, not of a person being able to press the button.
export function checkControls(events, catalog) {
  const offered = new Map();
  const clicks = new Set();
  const byTool = new Map();
  for (const { tool, kind, name, control } of events) {
    if (kind === "overflow") assert.fail(tool + " overflowed: " + name);
    if (kind !== "offered" && kind !== "click") continue;
    const key = JSON.stringify([tool, control ?? null, control ? null : name]);
    if (kind === "click") clicks.add(key);
    else if (!offered.has(key)) {
      offered.set(key, tool + " · " + (control || name));
      byTool.set(tool, (byTool.get(tool) || 0) + 1);
    }
  }
  const missed = [...offered]
    .filter(([key]) => !clicks.has(key))
    .map(([, label]) => label);
  assert.deepEqual(missed, [], "Visible actions without a trusted click");
  for (const tool of catalog)
    assert.ok(byTool.has(tool), "No control observations for " + tool);
  return Object.fromEntries(byTool);
}
