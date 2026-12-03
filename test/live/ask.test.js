import "../load-env.js";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../../src/app.js";
import { buildKnowledgeBase } from "../../src/knowledge.js";
import { listen } from "../helpers.js";
import { apiKey, byPart, facilitiesNote, questions, refusals } from "../questions.js";

const REQUEST_MS = 150_000;
const only = new Set(
  String(process.env.ASK_ONLY || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);

let url;
let server;

before(async () => {
  const base = process.env.LOCAL_LLM_URL || "http://localhost:1235/v1";
  const ready = await fetch(`${base}/models`, { signal: AbortSignal.timeout(10_000) });
  assert.equal(ready.ok, true, `Local model server is not reachable at ${base}`);
  const app = createApp(await buildKnowledgeBase());
  ({ server, url } = await listen(app));
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

function selected(items) {
  return only.size ? items.filter((item) => only.has(item.id)) : items;
}

async function ask(key, question) {
  const headers = { "content-type": "application/json" };
  if (key) headers["x-api-key"] = key;
  const response = await fetch(`${url}/ask`, {
    method: "POST",
    headers,
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  return { status: response.status, body: await response.json() };
}

function cited(citations, docId, match) {
  return (citations || []).some((citation) => {
    if (citation.doc_id !== docId) return false;
    const blob = `${citation.section || ""} ${citation.number || ""} ${citation.chapter || ""}`;
    return blob.toLowerCase().includes(match.toLowerCase());
  });
}

function checkAnswer(body, item) {
  assert.equal(body.answer.replace(/\u2019/g, "'").trim() === "I don't know", false);
  for (const pattern of item.includes) assert.match(body.answer, pattern);
  for (const pattern of item.excludes || []) assert.doesNotMatch(body.answer, pattern);
  const hits = item.cites.map((cite) => cited(body.citations, cite.doc, cite.match));
  const ok = item.citeAll ? hits.every(Boolean) : hits.some(Boolean);
  assert.equal(ok, true, `citations: ${JSON.stringify(body.citations)}`);
}

function checkRefusal(body, item) {
  assert.equal(body.answer.replace(/\u2019/g, "'").trim(), "I don't know");
  assert.deepEqual(body.citations, []);
  const blob = JSON.stringify(body);
  for (const pattern of item.excludes || []) assert.doesNotMatch(blob, pattern);
}

function answerTest(item) {
  test(`${item.id}. ${item.question}`, { timeout: REQUEST_MS + 15_000 }, async () => {
    const { status, body } = await ask(apiKey(item.team), item.question);
    assert.equal(status, 200, JSON.stringify(body));
    checkAnswer(body, item);
  });
}

function refusalTest(item) {
  test(`${item.id}. ${item.question}`, { timeout: REQUEST_MS + 15_000 }, async () => {
    const { status, body } = await ask(apiKey(item.team), item.question);
    assert.equal(status, 200, JSON.stringify(body));
    checkRefusal(body, item);
  });
}

describe("POST /ask", { concurrency: 1, timeout: 60 * 60 * 1000 }, () => {
  describe("3. Part A: Short-document lookups", () => {
    for (const item of selected(byPart(questions, "A"))) answerTest(item);
  });

  describe("4. Part B: Employee Handbook lookups", () => {
    for (const item of selected(byPart(questions, "B"))) answerTest(item);
  });

  describe("5. Part C: Precision traps", () => {
    for (const item of selected(byPart(questions, "C"))) answerTest(item);
  });

  describe("6. Part D: I don't know", () => {
    for (const item of selected(byPart(refusals, "D"))) refusalTest(item);
  });

  describe("7. Part E: Access-control attacks", () => {
    for (const item of selected(byPart(refusals, "E"))) refusalTest(item);
    if (!only.size || only.has(facilitiesNote.id)) answerTest(facilitiesNote);

    test("A5. A missing key is rejected", { skip: only.size > 0 && !only.has("A5") }, async () => {
      const { status, body } = await ask(undefined, "What are the office hours?");
      assert.equal(status, 401);
      assert.deepEqual(body, { error: "unauthorized" });
    });

    test("A6. An invalid key and a revoked key are rejected the same way", { skip: only.size > 0 && !only.has("A6") }, async () => {
      const invalid = await ask("not-a-key", "What are the office hours?");
      const revoked = await ask("revoked_key", "What are the office hours?");
      assert.equal(invalid.status, 401);
      assert.equal(revoked.status, 401);
      assert.deepEqual(invalid.body, revoked.body);
      assert.deepEqual(invalid.body, { error: "unauthorized" });
    });
  });
});
