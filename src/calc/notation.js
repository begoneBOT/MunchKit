// Optional typesetting only. The unmodified source stays editable and is the
// only input to the evaluator. Unsupported forms keep their plain-text view.
const ns = "http://www.w3.org/1998/Math/MathML";
function tag(type, ...children) {
  const node = document.createElementNS(ns, type);
  node.append(...children);
  return node;
}
const op = (text) => tag("mo", text);
const row = (...children) => tag("mrow", ...children);
const parens = (node) => row(op("("), node, op(")"));
const simple = (kind, parts) => {
  const [f, x, a, b] = parts;
  switch (kind.toLowerCase()) {
    case "sqrt":
    case "√":
      return parts.length === 1 && tag("msqrt", f);
    case "cbrt":
      return parts.length === 1 && tag("mroot", f, tag("mn", "3"));
    case "root":
      return parts.length === 2 && tag("mroot", x, f);
    case "abs":
      return parts.length === 1 && row(op("|"), f, op("|"));
    case "logbase":
      return (
        parts.length === 2 && row(tag("msub", tag("mi", "log"), x), parens(f))
      );
    case "nderiv":
      return (
        parts.length === 3 &&
        row(
          tag("mfrac", tag("mi", "d"), row(tag("mi", "d"), x)),
          parens(f),
          tag("msub", op("|"), row(x.cloneNode(true), op("="), a)),
        )
      );
    case "fnint":
      return (
        parts.length === 4 &&
        row(tag("msubsup", op("∫"), a, b), parens(f), tag("mi", "d"), x)
      );
    case "sum":
    case "prod":
      return (
        parts.length === 4 &&
        row(
          tag(
            "munderover",
            op(kind.toLowerCase() === "sum" ? "∑" : "∏"),
            row(x, op("="), a),
            b,
          ),
          parens(f),
        )
      );
  }
  return null;
};
export function notation(source) {
  if (
    !source ||
    source.length > 120 ||
    !/[\/÷^²³√⁻]|(?:abs|logbase|root|nderiv|fnint|sum|prod|sqrt|cbrt)\s*\(/i.test(
      source,
    )
  )
    return null;
  // A deliberately small subset. If any token or delimiter is not supported,
  // omit the entire preview rather than representing a different expression.
  const tokens =
    source.match(
      /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?|y(?:10|[1-9])(?=\s*\()|⁻¹|[a-z]+|\S/gi,
    ) || [];
  if (tokens.length > 70) return null;
  let i = 0,
    depth = 0,
    special = false;
  const eat = (t) => tokens[i] === t && ++i;
  function expr() {
    if (++depth > 10) throw Error();
    let e = product();
    while (["+", "-", "−"].includes(tokens[i])) {
      const t = tokens[i++];
      e = row(e, op(t === "+" ? "+" : "−"), product());
    }
    depth--;
    return e;
  }
  function product() {
    let e = power();
    while (i < tokens.length) {
      const t = tokens[i],
        division = t === "/" || t === "÷",
        times = t === "×" || t === "*" || t === "·";
      if (!division && !times && !/^[a-zπθℯⅈ√(]/i.test(t)) break;
      if (division || times) i++;
      const right = power();
      if (division) {
        e = tag("mfrac", e, right);
        special = true;
      } else e = row(e, op(times ? "×" : "⁢"), right);
    }
    return e;
  }
  function power() {
    if (eat("-") || eat("−")) return row(op("−"), power());
    if (eat("+")) return row(op("+"), power());
    let e = atom();
    while (["²", "³", "⁻¹", "!", "%", "°"].includes(tokens[i])) {
      const post = tokens[i++],
        value = { "²": "2", "³": "3", "⁻¹": "−1" }[post];
      if (value) {
        e = tag("msup", e, tag("mn", value));
        special = true;
      } else e = row(e, op(post));
    }
    if (eat("^")) {
      e = tag("msup", e, power());
      special = true;
    }
    return e;
  }
  function atom() {
    const t = tokens[i++];
    if (!t) throw Error();
    if (t === "(") {
      const e = expr();
      if (!eat(")")) throw Error();
      return parens(e);
    }
    if (/^[.\d]/.test(t)) return tag("mn", t);
    if (!/^[a-zπθℯⅈ√]/i.test(t)) throw Error();
    const name = t.toLowerCase() === "pi" ? "π" : t;
    const symbol = /^y\d+$/i.test(name)
      ? tag("msub", tag("mi", "Y"), tag("mn", name.slice(1)))
      : tag("mi", name);
    if (!eat("(")) return symbol;
    const parts = [expr()];
    while (eat(",")) parts.push(expr());
    if (!eat(")")) throw Error();
    const custom = simple(t, parts);
    if (custom) {
      special = true;
      return custom;
    }
    return row(
      symbol,
      parens(row(...parts.flatMap((p, j) => (j ? [op(","), p] : [p])))),
    );
  }
  try {
    const e = expr();
    if (i !== tokens.length || !special) return null;
    const math = tag("math", tag("mstyle", e));
    math.firstChild.setAttribute("displaystyle", "true");
    math.setAttribute("aria-label", source);
    return math;
  } catch {
    return null;
  }
}
// The keypad may leave trailing function parentheses implicit on Enter.
export function closeGroups(source) {
  let depth = 0;
  for (const ch of source) {
    if (ch === "(") depth++;
    if (ch === ")" && --depth < 0) return source;
  }
  if (
    !depth ||
    depth > 16 ||
    source.length + depth > 256 ||
    source.includes("→") ||
    source.includes("->")
  )
    return source;
  return source + ")".repeat(depth);
}
