import { zipSync, strToU8 } from "fflate";
import { readArchive } from "../bench/archive.js";
import { unutf8 } from "../bench/crypto.js";
import { paint, release } from "../reader/raster.js";
import { pageList } from "../reader/text.js";

const root = "http://schemas.openxmlformats.org/";
const pkg = root + "package/2006/relationships";
const rel = root + "officeDocument/2006/relationships";
const word = root + "wordprocessingml/2006/main";
const draw = root + "drawingml/2006/main";
const pres = root + "presentationml/2006/main";
const office = "application/vnd.openxmlformats-officedocument.";
const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function xmlText(s) {
  return s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// All part names, relationships and content types are chosen here. Only plain text
// or locally rendered pixels cross from the source into the new Office package.
function packageBuilder(main) {
  const files = {},
    types = [];
  function xml(path, source, type) {
    files[path] = strToU8(prefix + source);
    if (type)
      types.push(
        '<Override PartName="/' +
          path +
          '" ContentType="' +
          office +
          type +
          '+xml"/>',
      );
  }
  function links(path, entries) {
    const slash = path.lastIndexOf("/") + 1;
    xml(
      path.slice(0, slash) + "_rels/" + path.slice(slash) + ".rels",
      '<Relationships xmlns="' +
        pkg +
        '">' +
        entries
          .map(
            ([kind, target], i) =>
              '<Relationship Id="rId' +
              (i + 1) +
              '" Type="' +
              rel +
              "/" +
              kind +
              '" Target="' +
              target +
              '"/>',
          )
          .join("") +
        "</Relationships>",
    );
  }
  links("", [["officeDocument", main]]);
  return {
    xml,
    links,
    jpeg(path, data) {
      files[path] = [data, { level: 0 }];
    },
    save() {
      xml(
        "[Content_Types].xml",
        '<Types xmlns="' +
          root +
          'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>' +
          types.join("") +
          "</Types>",
      );
      return zipSync(files, { level: 3 });
    },
  };
}

export function docx(rows, pageBreaks = true) {
  if (!rows.some((r) => r.text.trim()))
    throw Error("No readable text found. Scans may need OCR.");
  const path = "word/document.xml",
    book = packageBuilder(path);
  let lines = 0;
  const body = rows
    .map(({ text }, i) => {
      const pieces = text.split(/\r?\n/);
      lines += pieces.length;
      if (lines > 40000)
        throw Error("Choose fewer pages. Limit of 40,000 lines.");
      return pieces
        .map(
          (part, j) =>
            "<w:p><w:pPr>" +
            (i && j === 0 && pageBreaks ? "<w:pageBreakBefore/>" : "") +
            '<w:spacing w:after="40"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">' +
            xmlText(part).replaceAll(
              "\t",
              '</w:t><w:tab/><w:t xml:space="preserve">',
            ) +
            "</w:t></w:r></w:p>",
        )
        .join("");
    })
    .join("");
  book.xml(
    path,
    '<w:document xmlns:w="' +
      word +
      '"><w:body>' +
      body +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="540" w:footer="540" w:gutter="0"/></w:sectPr></w:body></w:document>',
    "wordprocessingml.document.main",
  );
  return book.save();
}

export async function readDocx(bytes) {
  if (bytes.length > 16 * 1024 ** 2) throw Error("Choose a DOCX up to 16 MiB.");
  const zip = readArchive(bytes);
  if (
    !zip.entries.has("word/document.xml") ||
    !zip.entries.has("[Content_Types].xml") ||
    [...zip.entries.keys()].some((name) => /vbaProject\.bin$/i.test(name))
  )
    throw Error("Use a standard DOCX without macros.");
  const source = unutf8(await zip.extract("word/document.xml", 8 * 1024 ** 2));
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source))
    throw Error("Unsupported document XML.");
  const document = new DOMParser().parseFromString(source, "application/xml");
  const main = document.documentElement,
    ns = main.namespaceURI;
  if (
    main.localName !== "document" ||
    ![word, "http://purl.oclc.org/ooxml/wordprocessingml/main"].includes(ns) ||
    document.getElementsByTagNameNS("*", "parsererror").length
  )
    throw Error("Invalid DOCX document.");
  const body = main.getElementsByTagNameNS(ns, "body")[0];
  if (!body) throw Error("Missing document body.");
  let result = "";
  function visit(el, depth) {
    if (depth > 80) throw Error("Document structure is too complex.");
    if (el.namespaceURI !== ns) return;
    const tag = el.localName;
    if (
      [
        "del",
        "moveFrom",
        "drawing",
        "pict",
        "object",
        "txbxContent",
        "instrText",
        "altChunk",
      ].includes(tag)
    )
      return;
    if (tag === "r" && el.getElementsByTagNameNS(ns, "vanish").length) return;
    if (tag === "t") result += el.textContent;
    else if (tag === "br" || tag === "cr") result += "\n";
    else if (tag === "tab") result += "\t";
    else if (tag === "noBreakHyphen") result += "-";
    else if (!tag.endsWith("Pr")) {
      for (const child of el.children) visit(child, depth + 1);
      if (tag === "p") result += "\n";
    }
    if (result.length > 100001)
      throw Error("Use a document with up to 100,000 text characters.");
  }
  visit(body, 0);
  if (!result.trim()) throw Error("No supported paragraphs found.");
  return result.replace(/\n$/, "");
}

const namespaces =
  ' xmlns:p="' + pres + '" xmlns:a="' + draw + '" xmlns:r="' + rel + '"';
const mapping =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const inherit = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
const tree =
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const blank = tree + "</p:spTree>";
function theme() {
  const values = [
    "15151C",
    "FFFFFF",
    "3C4355",
    "F4F3F1",
    "EE702D",
    "3F67CB",
    "33948A",
    "916DB4",
    "F0AD3C",
    "B85054",
    "365DBA",
    "633F89",
  ];
  const colors = [
    "dk1",
    "lt1",
    "dk2",
    "lt2",
    "accent1",
    "accent2",
    "accent3",
    "accent4",
    "accent5",
    "accent6",
    "hlink",
    "folHlink",
  ]
    .map(
      (tag, i) =>
        "<a:" + tag + '><a:srgbClr val="' + values[i] + '"/></a:' + tag + ">",
    )
    .join("");
  const fonts =
    '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const strokes = [6350, 12700, 19050]
    .map(
      (w) => '<a:ln w="' + w + '">' + fill + '<a:prstDash val="solid"/></a:ln>',
    )
    .join("");
  return (
    '<a:theme xmlns:a="' +
    draw +
    '" name="MunchKit"><a:themeElements><a:clrScheme name="MunchKit">' +
    colors +
    '</a:clrScheme><a:fontScheme name="MunchKit"><a:majorFont>' +
    fonts +
    "</a:majorFont><a:minorFont>" +
    fonts +
    '</a:minorFont></a:fontScheme><a:fmtScheme name="MunchKit"><a:fillStyleLst>' +
    fill.repeat(3) +
    "</a:fillStyleLst><a:lnStyleLst>" +
    strokes +
    "</a:lnStyleLst><a:effectStyleLst>" +
    "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3) +
    "</a:effectStyleLst><a:bgFillStyleLst>" +
    fill.repeat(3) +
    "</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"
  );
}

function picture(n, x, y, w, h) {
  return (
    '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ' +
    n +
    '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
    '<p:spPr><a:xfrm><a:off x="' +
    x +
    '" y="' +
    y +
    '"/><a:ext cx="' +
    w +
    '" cy="' +
    h +
    '"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  );
}

export async function slides(doc, range, wide, job) {
  const list = pageList(doc, range, 40);
  const path = "ppt/presentation.xml",
    deck = packageBuilder(path);
  const layout = "ppt/slideLayouts/slideLayout1.xml",
    master = "ppt/slideMasters/slideMaster1.xml";
  deck.xml("ppt/theme/theme1.xml", theme(), "theme");
  deck.xml(
    master,
    "<p:sldMaster" +
      namespaces +
      '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg>' +
      blank +
      "</p:cSld>" +
      mapping +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>',
    "presentationml.slideMaster",
  );
  deck.links(master, [
    ["slideLayout", "../slideLayouts/slideLayout1.xml"],
    ["theme", "../theme/theme1.xml"],
  ]);
  deck.xml(
    layout,
    "<p:sldLayout" +
      namespaces +
      ' type="blank" preserve="1"><p:cSld name="Blank">' +
      blank +
      "</p:cSld>" +
      inherit +
      "</p:sldLayout>",
    "presentationml.slideLayout",
  );
  deck.links(layout, [["slideMaster", "../slideMasters/slideMaster1.xml"]]);
  const links = [["slideMaster", "slideMasters/slideMaster1.xml"]],
    ids = [];
  // PowerPoint dimensions use English Metric Units, 914400 per inch.
  let width = 12192000,
    height = 6858000,
    total = 0,
    pixels = 0;
  for (const [index, n] of list.entries()) {
    job.check();
    job.progress("Rendering slide " + (index + 1) + " of " + list.length + "…");
    const { canvas } = await paint(doc, n, 144, job, true);
    try {
      const sw = canvas.width,
        sh = canvas.height;
      pixels += sw * sh;
      if (pixels > 120e6)
        throw Error("Choose fewer pages. Limit of 120 megapixels per deck.");
      if (!index && !wide) {
        const scale = 9144000 / Math.max(sw, sh);
        width = Math.max(914400, Math.round(sw * scale));
        height = Math.max(914400, Math.round(sh * scale));
      }
      const jpeg = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.91),
      );
      job.check();
      if (jpeg?.type !== "image/jpeg")
        throw Error("This browser could not create a JPEG.");
      total += jpeg.size;
      if (total > 48 * 1024 ** 2)
        throw Error("Choose fewer pages. Slide images exceed 48 MiB.");
      const i = index + 1,
        media = "image" + i + ".jpg",
        slide = "slides/slide" + i + ".xml";
      deck.jpeg("ppt/media/" + media, new Uint8Array(await jpeg.arrayBuffer()));
      job.check();
      const fit = Math.min(width / sw, height / sh),
        w = Math.max(1, Math.round(sw * fit)),
        h = Math.max(1, Math.round(sh * fit));
      deck.xml(
        "ppt/" + slide,
        "<p:sld" +
          namespaces +
          "><p:cSld>" +
          tree +
          picture(
            n,
            Math.round((width - w) / 2),
            Math.round((height - h) / 2),
            w,
            h,
          ) +
          "</p:spTree></p:cSld>" +
          inherit +
          "</p:sld>",
        "presentationml.slide",
      );
      deck.links("ppt/" + slide, [
        ["slideLayout", "../slideLayouts/slideLayout1.xml"],
        ["image", "../media/" + media],
      ]);
      links.push(["slide", slide]);
      ids.push('<p:sldId id="' + (255 + i) + '" r:id="rId' + (i + 1) + '"/>');
    } finally {
      release(canvas);
    }
  }
  deck.xml(
    path,
    "<p:presentation" +
      namespaces +
      '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
      ids.join("") +
      '</p:sldIdLst><p:sldSz cx="' +
      width +
      '" cy="' +
      height +
      '" type="custom"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
    "presentationml.presentation.main",
  );
  deck.links(path, links);
  return deck.save();
}
