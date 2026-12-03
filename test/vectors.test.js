import assert from "node:assert/strict";
import pg from "pg";
import test from "node:test";
import { searchKnowledge } from "../src/knowledge.js";
import { createVectorStore } from "../src/store.js";

const databaseUrl = process.env.PGVECTOR_TEST_URL;

function vector(seed) {
  const values = new Array(384).fill(0);
  values[seed] = 1;
  return values;
}

test("a non-finite embedding is rejected before it is queried", async () => {
  const store = createVectorStore("postgres://assistant:assistant@127.0.0.1:1/knowledge", {
    table: "section_vectors_test",
  });
  const values = new Array(384).fill(0);
  values[0] = Number.NaN;
  try {
    await assert.rejects(
      () => store.similarities(values, ["all-office-holiday-list:office-hours"]),
      /384-dimensional embedding/,
    );
  } finally {
    await store.close();
  }
});

test("pgvector stores section embeddings and search reads them back", { skip: !databaseUrl }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const store = createVectorStore(databaseUrl, { table: "section_vectors_test" });
  const sections = [
    {
      docId: "all-office-holiday-list",
      sectionId: "office-hours",
      team: "all",
      title: "Office Hours and Holiday List 2026",
      heading: "Office Hours",
      date: "2026-01-02",
      version: "1.0",
      text: "The office is open from 9:30 to 18:00.",
    },
    {
      docId: "hr-salary-bands",
      sectionId: "band-structure",
      team: "hr",
      title: "Salary Bands",
      heading: "Band Structure",
      date: "2026-01-02",
      version: "1.0",
      text: "Band C runs from 90000 to 130000.",
    },
  ];
  const texts = sections.map((section) => section.text);
  const byText = new Map(texts.map((text, index) => [text, vector(index + 1)]));

  try {
    await pool.query("DROP TABLE IF EXISTS section_vectors_test");
    await store.sync(sections, texts, ["office-v1", "band-v1"], async (batch) => batch.map((text) => byText.get(text)));

    let embedded = 0;
    await store.sync(sections, texts, ["office-v1", "band-v1"], async () => {
      embedded += 1;
      return [];
    });
    assert.equal(embedded, 0);

    const stored = await pool.query("SELECT section_key, doc_id FROM section_vectors_test ORDER BY section_key");
    assert.deepEqual(stored.rows.map((row) => row.section_key), [
      "all-office-holiday-list:office-hours",
      "hr-salary-bands:band-structure",
    ]);

    const found = await searchKnowledge({
      sections,
      store,
      embed: async () => [vector(1)],
    }, "general", "office hours", { minScore: 0 });
    assert.equal(found.results[0].doc_id, "all-office-holiday-list");
    assert.equal(found.results.some((result) => result.doc_id === "hr-salary-bands"), false);
  } finally {
    await pool.query("DROP TABLE IF EXISTS section_vectors_test");
    await pool.end();
    await store.close();
  }
});
