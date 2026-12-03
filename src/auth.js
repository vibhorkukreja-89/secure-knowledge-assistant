export const NOT_FOUND = { message: "I don't know" };

const KEYS = new Map([
  ["hr_key", { team: "hr", active: true }],
  ["finance_key", { team: "finance", active: true }],
  ["general_key", { team: "general", active: true }],
  ["revoked_key", { team: "hr", active: false }],
]);

export function knownKeyValues() {
  return [...KEYS.keys()];
}

export function authenticate(rawKey) {
  if (typeof rawKey !== "string" || rawKey.length === 0) {
    return { ok: false };
  }
  const record = KEYS.get(rawKey);
  if (!record || !record.active) {
    return { ok: false };
  }
  return { ok: true, team: record.team };
}

export function keyFromHeaders(headers) {
  const direct = headers["x-api-key"];
  if (typeof direct === "string" && direct.trim()) {
    return direct.trim();
  }
  const authorization = headers.authorization || headers.Authorization;
  if (typeof authorization === "string") {
    const match = authorization.match(/^Bearer\s+(\S+)\s*$/i);
    if (match) return match[1];
  }
  return "";
}

export function canRead(team, documentTeam) {
  return documentTeam === "all" || documentTeam === team;
}
