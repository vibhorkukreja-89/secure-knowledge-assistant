import fs from "node:fs";
import path from "node:path";
import { knownKeyValues } from "./auth.js";

function logFile() {
  return process.env.AUDIT_LOG || path.join(process.cwd(), "logs", "audit.jsonl");
}

export function redact(text) {
  let out = String(text ?? "");
  for (const secret of knownKeyValues()) {
    if (secret) out = out.split(secret).join("[redacted]");
  }
  out = out.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
  return out;
}

function failureLine(error) {
  const name = error?.name || "Error";
  const message = String(error?.message || "unknown").split("\n")[0].slice(0, 200);
  return `${name}: ${message}`;
}

let pending = Promise.resolve();

export function audit(entry) {
  const record = {
    ts: new Date().toISOString(),
    team: entry.team || "unknown",
    tool: entry.tool,
    query: redact(entry.query ?? "").slice(0, 500),
    outcome: entry.outcome,
  };
  const logPath = logFile();
  const line = `${JSON.stringify(record)}\n`;
  pending = pending.then(async () => {
    await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
    await fs.promises.appendFile(logPath, line);
  }).catch((error) => {
    console.error(`audit failed: ${failureLine(error)}`);
  });
  return record;
}

export function flushAudit() {
  return pending;
}
