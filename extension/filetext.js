/*
 * PromptScrub file reader.
 *
 * Turns a file into plain text so the detection engine can check it:
 * - text-like files (TXT, CSV, JSON, .env, logs, code and more) are read as text;
 * - Word files (.docx) are unzipped in the browser and their text is pulled
 *   from the document XML (body, headers, footers, footnotes, comments).
 * PDFs are handled on the "Clean a file" page, which loads PDF.js.
 *
 * Nothing is uploaded: every step runs on this computer.
 */
(function (root) {
  "use strict";

  const TEXT_EXT = new Set(("txt text md markdown csv tsv json jsonl ndjson env log xml yaml yml sql ini conf cfg " +
    "toml properties html htm js mjs cjs ts tsx jsx py rb php java kt go rs c h cpp hpp cs swift sh bash zsh ps1 " +
    "bat r m scala pl lua dart vue svelte gradle tf hcl dockerfile gitignore srt vtt eml").split(" "));
  const MAX_BYTES = 25 * 1024 * 1024;

  function extOf(name) {
    const n = String(name || "").toLowerCase();
    if (n === ".env" || n.startsWith(".env.") || n.endsWith(".env")) return "env";
    if (n === "dockerfile") return "dockerfile";
    const i = n.lastIndexOf(".");
    return i >= 0 ? n.slice(i + 1) : "";
  }

  function kindOf(file) {
    const ext = extOf(file.name);
    if (ext === "docx") return "docx";
    if (ext === "pdf" || file.type === "application/pdf") return "pdf";
    if (TEXT_EXT.has(ext) || /^text\//.test(file.type || "") || /json|xml|yaml|csv|sql/.test(file.type || "")) return "text";
    return null;
  }

  // ----------------------------------------------------------- tiny unzip --
  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buf, wanted) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Not a valid .docx file");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (!wanted(name)) continue;
      const lnlen = dv.getUint16(local + 26, true), lxlen = dv.getUint16(local + 28, true);
      const start = local + 30 + lnlen + lxlen;
      const data = u8.subarray(start, start + csize);
      if (method === 0) out[name] = dec.decode(data);
      else if (method === 8) out[name] = dec.decode(await inflateRaw(data));
    }
    return out;
  }

  // ------------------------------------------------------------ docx text --
  function docxXmlToText(xml) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const lines = [];
    for (const para of doc.getElementsByTagNameNS(W, "p")) {
      let line = "";
      const walk = (node) => {
        for (const c of node.childNodes) {
          if (c.nodeType !== 1) continue;
          if (c.namespaceURI === W && c.localName === "t") line += c.textContent;
          else if (c.namespaceURI === W && c.localName === "tab") line += "\t";
          else if (c.namespaceURI === W && (c.localName === "br" || c.localName === "cr")) line += "\n";
          else if (!(c.namespaceURI === W && c.localName === "p")) walk(c);
        }
      };
      walk(para);
      lines.push(line);
    }
    return lines.join("\n");
  }

  async function docxText(buf) {
    const parts = await unzip(buf, (n) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/.test(n));
    const order = Object.keys(parts).sort((a, b) => (a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b)));
    if (!parts["word/document.xml"]) throw new Error("This .docx has no document text");
    return order.map((n) => docxXmlToText(parts[n])).filter((t) => t.trim()).join("\n\n");
  }

  // ---------------------------------------------------------------- public --
  // Returns { text, kind, outName, outType } or throws a readable Error.
  async function readFile(file, pdfReader) {
    const kind = kindOf(file);
    if (!kind) throw new Error("This file type can't be checked yet");
    if (file.size > MAX_BYTES) throw new Error("Files larger than 25 MB can't be checked");
    const base = file.name.replace(/\.[^.]+$/, "") || file.name;
    if (kind === "text") {
      return { text: await file.text(), kind, outName: file.name, outType: file.type || "text/plain" };
    }
    if (kind === "docx") {
      return { text: await docxText(await file.arrayBuffer()), kind, outName: base + ".txt", outType: "text/plain" };
    }
    if (!pdfReader) throw new Error("Open Clean a file in the PromptScrub menu to check PDFs");
    return { text: await pdfReader(await file.arrayBuffer()), kind, outName: base + ".txt", outType: "text/plain" };
  }

  // Text of a PDF, using a loaded PDF.js module (`lib`). Keeps line breaks.
  async function pdfTextWith(lib, buf) {
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = "", out = [], lastY = null;
      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) { out.push(line); line = ""; }
        line += item.str;
        if (item.hasEOL) { out.push(line); line = ""; }
        lastY = y;
      }
      if (line) out.push(line);
      pages.push(out.join("\n").replace(/\n{3,}/g, "\n\n"));
    }
    await doc.destroy();
    return pages.join("\n\n");
  }

  root.PromptScrubFiles = { readFile, kindOf, extOf, docxText, pdfTextWith, MAX_BYTES };
})(typeof globalThis !== "undefined" ? globalThis : this);
