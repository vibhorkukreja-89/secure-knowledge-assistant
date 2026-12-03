import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { answerQuestion } from "./agent.js";
import { audit } from "./audit.js";
import { authenticate, keyFromHeaders, NOT_FOUND } from "./auth.js";
import { getDocumentSection, listSources, searchKnowledge } from "./knowledge.js";

const SESSION_IDLE_MS = 15 * 60 * 1000;
const askPage = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "index.html");

function toolResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

function failureLine(error) {
  const name = error?.name || "Error";
  const message = String(error?.message || "unknown").split("\n")[0].slice(0, 200);
  return `${name}: ${message}`;
}

function reportFailure(scope, error) {
  console.error(`${scope} failed: ${failureLine(error)}`);
}

async function modelReady() {
  const base = process.env.LOCAL_LLM_URL || "http://localhost:1235/v1";
  const ready = await fetch(`${base}/models`, { signal: AbortSignal.timeout(3000) });
  if (!ready.ok) throw new Error(`model server returned ${ready.status}`);
}

function unauthorized(res, query, tool) {
  audit({ team: "unknown", tool, query, outcome: "unauthorized" });
  return res.status(401).json({ error: "unauthorized" });
}

function createMcpServer(kb, team) {
  const server = new McpServer({
    name: "secure-knowledge-assistant",
    version: "1.0.0",
  });

  server.registerTool("search_knowledge", {
    description: "Search the policy sections this caller's team is allowed to read. The team comes from the API key.",
    inputSchema: { query: z.string() },
  }, async ({ query }) => {
    const found = await searchKnowledge(kb, team, query);
    const outcome = found.results?.length ? "answered" : "not_found";
    audit({ team, tool: "search_knowledge", query, outcome });
    if (!found.results?.length) return toolResult({ ...NOT_FOUND });
    return toolResult({ results: found.results });
  });

  server.registerTool("get_document_section", {
    description: "Read one section of a document this caller's team is allowed to read. Unknown and forbidden documents return the same result.",
    inputSchema: {
      doc_id: z.string(),
      section: z.string(),
    },
  }, async ({ doc_id: docId, section }) => {
    const found = getDocumentSection(kb, team, docId, section);
    const outcome = found.message === NOT_FOUND.message ? "not_found" : "answered";
    audit({ team, tool: "get_document_section", query: `${docId} ${section}`, outcome });
    return toolResult(found);
  });

  server.registerTool("list_sources", {
    description: "List the current documents this caller's team is allowed to read.",
    inputSchema: {},
  }, async () => {
    const sources = listSources(kb, team);
    audit({ team, tool: "list_sources", query: "", outcome: "answered" });
    return toolResult({ sources });
  });

  return server;
}

function isInitialize(body) {
  const messages = Array.isArray(body) ? body : [body];
  return messages.some((message) => message && message.method === "initialize");
}

export function createApp(kb, options = {}) {
  const sessions = new Map();
  const sessionIdleMs = options.sessionIdleMs ?? SESSION_IDLE_MS;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  function expireSessions(now = Date.now()) {
    for (const [id, session] of sessions) {
      if (now - session.lastUsed <= sessionIdleMs) continue;
      sessions.delete(id);
      Promise.resolve(session.transport.close?.()).catch((error) => reportFailure("mcp", error));
    }
  }

  const sweeper = setInterval(expireSessions, options.sessionSweepMs || 60_000);
  sweeper.unref?.();

  app.get("/", (_req, res, next) => {
    res.sendFile(askPage, (error) => {
      if (error) next(error);
    });
  });

  app.get("/health", async (_req, res) => {
    try {
      if (options.checkDatabase) await options.checkDatabase();
      else if (typeof kb.store?.ping === "function") await kb.store.ping();
      if (options.checkModel) await options.checkModel();
      else await modelReady();
      res.json({ status: "ok" });
    } catch (error) {
      reportFailure("health", error);
      res.status(503).json({ status: "unavailable" });
    }
  });

  app.post("/ask", async (req, res) => {
    const question = typeof req.body?.question === "string" ? req.body.question : "";
    const auth = authenticate(keyFromHeaders(req.headers));
    if (!auth.ok) return unauthorized(res, question, "ask");
    if (!question.trim()) {
      audit({ team: auth.team, tool: "ask", query: question, outcome: "error" });
      return res.status(400).json({ error: "question is required" });
    }
    try {
      const result = options.answer
        ? await options.answer(kb, { team: auth.team, question })
        : await answerQuestion(kb, { team: auth.team, question });
      audit({
        team: auth.team,
        tool: "ask",
        query: question,
        outcome: result.answer === NOT_FOUND.message ? "not_found" : "answered",
      });
      return res.json({
        answer: result.answer,
        citations: result.citations || [],
      });
    } catch (error) {
      reportFailure("ask", error);
      audit({ team: auth.team, tool: "ask", query: question, outcome: "error" });
      return res.status(502).json({ error: "The assistant could not answer right now." });
    }
  });

  app.all("/mcp", async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const auth = authenticate(keyFromHeaders(req.headers));
    if (!auth.ok) {
      const query = body.params?.arguments?.query
        || [body.params?.arguments?.doc_id, body.params?.arguments?.section].filter(Boolean).join(" ");
      return unauthorized(res, query || "", body.params?.name || "mcp");
    }

    expireSessions();
    const sessionId = req.header("mcp-session-id");
    let session = sessionId ? sessions.get(sessionId) : undefined;
    if (session && session.team !== auth.team) {
      return unauthorized(res, "", "mcp");
    }

    try {
      if (!session && req.method === "POST" && isInitialize(body)) {
        const server = createMcpServer(kb, auth.team);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (id) => {
            sessions.set(id, { transport, server, team: auth.team, lastUsed: Date.now() });
          },
          onsessionclosed: (id) => {
            sessions.delete(id);
          },
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }
      if (!session) {
        audit({ team: auth.team, tool: "mcp", query: "", outcome: "error" });
        return res.status(400).json({ error: "bad request" });
      }
      session.lastUsed = Date.now();
      await session.transport.handleRequest(req, res, req.body);
    } catch (error) {
      reportFailure("mcp", error);
      if (!res.headersSent) res.status(400).json({ error: "bad request" });
    }
  });

  return app;
}
