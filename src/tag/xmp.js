const ns = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  dc: "http://purl.org/dc/elements/1.1/",
  photoshop: "http://ns.adobe.com/photoshop/1.0/",
  xmp: "http://ns.adobe.com/xap/1.0/",
  xmpRights: "http://ns.adobe.com/xap/1.0/rights/",
};
export const properties = {
  title: ["dc", "title", "Alt"],
  author: ["dc", "creator", "Seq"],
  role: ["photoshop", "AuthorsPosition"],
  description: ["dc", "description", "Alt"],
  writer: ["photoshop", "CaptionWriter"],
  keywords: ["dc", "subject", "Bag"],
  rating: ["xmp", "Rating"],
  marked: ["xmpRights", "Marked"],
  notice: ["dc", "rights", "Alt"],
  url: ["xmpRights", "WebStatement"],
  credit: ["photoshop", "Credit"],
  source: ["photoshop", "Source"],
  city: ["photoshop", "City"],
  region: ["photoshop", "State"],
  country: ["photoshop", "Country"],
};
const xmlNS = "http://www.w3.org/XML/1998/namespace";
const empty =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="' +
  ns.rdf +
  '"><rdf:Description rdf:about=""/></rdf:RDF></x:xmpmeta>';
function parse(xml) {
  if (xml.length > 2 ** 20 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml))
    throw Error("Unsupported XML declarations or size.");
  const doc = new DOMParser().parseFromString(xml || empty, "application/xml");
  const rdf = doc.getElementsByTagNameNS(ns.rdf, "RDF")[0];
  const root = doc.documentElement;
  if (
    !rdf ||
    (rdf !== root &&
      !(
        root.namespaceURI === "adobe:ns:meta/" &&
        root.localName === "xmpmeta" &&
        rdf.parentNode === root
      )) ||
    doc.getElementsByTagName("parsererror").length
  )
    throw Error("Cannot safely read the existing XMP.");
  const descriptions = Array.from(rdf.children).filter(
    (n) =>
      n.namespaceURI === ns.rdf &&
      n.localName === "Description" &&
      !n.getAttributeNS(ns.rdf, "about"),
  );
  if (!descriptions.length) throw Error("No main XMP description.");
  return { doc, descriptions };
}
function matches(descriptions, [group, key]) {
  const nodes = [];
  for (const d of descriptions) {
    const attr = d.getAttributeNodeNS(ns[group], key);
    if (attr) nodes.push(attr);
    for (const child of d.children)
      if (child.namespaceURI === ns[group] && child.localName === key)
        nodes.push(child);
  }
  return nodes;
}
function items(node) {
  return Array.from(node.getElementsByTagNameNS?.(ns.rdf, "li") || []);
}
const isDefault = (n) => n.getAttributeNS(xmlNS, "lang") === "x-default";
export function readXmp(xml) {
  const { descriptions } = parse(xml),
    values = {};
  for (const [name, def] of Object.entries(properties)) {
    const node = matches(descriptions, def)[0];
    if (!node) continue;
    const list = items(node);
    const value = list.length
      ? def[2] === "Alt"
        ? (list.find(isDefault) || list[0]).textContent
        : list.map((n) => n.textContent).join("; ")
      : (node.getAttributeNS?.(ns.rdf, "resource") ?? node.textContent);
    values[name] =
      name === "marked"
        ? { true: "True", false: "False" }[value.toLowerCase()] || ""
        : value;
  }
  return values;
}
export function writeXmp(xml, changes) {
  const { doc, descriptions } = parse(xml);
  function add(parent, prefix, tag, value) {
    const n = doc.createElementNS(ns[prefix], prefix + ":" + tag);
    if (value !== undefined) n.textContent = value;
    parent.appendChild(n);
    return n;
  }
  for (const [name, def] of Object.entries(properties)) {
    if (!Object.hasOwn(changes, name)) continue;
    const value = changes[name].trim();
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))
      throw Error("Remove control characters from " + name + ".");
    const [group, key, kind] = def;
    const translations = [];
    for (const node of matches(descriptions, def)) {
      if (kind === "Alt")
        translations.push(
          ...items(node).filter(
            (n) => !isDefault(n) && n.hasAttributeNS(xmlNS, "lang"),
          ),
        );
      if (node.ownerElement) node.ownerElement.removeAttributeNode(node);
      else node.remove();
    }
    if (!value && !translations.length) continue;
    const prop = add(descriptions[0], group, key);
    if (!kind) prop.textContent = value;
    else {
      const container = add(prop, "rdf", kind);
      if (kind === "Alt") {
        if (value)
          add(container, "rdf", "li", value).setAttributeNS(
            xmlNS,
            "xml:lang",
            "x-default",
          );
        for (const item of translations) container.appendChild(item);
      } else {
        const entries = value
          .split(/[;,]/)
          .map((t) => t.trim())
          .filter(Boolean);
        if (!entries.length) throw Error("Add a value or clear " + name + ".");
        for (const item of entries) add(container, "rdf", "li", item);
      }
    }
  }
  const result = new XMLSerializer().serializeToString(doc.documentElement);
  parse(result);
  return (
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n' +
    result +
    '\n<?xpacket end="w"?>'
  );
}
