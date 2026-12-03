import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app.js";
import { buildKnowledgeBase } from "./knowledge.js";

const envFile = path.join(process.cwd(), ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const splitAt = trimmed.indexOf("=");
    const key = trimmed.slice(0, splitAt).trim();
    const value = trimmed.slice(splitAt + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

process.on("unhandledRejection", (error) => {
  const name = error?.name || "UnhandledRejection";
  const message = String(error?.message || "unknown").split("\n")[0].slice(0, 200);
  console.error(`unhandled rejection: ${name}: ${message}`);
});

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const port = Number(process.env.PORT || 3000);
const knowledge = await buildKnowledgeBase();
const app = createApp(knowledge);

app.listen(port, () => {
  console.log(`Secure knowledge assistant listening on ${port}`);
});
