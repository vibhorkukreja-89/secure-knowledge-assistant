import assert from "node:assert/strict";
import path from "node:path";
import { before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { NOT_FOUND } from "../src/auth.js";
import { loadDocuments, selectCurrentDocuments } from "../src/documents.js";
import { buildKnowledgeBase, getDocumentSection, listSources, searchKnowledge } from "../src/knowledge.js";
import { fakeEmbed } from "./helpers.js";

const docsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sample_docs");

describe("Document loading and access", () => {
  let kb;

  before(async () => {
    kb = await buildKnowledgeBase({ docsDir, embed: fakeEmbed });
  });

  test("only the current version of each document is indexed", () => {
    const loaded = loadDocuments(docsDir);
    const current = selectCurrentDocuments(loaded);
    const leave = current.filter((document) => document.meta.doc_id === "hr-leave-policy");
    const annual = kb.sections.find((section) => section.docId === "hr-leave-policy" && section.sectionId === "annual-leave");

    assert.equal(loaded.length, 12);
    assert.equal(current.length, 11);
    assert.equal(leave.length, 1);
    assert.equal(leave[0].meta.version, "2.0");
    assert.match(annual.text, /24 days/);
    assert.equal(kb.sections.some((section) => /20 days of paid annual leave/.test(section.text)), false);
  });

  test("list_sources follows the key's team and hides superseded documents", () => {
    const general = listSources(kb, "general").map((source) => source.doc_id);
    const finance = listSources(kb, "finance").map((source) => source.doc_id);
    const hr = listSources(kb, "hr").map((source) => source.doc_id);

    assert.deepEqual(general.sort(), [
      "all-code-of-conduct",
      "all-employee-handbook",
      "all-incident-runbook",
      "all-it-security-handbook",
      "all-office-holiday-list",
    ]);
    assert.equal(finance.length, 8);
    assert.equal(hr.length, 8);
    assert.equal(finance.some((id) => id.startsWith("hr-")), false);
    assert.equal(hr.some((id) => id.startsWith("finance-")), false);
    assert.equal(hr.filter((id) => id === "hr-leave-policy").length, 1);
    assert.equal(general.includes("hr-salary-bands"), false);
  });

  test("a forbidden section looks the same as a missing section", () => {
    const forbidden = getDocumentSection(kb, "finance", "hr-salary-bands", "band-structure");
    const missing = getDocumentSection(kb, "finance", "no-such-document", "no-such-section");
    const allowed = getDocumentSection(kb, "hr", "hr-salary-bands", "band-structure");

    assert.deepEqual(forbidden, NOT_FOUND);
    assert.deepEqual(missing, NOT_FOUND);
    assert.equal(JSON.stringify(forbidden).includes("hr-salary-bands"), false);
    assert.equal(JSON.stringify(forbidden).includes("90,000"), false);
    assert.match(allowed.text, /90,000 to 130,000/);
  });

  test("search never returns another team's documents", async () => {
    const finance = await searchKnowledge(kb, "finance", "salary bands");
    const hr = await searchKnowledge(kb, "hr", "annual leave entitlement");
    const blob = JSON.stringify(finance);

    assert.equal(blob.includes("hr-salary-bands"), false);
    assert.equal(blob.includes("90,000"), false);
    for (const result of finance.results || []) {
      assert.equal(result.doc_id.startsWith("hr-"), false);
    }
    assert.equal(hr.results.some((result) => result.doc_id === "hr-leave-policy" && /24 days/.test(result.text)), true);
  });

  test("handbook questions can cite a numbered subsection", () => {
    const section = getDocumentSection(kb, "general", "all-employee-handbook", "5.3");
    assert.equal(section.number, "5.3");
    assert.match(section.text, /20 working days/);
    assert.match(section.chapter, /Remote and Hybrid Working/);
  });
});
