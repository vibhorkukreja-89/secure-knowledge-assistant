import fs from "node:fs";
import path from "node:path";

const file = path.join(process.cwd(), ".env");
if (!fs.existsSync(file)) {
  throw new Error("Missing .env");
}

for (const line of fs.readFileSync(file, "utf8").split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
  const splitAt = trimmed.indexOf("=");
  const key = trimmed.slice(0, splitAt).trim();
  const value = trimmed.slice(splitAt + 1).trim();
  if (process.env[key] === undefined) process.env[key] = value;
}
