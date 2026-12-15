import rows from "./o32.json";
import { el } from "./study/dom.js";
const hex = (n) => "0x" + n.toString(16);
const inactive = (row) => row[2] === "sys_ni_syscall";
const link = (n) =>
  "https://github.com/torvalds/linux/blob/v6.12/arch/mips/kernel/syscalls/syscall_o32.tbl#L" +
  n;
export function lookup(query, scope = 0) {
  const key = query
    .trim()
    .toLowerCase()
    .replace(/^__nr_/, "");
  const numeric = /^(?:\d+|0x[0-9a-f]+)$/.test(key);
  return rows.filter(
    (row) =>
      (!scope || inactive(row) === (scope === 2)) &&
      (numeric
        ? row[0] === Number(key)
        : row[1].includes(key) || row[2].includes(key)),
  );
}
export function syscalls({ node, field, button, download }) {
  const root = node("section", "", "abi");
  el(root, "h3", "Linux 6.12 · MIPS O32");
  el(
    root,
    "p",
    "Base 4000 · Generic kernel argument hints, register layouts vary. Select a name to see its entry point.",
  );
  const controls = el(root, "div", "", "line");
  const search = field("Name, decimal or hex", "text", "", controls);
  search.placeholder = "read, 4003 or 0xfa3";
  const filter = field(
    "Show",
    ["All entries", "Mapped handlers", "Not implemented"],
    undefined,
    controls,
  );
  const nav = el(root, "div", "", "line");
  const count = el(nav, "span");
  count.setAttribute("role", "status");
  const prev = el(nav, "button", "Previous", "secondary");
  prev.onclick = () => move(-1);
  const next = el(nav, "button", "Next", "secondary");
  next.onclick = () => move(1);
  const wrap = el(root, "div", "", "abi-scroll");
  wrap.tabIndex = 0;
  const table = el(wrap, "table");
  table.setAttribute("aria-label", "Linux MIPS O32 system calls");
  const header = el(el(table, "thead"), "tr");
  for (const s of ["Number", "Hex", "Name", "Arguments"])
    el(header, "th", s).scope = "col";
  const body = el(table, "tbody");
  const none = el(
    root,
    "p",
    "No matching entry. Try another number or clear the filter.",
  );
  const footer = el(root, "div", "", "line");
  button(
    "Reset",
    () => {
      search.value = "";
      filter.selectedIndex = 0;
      refresh();
      search.focus();
    },
    footer,
    "secondary",
  );
  const hints = (row) =>
    inactive(row)
      ? "Not implemented"
      : row[3] === "void"
        ? "No arguments"
        : row[3] || "Prototype unavailable";
  const save = button(
    "Export matches (TSV)",
    () =>
      download(
        "mips-o32.tsv",
        new Blob(
          [
            [
              "Number\tHex\tName\tEntry point\tArguments\tSource",
              ...hits.map((r) =>
                [r[0], hex(r[0]), r[1], r[2], hints(r), link(r[4])].join("\t"),
              ),
            ].join("\n"),
          ],
          { type: "text/tab-separated-values" },
        ),
      ),
    footer,
  );
  let hits,
    start = 0;
  const page = 40;
  function render() {
    body.replaceChildren();
    const end = Math.min(start + page, hits.length);
    count.textContent = hits.length
      ? start + 1 + "–" + end + " of " + hits.length
      : "0 matches";
    prev.disabled = start === 0;
    next.disabled = end >= hits.length;
    none.hidden = !!hits.length;
    save.disabled = wrap.hidden = !hits.length;
    for (const r of hits.slice(start, end)) {
      const tr = el(body, "tr");
      el(tr, "td", String(r[0]));
      el(tr, "td", hex(r[0]));
      const details = el(el(tr, "td"), "details");
      el(details, "summary", r[1]);
      el(details, "code", r[2]);
      const a = el(details, "a", "Kernel source ↗");
      a.href = link(r[4]);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      el(tr, "td", hints(r));
    }
    wrap.scrollTop = 0;
  }
  function move(dir) {
    start += dir * page;
    render();
  }
  function refresh() {
    hits = lookup(search.value, filter.selectedIndex);
    start = 0;
    render();
  }
  search.oninput = filter.onchange = refresh;
  refresh();
}
