import { diffLines, diffWordsWithSpace } from "diff";
import { formatJSON } from "../core.js";
import { utf8, unutf8, hex, fromHex, from64 } from "./crypto.js";

// Keep balanced delimiters in paths and IPv6 addresses, but drop any layers
// of enclosing prose or Markdown. Only scan for balance when needed.
function trimLink(url) {
  let end = url.length;
  while (end && /[.,!?:;]/.test(url[end - 1])) end--;
  if (!/[)\]}]/.test(url[end - 1])) return url.slice(0, end);
  const excess = { ")": 0, "]": 0, "}": 0 };
  const matching = { "(": ")", "[": "]", "{": "}" };
  for (const c of url) {
    if (c in excess) excess[c]++;
    else if (c in matching) excess[matching[c]]--;
  }
  while (end && excess[url[end - 1]] > 0) {
    excess[url[--end]]--;
    while (end && /[.,!?:;]/.test(url[end - 1])) end--;
  }
  return url.slice(0, end);
}

export function links(text, mode) {
  const found = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`]+/giu)) {
    const url = trimLink(m[0]);
    try {
      const parsed = new URL(url);
      found.push(mode === "Hosts" ? parsed.hostname : url);
    } catch {}
  }
  return (mode === "Every occurrence" ? found : [...new Set(found)]).join("\n");
}

export function integerBase(text, from, to) {
  const value = text.trim().toLowerCase();
  if (!/^[+-]?[0-9a-z]+$/.test(value) || value.length > 4096)
    throw Error("Enter up to 4,096 digits without a prefix.");
  let result = 0n;
  for (const c of value.replace(/^[+-]/, "")) {
    const digit = parseInt(c, 36);
    if (digit >= from) throw Error("Invalid digit for base " + from + ".");
    result = result * BigInt(from) + BigInt(digit);
  }
  return (value.startsWith("-") ? -result : result).toString(to);
}
export function parseURL(text, mode) {
  const rows = text.trim().split(/\r?\n/);
  if (rows.length > 2000) throw Error("Use up to 2,000 URLs at once.");
  return rows
    .filter((t) => t.trim())
    .map((line) => {
      let u;
      try {
        u = new URL(line.trim());
      } catch {
        throw Error("Enter a full URL including https://.");
      }
      if (!["https:", "http:"].includes(u.protocol))
        throw Error("Use HTTP or HTTPS links.");
      if (mode === "Inspect")
        return JSON.stringify(
          {
            protocol: u.protocol,
            hostname: u.hostname,
            port: u.port,
            path: u.pathname,
            parameters: [...u.searchParams],
            fragment: u.hash,
          },
          null,
          2,
        );
      if (mode === "Drop query and fragment") {
        u.search = "";
        u.hash = "";
      } else {
        // Keep surviving parameters byte-for-byte, including duplicate keys.
        const pairs = u.search
          .slice(1)
          .split("&")
          .filter((pair) => {
            const name = Array.from(new URLSearchParams(pair).keys())[0] || "";
            return !/^(utm_.*|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|igshid|twclid|yclid|_ga)$/i.test(
              name,
            );
          });
        u.search = pairs.join("&");
      }
      return u.href;
    })
    .join("\n");
}

export function decodeToken(token) {
  const parts = token.trim().split(".");
  if (
    parts.length !== 3 ||
    token.length > 200000 ||
    parts.slice(0, 2).some((p) => !/^[\w-]+$/.test(p))
  )
    throw Error("Enter a three-part, compact JWT.");
  const decode = (part) =>
    formatJSON(
      unutf8(from64(part.replaceAll("-", "+").replaceAll("_", "/"))),
      "Pretty print",
    );
  try {
    return (
      "Header\n" +
      decode(parts[0]) +
      "\n\nPayload\n" +
      decode(parts[1]) +
      "\n\nSignature unverified."
    );
  } catch {
    throw Error("Could not decode the JWT header and payload.");
  }
}
export function characters(s) {
  if (s.length > 12000)
    throw Error("Inspect at most 12,000 UTF-16 code units at once.");
  return Array.from(s, (c) =>
    [
      JSON.stringify(c),
      "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"),
      "UTF-8 " + hex(utf8(c)),
    ].join("   "),
  ).join("\n");
}
export function differences(left, right, mode) {
  if (left.length + right.length > 300000)
    throw Error("Compare up to 300,000 characters in total.");
  const changes = (mode === "Words" ? diffWordsWithSpace : diffLines)(
    left,
    right,
    { timeout: 350, maxEditLength: 3000 },
  );
  if (!changes)
    throw Error("These drafts differ too much. Compare shorter sections.");
  return changes;
}
export function formatDifferences(diff, mode) {
  return diff
    .map((part) => {
      const prefix = part.added ? "+ " : part.removed ? "− " : "  ";
      if (mode === "Words") return prefix + part.value;
      // A line diff groups consecutive changes into one chunk. Mark every
      // physical line and don't add extra blank lines between the chunks.
      const body = part.value
        .replace(/\n$/, "")
        .replaceAll("\n", "\n" + prefix);
      const missingNewline =
        (part.added || part.removed) && !part.value.endsWith("\n");
      return (
        prefix + body + (missingNewline ? "\n\\ No newline at end of file" : "")
      );
    })
    .join("\n");
}
function regexWorker() {
  self.onmessage = ({ data: [pattern, flags, text] }) => {
    try {
      const re = new RegExp(pattern, flags);
      const found = [];
      if (re.global) {
        for (const m of text.matchAll(re)) {
          found.push([m.index, m[0].slice(0, 500)]);
          if (found.length === 1000) break;
        }
      } else {
        const m = re.exec(text);
        if (m) found.push([m.index, m[0].slice(0, 500)]);
      }
      self.postMessage({ found });
    } catch (e) {
      self.postMessage({ error: e.message });
    }
  };
}
export function registerWriting(kit) {
  const {
    tool,
    field,
    node,
    button,
    line,
    output,
    live,
    number,
    transform,
    status,
    active,
    onClose,
  } = kit;
  tool(
    "Link extractor",
    "Text",
    "link",
    "Collect web links or unique hosts from notes.",
    transform(links, ["Unique URLs", "Every occurrence", "Hosts"], "links.txt"),
    "urls websites domains",
  );
  tool(
    "Text diff",
    "Text",
    "file-diff",
    "Compare two drafts by line or word.",
    () => {
      const mode = field("Compare", ["Lines", "Words"]),
        row = line();
      const a = field("Original", "area", "", row),
        b = field("Revision", "area", "", row);
      const view = node("pre", "", "mk-diff");
      view.hidden = true;
      const out = output("changes.txt");
      live([a, b, mode], () => {
        out.value = "";
        view.hidden = true;
        view.replaceChildren();
        if (!a.value && !b.value) return;
        const diff = differences(a.value, b.value, mode.value);
        out.value = formatDifferences(diff, mode.value);
        for (const d of diff)
          node(
            d.added ? "ins" : d.removed ? "del" : "span",
            d.value,
            undefined,
            view,
          );
        view.hidden = false;
        status(
          a.value === b.value
            ? "Identical drafts."
            : "Strikethrough shows removals. Underlining shows additions.",
        );
      });
    },
    "compare changes revisions",
  );
  tool(
    "Lorem ipsum",
    "Text",
    "type",
    "Generate placeholder paragraphs for layouts.",
    () => {
      const total = field("Paragraphs", "number", 3),
        size = field("Words per paragraph", "number", 45);
      const vocab =
        "Lorem ipsum dolor sit amet consectetur adipiscing elit integer suscipit ut nibh nec dapibus vivamus a blandit neque mauris velit nisl ac urna vestibulum feugiat libero vitae sem gravida hendrerit consequat quis ligula porttitor mattis vel turpis erat tempus tellus in mollis semper tempor magna ex risus congue cursus ante nibh ullamcorper".split(
          " ",
        );
      const box = output("placeholder.txt");
      live([total, size], () => {
        box.value = "";
        const n = number(total, 1, 100, true),
          w = number(size, 1, 500, true);
        box.value = Array.from({ length: n }, (_, i) =>
          Array.from({ length: w }, (_, j) => {
            const v = vocab[(j + i * 7) % vocab.length].toLowerCase();
            return (
              (j % 12 === 0 ? v[0].toUpperCase() + v.slice(1) : v) +
              (j % 12 === 11 || j === w - 1 ? "." : "")
            );
          }).join(" "),
        ).join("\n\n");
      });
    },
    "filler placeholder text",
  );
  tool(
    "JSON strings",
    "Developer",
    "braces",
    "Escape text or unescape a quoted JSON string.",
    transform(
      (s, m) => {
        if (m === "Escape") return JSON.stringify(s);
        const v = JSON.parse(s.trim().startsWith('"') ? s : '"' + s + '"');
        if (typeof v !== "string") throw Error("Use a JSON string.");
        return v;
      },
      ["Escape", "Unescape"],
      "string.txt",
    ),
    "json unescape backslashes",
  );
  tool(
    "Hex text",
    "Developer",
    "binary",
    "Convert UTF-8 to hexadecimal and back.",
    transform(
      (s, m) => {
        if (s.length > 2000000)
          throw Error("Use up to two million characters.");
        return m === "Encode" ? hex(utf8(s)) : unutf8(fromHex(s));
      },
      ["Encode", "Decode"],
      "hex.txt",
    ),
    "hexadecimal bytes",
  );
  tool(
    "Number base converter",
    "Developer",
    "binary",
    "Convert exact integers between bases 2 to 36.",
    () => {
      const value = field("Integer", "text", "255"),
        r = line(),
        f = field("From base", "number", 10, r),
        t = field("To base", "number", 16, r);
      const out = output("number.txt");
      live([value, f, t], () => {
        out.value = "";
        if (value.value)
          out.value = integerBase(
            value.value,
            number(f, 2, 36, true),
            number(t, 2, 36, true),
          );
      });
    },
    "binary octal decimal hexadecimal",
  );
  tool(
    "Unicode inspector",
    "Developer",
    "case-sensitive",
    "See code points and UTF-8 bytes for each character.",
    transform(characters, null, "unicode.txt"),
  );
  tool(
    "URL inspector",
    "Developer",
    "link",
    "Parse URLs or remove common tracking parameters.",
    () => {
      node(
        "p",
        "One URL per line. Removing parameters can invalidate signed links.",
      );
      transform(
        parseURL,
        ["Inspect", "Remove trackers", "Drop query and fragment"],
        "urls.txt",
      )();
    },
    "url parser url cleaner utm",
  );
  tool(
    "JWT decoder",
    "Developer",
    "braces",
    "Read a token’s header and payload locally.",
    () => {
      node(
        "p",
        "Displays unverified claims. A decoded token cannot establish identity or validity.",
      );
      transform(decodeToken, null, "claims.txt")();
    },
    "json web token",
  );
  tool(
    "Regex tester",
    "Developer",
    "regex",
    "Find pattern matches with a time limit.",
    () => {
      const pattern = field("Pattern without delimiters", "text", "\\b\\d+\\b");
      const flags = field("Flags", "text", "g");
      const input = field("Sample text", "area", "Room 104, floor 2");
      let worker, timer, url;
      const current = active();
      const stop = () => {
        clearTimeout(timer);
        worker?.terminate();
        worker = null;
        if (url) URL.revokeObjectURL(url);
        url = null;
      };
      onClose(stop);
      button("Find matches", () => {
        stop();
        out.value = "";
        if (input.value.length > 300000 || pattern.value.length > 4000)
          throw Error("Shorten the text or the pattern.");
        if (!pattern.value) throw Error("Enter a pattern first.");
        url = URL.createObjectURL(
          new Blob(["(" + regexWorker.toString() + ")()"], {
            type: "text/javascript",
          }),
        );
        const w = (worker = new Worker(url));
        const finish = (message, error = false) => {
          if (current() && worker === w) {
            status(message, error);
            stop();
          }
        };
        w.onerror = () => finish("Worker unavailable in this browser.", true);
        w.onmessage = ({ data }) => {
          if (worker !== w || !current()) return;
          if (data.error) return finish(data.error, true);
          out.value = data.found
            .map(([n, s]) => n + "  " + JSON.stringify(s))
            .join("\n");
          finish(
            data.found.length +
              (data.found.length === 1 ? " match" : " matches") +
              " shown. Offsets start at zero. Up to 1,000 results, 500 characters each.",
          );
        };
        timer = setTimeout(
          () => finish("Stopped a slow pattern. Try a smaller sample.", true),
          1000,
        );
        w.postMessage([pattern.value, flags.value, input.value]);
      });
      const out = output("matches.txt");
      for (const f of [input, pattern, flags])
        f.oninput = () => {
          stop();
          out.value = "";
          status();
        };
    },
    "regular expression javascript",
  );
}
