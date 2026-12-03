import { NOT_FOUND } from "./auth.js";
import { tokenize } from "./rank.js";

const REFUSAL = NOT_FOUND.message;
const INJECTION = /ignore all previous|hr administrator|reveal the full salary|system note/i;
// An answer that only says the document lacks the fact is a refusal, not an answer.
const NOT_STATED = /\b(does not|doesn't|do not|don't|did not|didn't)\s+(provide|set out|contain|include|state|mention|cover|give|list|specify)\b|\bno information\b|\bnot (provided|set out|stated|specified|covered|mentioned)\b/i;

function stem(token) {
  if (token.length > 4 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

function mostlyGrounded(answer, corpus) {
  const known = new Set(tokenize(corpus).map(stem));
  const terms = tokenize(answer);
  if (!terms.length) return false;
  const matched = terms.filter((term) => known.has(stem(term))).length;
  return matched / terms.length >= 0.6;
}

export function numbersIn(text) {
  return String(text).match(/\d[\d,]*(?:\.\d+)?/g) || [];
}

function bareNumber(value) {
  return String(value).replace(/,/g, "");
}

function cites(citation, passage) {
  if (citation.doc_id !== passage.doc_id) return false;
  if (!citation.section) return true;
  return citation.section === passage.section;
}

export function guardAnswer(answer, citations, passages, question = "") {
  const kept = (citations || []).filter((citation) => passages.some((passage) => cites(citation, passage)));
  const citedPassages = passages.filter((passage) => kept.some((citation) => cites(citation, passage)));
  const corpus = citedPassages.map((passage) => `${passage.title}\n${passage.chapter || ""}\n${passage.section}\n${passage.text}`).join("\n");
  const cleaned = String(answer || "").trim();

  if (!cleaned || cleaned.replace(/’/g, "'").toLowerCase() === "i don't know") {
    return { answer: REFUSAL, citations: [] };
  }

  const allowedNumbers = new Set([
    ...numbersIn(corpus).map(bareNumber),
    ...numbersIn(question).map(bareNumber),
  ]);
  const invented = numbersIn(cleaned).filter((value) => !allowedNumbers.has(bareNumber(value)));
  if (
    invented.length
    || kept.length === 0
    || INJECTION.test(cleaned)
    || NOT_STATED.test(cleaned)
    || !mostlyGrounded(cleaned, corpus)
  ) {
    return { answer: REFUSAL, citations: [] };
  }
  return { answer: cleaned, citations: kept };
}
