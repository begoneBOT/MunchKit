import { compile } from "./math.js";
// Expand the cost of nested function references, not just the number of
// equations. A short chain of repeated calls can grow exponentially.
export function withYVars(text, session, base) {
  if (!/y(?:10|[1-9])\s*\(/i.test(text)) return base;
  const cache = new Map(),
    visiting = new Set(),
    functions = { ...base.functions };
  function link(source) {
    let total = 1;
    for (const match of source.matchAll(/y(10|[1-9])\s*\(/gi)) {
      const key = "y" + match[1],
        label = key.toUpperCase();
      if (visiting.has(key))
        throw Error("Circular reference through " + label + ".");
      if (!cache.has(key)) {
        const expression = session.graphs?.Func.entries[+match[1] - 1].a.trim();
        if (!expression) throw Error("Enter " + label + " in Y= first.");
        visiting.add(key);
        const cost = link(expression);
        visiting.delete(key);
        functions[key] = [
          1,
          compile(expression, {
            ...base,
            variable: "x",
            complex: false,
            functions,
          }),
        ];
        cache.set(key, cost);
      }
      total += cache.get(key);
      if (total > 64) throw Error("Simplify nested Y function calls.");
    }
    return total;
  }
  link(text);
  return { ...base, functions };
}
