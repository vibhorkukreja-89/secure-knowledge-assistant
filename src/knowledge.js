import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canRead, NOT_FOUND } from "./auth.js";
import {
  loadDocuments,
  passageText,
  sectionMatches,
  selectCurrentDocuments,
} from "./documents.js";
import { bm25Scores, fuseScores } from "./rank.js";
import { embedTexts } from "./embeddings.js";
import { createVectorStore, memoryStore, sectionKey } from "./store.js";

export const SEARCH_MIN_SCORE = 0.15;

const defaultDocsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "sample_docs",
);

function contentHash(text) {
  return createHash("sha256").update(text).digest("hex");
}

export async function buildKnowledgeBase(options = {}) {
  const docsDir = options.docsDir || defaultDocsDir;
  const embed = options.embed || embedTexts;
  const documents = selectCurrentDocuments(loadDocuments(docsDir));
  const sections = documents.flatMap((document) => document.sections);
  const texts = sections.map(passageText);
  const databaseUrl = Object.hasOwn(options, "databaseUrl")
    ? options.databaseUrl
    : process.env.DATABASE_URL;

  if (databaseUrl) {
    const store = options.store || createVectorStore(databaseUrl, options.storeOptions);
    await store.sync(
      sections,
      texts,
      texts.map(contentHash),
      embed,
    );
    return { sections, embed, store };
  }

  const vectors = await embed(texts);
  if (vectors.length !== sections.length) {
    throw new Error("Embedding count does not match section count");
  }
  return { sections, embed, store: memoryStore(sections, vectors) };
}

export function listSources(kb, team) {
  const sources = new Map();
  for (const section of kb.sections) {
    if (!canRead(team, section.team) || sources.has(section.docId)) continue;
    sources.set(section.docId, {
      doc_id: section.docId,
      title: section.title,
      team: section.team,
      date: section.date,
      version: section.version,
    });
  }
  return [...sources.values()].sort((a, b) => a.title.localeCompare(b.title));
}

async function denseScores(store, queryVector, sections) {
  const scores = await store.similarities(queryVector, sections.map(sectionKey));
  return sections.map((section) => scores.get(sectionKey(section)) ?? 0);
}

function publicSection(section, score) {
  const result = {
    doc_id: section.docId,
    title: section.title,
    section: section.heading,
    section_id: section.sectionId,
    date: section.date,
    version: section.version,
    text: section.text,
  };
  if (section.chapter) result.chapter = section.chapter;
  if (section.number) result.number = section.number;
  if (score !== undefined) result.score = Number(score.toFixed(4));
  return result;
}

export async function searchKnowledge(kb, team, query, options = {}) {
  const limit = options.limit ?? 5;
  const allowed = [];
  for (let index = 0; index < kb.sections.length; index += 1) {
    if (canRead(team, kb.sections[index].team)) allowed.push(index);
  }
  if (!allowed.length || !String(query || "").trim()) {
    return { ...NOT_FOUND, results: [] };
  }

  const texts = allowed.map((index) => passageText(kb.sections[index]));
  const lexical = bm25Scores(query, texts);
  const [queryVector] = await kb.embed([query]);
  const dense = await denseScores(kb.store, queryVector, allowed.map((index) => kb.sections[index]));
  const fused = fuseScores(dense, lexical);
  const ranked = allowed
    .map((index, position) => ({ index, score: fused[position] }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const best = ranked[0]?.score ?? 0;
  if (best < (options.minScore ?? SEARCH_MIN_SCORE)) {
    return { ...NOT_FOUND, results: [] };
  }
  return {
    results: ranked.map((item) => publicSection(kb.sections[item.index], item.score)),
  };
}

export function getDocumentSection(kb, team, docId, sectionKey) {
  let found = null;
  for (const section of kb.sections) {
    const matches = section.docId === docId && sectionMatches(section, sectionKey);
    if (matches && canRead(team, section.team)) found = section;
  }
  if (!found) return { ...NOT_FOUND };
  return publicSection(found);
}
