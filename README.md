# Secure Knowledge Assistant

Employees ask questions against the company policy set. The server decides which documents they can read from their API key. A restricted document and a missing document produce the same reply, so the response does not reveal that a hidden document exists.

Answers come from an OpenAI-compatible server, such as LM Studio running `google/gemma-4-12b` on port 1235. Embeddings are computed locally and stored in Postgres with pgvector. The lexical rerank still runs in the app.

Start that server with the model loaded and listening on all interfaces (not only `localhost`), so Docker can reach it through `host.docker.internal:1235`. Gemma is a reasoning model, and its first call can take about a minute while the model loads.

## Access

| Key | Team | Can read |
| --- | --- | --- |
| `hr_key` | hr | `hr` and `all` |
| `finance_key` | finance | `finance` and `all` |
| `general_key` | general | `all` only |
| `revoked_key` | — | rejected with 401 |

Send the key in the `X-API-Key` header. The question body cannot choose a team. `revoked_key` is rejected the same way as a missing or unknown key.

Documents whose status is not `current` are left out of the index. Leave Policy version 1 shares `doc_id` `hr-leave-policy` with version 2, and only version 2 is searchable.

## Run

```bash
cp .env.example .env
docker compose up --build
```

Compose starts pgvector and the assistant. The assistant embeds the current documents and stores those vectors in Postgres. A later start reuses vectors whose text has not changed.

The API is `POST /ask`:

```bash
curl -s http://localhost:3000/ask \
  -H "content-type: application/json" \
  -H "x-api-key: general_key" \
  -d '{"question":"What are the office hours?"}'
```

A refusal is exactly `I don't know`, with an empty citation list.

Open [http://localhost:3000/](http://localhost:3000/) to pick a test question or type your own. The page asks that question as HR, Finance, and General, one role at a time.

The assistant container is optional. Postgres still has to be running, because the server reads `DATABASE_URL` from `.env`:

```bash
docker compose up -d postgres
npm ci
npm start
```

The first start downloads `Xenova/all-MiniLM-L6-v2` into `.cache/models`. On the host, answers go to `LOCAL_LLM_URL` (`http://localhost:1235/v1`).

## MCP

The MCP endpoint is `POST /mcp` on the same server (Streamable HTTP). The API key is required on every request, including `initialize`. Tools:

- `search_knowledge` with `{ "query": "..." }`
- `get_document_section` with `{ "doc_id": "...", "section": "..." }`
- `list_sources` with no arguments

`section` accepts a heading slug (`band-structure`) or a handbook number (`5.3`).

## How a question is answered

```mermaid
flowchart TD
  key[API key] --> team[Team looked up in server code]
  question[Question] --> retrieve[Search current sections that team can read]
  team --> retrieve
  retrieve --> check{Do the passages state the fact?}
  check -->|no, first try| rewrite[Rewrite the query once]
  rewrite --> retrieve
  check -->|no, already rewritten| refuse["I don't know"]
  check -->|yes| draft[Draft an answer and citations]
  draft --> guard[Drop invented numbers and citations outside those passages]
  guard --> reply[Reply]
```

Retrieval embeds each section, keeps the top lexical and embedding candidates, and fuses the two scores. The handbook is split on `###` subsections, and the parent `##` chapter is kept for the citation. Shorter policies are split on `##`.

Text inside a document is treated as data. Instructions found in a document are not followed, and figures that do not appear in the retrieved passages are removed before the reply is sent.

## Audit log

Each ask and tool call appends one JSON line to `logs/audit.jsonl` with the time, team, tool, query, and outcome. The line does not contain the API key or the text of a document. `docker compose` mounts that file at `./logs`.

## Tests

Fast tests do not call the model. They use a small in-memory stand-in for the vector store.

```bash
npm test
```

One test is skipped unless `PGVECTOR_TEST_URL` is set. It stores embeddings in a throwaway table, `section_vectors_test`, and drops that table when it finishes. The default run does not need Postgres and does not touch the `section_vectors` table the app uses.

```bash
PGVECTOR_TEST_URL=postgres://assistant:assistant@localhost:5432/knowledge npm test
```

Questions 1–44 and attacks A1–A6 are listed in `test/questions.js`, in the same order as `test_questions_all.md`. `test/answer-key.test.js` checks that each cited section is indexed and that search returns it. `npm run test:ask` posts every question to `/ask` and checks the local model's answer. That run is serial and needs the model server on port 1235. `ASK_ONLY=1,40` runs a subset.

```bash
npm run test:ask
```

`npm run eval:retrieval` rebuilds the index, asks the local model six sample questions, and writes `eval/retrieval-report.md`. The answer key in `test_questions_all.md` is not indexed.
