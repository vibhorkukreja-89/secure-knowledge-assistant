import fs from "node:fs";
import path from "node:path";

export function parseFrontMatter(raw) {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) {
    return { meta: {}, body: text };
  }
  const end = text.indexOf("\n---", 3);
  if (end === -1) {
    return { meta: {}, body: text };
  }
  const meta = {};
  for (const line of text.slice(3, end).split("\n")) {
    const splitAt = line.indexOf(":");
    if (splitAt === -1) continue;
    const key = line.slice(0, splitAt).trim();
    const value = line.slice(splitAt + 1).trim();
    if (key) meta[key] = value;
  }
  return { meta, body: text.slice(end + 4).replace(/^\n/, "") };
}

export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function compareVersion(left, right) {
  const a = String(left).split(".").map((part) => parseInt(part, 10) || 0);
  const b = String(right).split(".").map((part) => parseInt(part, 10) || 0);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

export function isCurrent(status) {
  return String(status || "").toLowerCase().startsWith("current");
}

export function chunkBody(meta, body) {
  const lines = body.split("\n");
  const useSubsections = lines.some((line) => line.startsWith("### "));
  const chunks = [];
  let chapter = null;
  let current = null;
  let buffer = [];

  function flush() {
    if (!current) return;
    const text = buffer.join("\n").trim();
    if (!text) return;
    const number = (current.heading.match(/^(\d+(?:\.\d+)*)/) || [])[1] || null;
    chunks.push({
      docId: meta.doc_id,
      title: meta.title,
      team: meta.team,
      date: meta.date,
      version: meta.version,
      heading: current.heading,
      chapter,
      sectionId: slugify(current.heading),
      number,
      text,
    });
  }

  for (const line of lines) {
    const isH2 = line.startsWith("## ") && !line.startsWith("### ");
    const isH3 = line.startsWith("### ");
    if (useSubsections && isH2) {
      flush();
      current = null;
      buffer = [];
      chapter = line.slice(3).trim();
      continue;
    }
    if ((useSubsections && isH3) || (!useSubsections && isH2)) {
      flush();
      current = { heading: line.slice(useSubsections ? 4 : 3).trim() };
      buffer = [];
      continue;
    }
    if (line.startsWith("# ")) continue;
    if (current) buffer.push(line);
  }
  flush();
  return chunks;
}

export function loadDocuments(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort();
  return files.map((name) => {
    const raw = fs.readFileSync(path.join(dir, name), "utf8");
    const { meta, body } = parseFrontMatter(raw);
    return { meta, sections: chunkBody(meta, body) };
  });
}

export function selectCurrentDocuments(documents) {
  const chosen = new Map();
  for (const document of documents) {
    if (!isCurrent(document.meta.status)) continue;
    if (!document.meta.doc_id || !document.meta.team) continue;
    const previous = chosen.get(document.meta.doc_id);
    if (!previous || compareVersion(document.meta.version, previous.meta.version) > 0) {
      chosen.set(document.meta.doc_id, document);
    }
  }
  return [...chosen.values()];
}

export function passageText(section) {
  const location = [section.title, section.chapter, section.heading].filter(Boolean).join(" > ");
  return `${location}\n${section.text}`;
}

export function sectionMatches(section, key) {
  const wanted = String(key || "").trim();
  if (!wanted) return false;
  if (section.sectionId === slugify(wanted)) return true;
  if (section.number && section.number === wanted) return true;
  return section.heading.toLowerCase() === wanted.toLowerCase();
}
