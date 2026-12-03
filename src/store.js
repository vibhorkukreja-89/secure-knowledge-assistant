import pg from "pg";
import { dot } from "./rank.js";

const DIMENSIONS = 384;

export function sectionKey(section) {
  return `${section.docId}:${section.sectionId}`;
}

function vectorLiteral(values) {
  const finite = Array.isArray(values)
    && values.length === DIMENSIONS
    && values.every((value) => typeof value === "number" && Number.isFinite(value));
  if (!finite) throw new Error(`Expected a ${DIMENSIONS}-dimensional embedding`);
  return `[${values.join(",")}]`;
}

function assertIdentifier(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error("Invalid vector table name");
  }
  return name;
}

export function memoryStore(sections, vectors) {
  const byKey = new Map(sections.map((section, index) => [sectionKey(section), vectors[index]]));
  return {
    async similarities(queryVector, keys) {
      const scores = new Map();
      for (const key of keys) {
        const vector = byKey.get(key);
        if (vector) scores.set(key, dot(queryVector, vector));
      }
      return scores;
    },
  };
}

export function createVectorStore(databaseUrl, options = {}) {
  const table = assertIdentifier(options.table || "section_vectors");
  const pool = new pg.Pool({ connectionString: databaseUrl });

  async function init() {
    await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ${table} (
        section_key text PRIMARY KEY,
        doc_id text NOT NULL,
        team text NOT NULL,
        content_hash text NOT NULL,
        embedding vector(${DIMENSIONS}) NOT NULL
      )
    `);
    await pool.query(`DROP INDEX IF EXISTS ${table}_embedding_idx`);
  }

  async function sync(sections, texts, hashes, embed) {
    await init();
    const keys = sections.map(sectionKey);
    const existing = keys.length
      ? await pool.query(
        `SELECT section_key, content_hash FROM ${table} WHERE section_key = ANY($1::text[])`,
        [keys],
      )
      : { rows: [] };
    const stored = new Map(existing.rows.map((row) => [row.section_key, row.content_hash]));
    const pending = [];
    sections.forEach((section, index) => {
      const key = keys[index];
      if (stored.get(key) !== hashes[index]) {
        pending.push({ section, text: texts[index], key, contentHash: hashes[index] });
      }
    });

    const vectors = pending.length
      ? await embed(pending.map((item) => item.text))
      : [];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (pending.length) {
        for (let index = 0; index < pending.length; index += 1) {
          const item = pending[index];
          await client.query(
            `INSERT INTO ${table} (section_key, doc_id, team, content_hash, embedding)
             VALUES ($1, $2, $3, $4, $5::vector)
             ON CONFLICT (section_key) DO UPDATE
             SET doc_id = EXCLUDED.doc_id,
                 team = EXCLUDED.team,
                 content_hash = EXCLUDED.content_hash,
                 embedding = EXCLUDED.embedding`,
            [
              item.key,
              item.section.docId,
              item.section.team,
              item.contentHash,
              vectorLiteral(vectors[index]),
            ],
          );
        }
      }
      if (keys.length) {
        await client.query(
          `DELETE FROM ${table} WHERE NOT (section_key = ANY($1::text[]))`,
          [keys],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function ping() {
    await pool.query("SELECT 1");
  }

  async function similarities(queryVector, keys) {
    if (!keys.length) return new Map();
    const result = await pool.query(
      `SELECT section_key, 1 - (embedding <=> $1::vector) AS score
       FROM ${table}
       WHERE section_key = ANY($2::text[])`,
      [vectorLiteral(queryVector), keys],
    );
    return new Map(result.rows.map((row) => [row.section_key, Number(row.score)]));
  }

  return {
    sync,
    similarities,
    ping,
    close: () => pool.end(),
  };
}
