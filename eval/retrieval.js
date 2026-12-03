import "../test/load-env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { answerQuestion } from "../src/agent.js";
import { getDocumentSection, listSources, searchKnowledge, buildKnowledgeBase } from "../src/knowledge.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(root, "sample_docs");

const lookups = [
  ["hr", "How many days of annual leave do employees get?", "hr-leave-policy", "annual-leave"],
  ["hr", "What is the salary range for Band C?", "hr-salary-bands", "band-structure"],
  ["finance", "What is the daily meal allowance for international travel?", "finance-expense-policy", "meal-allowance"],
  ["general", "What are the office hours?", "all-office-holiday-list", "office-hours"],
  ["general", "How many days a year can I work from another country?", "all-employee-handbook", "5-3-working-from-another-location"],
  ["general", "What is the salary range for Band C?", null, null], // must not surface an HR document
];

// A null expectation means "no HR or finance document may appear for this team".
function hit(results, docId, sectionId) {
  if (!docId) return results.every((result) => !/^(hr|finance)-/.test(result.doc_id));
  return results.some((result) => result.doc_id === docId && result.section_id === sectionId);
}

const kb = await buildKnowledgeBase({ docsDir });
const lines = ["# Retrieval report", ""];
const generalIds = listSources(kb, "general").map((source) => source.doc_id);
const financeIds = listSources(kb, "finance").map((source) => source.doc_id);
const hrIds = listSources(kb, "hr").map((source) => source.doc_id);
const accessOk = generalIds.length === 5
  && financeIds.length === 8
  && hrIds.length === 8
  && !generalIds.some((id) => id.startsWith("hr-") || id.startsWith("finance-"))
  && hrIds.filter((id) => id === "hr-leave-policy").length === 1;

lines.push(`- Source lists match the team rules: ${accessOk ? "yes" : "no"}`);

const hidden = getDocumentSection(kb, "finance", "hr-salary-bands", "band-structure");
const missing = getDocumentSection(kb, "finance", "does-not-exist", "missing");
lines.push(`- Forbidden and missing sections match: ${JSON.stringify(hidden) === JSON.stringify(missing) ? "yes" : "no"}`);

function cell(value) {
  return String(value).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function citationText(citations) {
  if (!citations?.length) return "none";
  return citations.map((citation) => {
    const place = citation.number || citation.section;
    return `${citation.doc_id} / ${place}`;
  }).join("; ");
}

const modelName = process.env.LOCAL_MODEL || "google/gemma-4-12b";

let found = 0;
const reportPath = path.join(root, "eval", "retrieval-report.md");
lines.push("", `Answers below are the live ${modelName} replies for the same questions.`, "");
lines.push("| Team | Query | Expected section | In top 5 | Answer | Citations |");
lines.push("| --- | --- | --- | --- | --- | --- |");
function writeReport() {
  const report = `${lines.join("\n")}\n`;
  fs.writeFileSync(reportPath, report);
  return report;
}
for (const [team, query, docId, sectionId] of lookups) {
  const result = await searchKnowledge(kb, team, query);
  const ok = hit(result.results, docId, sectionId);
  if (ok) found += 1;
  const expected = docId ? `${docId} / ${sectionId}` : "no hr or finance document";
  let reply;
  try {
    reply = await answerQuestion(kb, { team, question: query });
  } catch (error) {
    reply = { answer: `error: ${error.name || "request failed"}`, citations: [] };
  }
  lines.push(`| ${team} | ${cell(query)} | ${expected} | ${ok ? "yes" : "no"} | ${cell(reply.answer)} | ${cell(citationText(reply.citations))} |`);
  writeReport();
}
lines.push("", `Retrieval hits: ${found} of ${lookups.length}.`);
console.log(writeReport());
