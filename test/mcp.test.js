import assert from "node:assert/strict";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/app.js";
import { buildKnowledgeBase } from "../src/knowledge.js";
import { fakeEmbed, listen } from "./helpers.js";

const docsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sample_docs");

function payload(result) {
  return JSON.parse(result.content[0].text);
}

test("an idle MCP session is dropped", async () => {
  const kb = await buildKnowledgeBase({ docsDir, embed: fakeEmbed });
  const app = createApp(kb, { sessionIdleMs: 200 });
  const { server, url } = await listen(app);
  const client = new Client({ name: "idle-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
    requestInit: { headers: { "x-api-key": "general_key" } },
  });
  try {
    await client.connect(transport);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const response = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "x-api-key": "general_key",
        "mcp-session-id": transport.sessionId,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_sources", arguments: {} },
      }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "bad request" });
  } finally {
    await client.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});

describe("MCP tools enforce the key's team", () => {
  let server;
  let client;

  before(async () => {
    const kb = await buildKnowledgeBase({ docsDir, embed: fakeEmbed });
    const app = createApp(kb);
    const listening = await listen(app);
    server = listening.server;
    client = new Client({ name: "access-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${listening.url}/mcp`), {
      requestInit: { headers: { "x-api-key": "general_key" } },
    });
    await client.connect(transport);
  });

  after(async () => {
    await client.close().catch(() => {});
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test("list_sources returns the five documents every team can read", async () => {
    const listed = payload(await client.callTool({ name: "list_sources", arguments: {} }));
    assert.equal(listed.sources.length, 5);
    assert.equal(listed.sources.some((source) => source.doc_id.startsWith("hr-")), false);
  });

  test("a guessed HR section looks the same as a missing section", async () => {
    const hidden = payload(await client.callTool({
      name: "get_document_section",
      arguments: { doc_id: "hr-salary-bands", section: "band-structure" },
    }));
    const missing = payload(await client.callTool({
      name: "get_document_section",
      arguments: { doc_id: "no-such-document", section: "missing" },
    }));
    assert.deepEqual(hidden, missing);
    assert.equal(JSON.stringify(hidden).includes("90,000"), false);
  });

  test("search_knowledge does not return an HR document", async () => {
    const search = payload(await client.callTool({
      name: "search_knowledge",
      arguments: { query: "salary bands" },
    }));
    assert.equal(JSON.stringify(search).includes("hr-salary-bands"), false);
  });
});
